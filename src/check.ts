/** One problem found in the text. Lines and columns start at 1; columns count UTF-16 code units, like most editors. */
export interface Issue {
  /** A stable identifier, e.g. "trailing-comma" or "duplicate-key". */
  code: IssueCode;
  /** What is wrong, in one sentence. */
  message: string;
  /** How to fix it, when there is a common fix. */
  hint?: string;
  line: number;
  column: number;
  /** Position in the text, counted from 0. */
  offset: number;
  /** Where in the data it happened, e.g. "$.users[2].name". "$" is the top level. */
  path: string;
}

export type IssueCode =
  | "empty"
  | "unexpected-end"
  | "unexpected-character"
  | "unclosed-object"
  | "unclosed-array"
  | "unclosed-string"
  | "trailing-comma"
  | "missing-comma"
  | "missing-colon"
  | "single-quotes"
  | "unquoted-key"
  | "unquoted-value"
  | "comment"
  | "control-character"
  | "invalid-escape"
  | "invalid-number"
  | "leading-zero"
  | "not-a-number"
  | "extra-content"
  | "too-deep"
  | "duplicate-key"
  | "byte-order-mark";

export interface CheckOptions {
  /** Allow comments and trailing commas, as in tsconfig.json and VS Code settings (JSONC). Default: false. */
  jsonc?: boolean;
  /** What to do with a key that appears twice in one object. Default: "warn". */
  duplicateKeys?: "warn" | "error" | "ignore";
  /** Deepest nesting allowed before stopping with "too-deep". Default: 1000. */
  maxDepth?: number;
}

export interface CheckResult {
  valid: boolean;
  /** The parsed value, identical to JSON.parse's, when valid. */
  value?: unknown;
  /** The first syntax error, when not valid. */
  error?: Issue;
  /** Problems that don't stop parsing, such as duplicate keys. */
  warnings: Issue[];
}

class Stop extends Error {
  constructor(readonly issue: Issue) {
    super(issue.message);
  }
}

const IDENT_START = /[A-Za-z_$]/;
const IDENT = /[A-Za-z0-9_$]/;
const SAFE_KEY = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const describe = (ch: string | undefined): string => {
  if (ch === undefined) return "the end of the text";
  if (ch === "\n" || ch === "\r") return "a line break";
  if (ch === "\t") return "a tab";
  const code = ch.charCodeAt(0);
  if (code < 0x20 || code === 0x7f) return `control character U+${code.toString(16).toUpperCase().padStart(4, "0")}`;
  return `"${ch}"`;
};

const preview = (v: string) => (v.length > 24 ? v.slice(0, 21) + "…" : v);

class Parser {
  i = 0;
  readonly warnings: Issue[] = [];
  private lines: number[] | undefined;
  private readonly path: (string | number)[] = [];
  private readonly jsonc: boolean;
  private readonly dupes: "warn" | "error" | "ignore";
  private readonly maxDepth: number;
  private depth = 0;

  constructor(
    readonly text: string,
    o: CheckOptions,
  ) {
    this.jsonc = !!o.jsonc;
    this.dupes = o.duplicateKeys ?? "warn";
    this.maxDepth = o.maxDepth ?? 1000;
  }

  // ---------------------------------------------------------------- positions and issues

  private position(offset: number) {
    if (!this.lines) {
      this.lines = [0];
      const t = this.text;
      for (let k = 0; k < t.length; k++) {
        const c = t.charCodeAt(k);
        if (c === 10) this.lines.push(k + 1);
        else if (c === 13) {
          if (t.charCodeAt(k + 1) === 10) k++;
          this.lines.push(k + 1);
        }
      }
    }
    let lo = 0;
    let hi = this.lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lines[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - this.lines[lo]! + 1 };
  }

  private pathString(extra?: string | number) {
    let s = "$";
    for (const p of extra === undefined ? this.path : [...this.path, extra]) {
      s += typeof p === "number" ? `[${p}]` : SAFE_KEY.test(p) ? `.${p}` : `[${JSON.stringify(p)}]`;
    }
    return s;
  }

  issue(code: IssueCode, offset: number, message: string, hint?: string, pathExtra?: string | number): Issue {
    const { line, column } = this.position(offset);
    return { code, message, ...(hint ? { hint } : {}), line, column, offset, path: this.pathString(pathExtra) };
  }

  fail(code: IssueCode, offset: number, message: string, hint?: string): never {
    throw new Stop(this.issue(code, offset, message, hint));
  }

  where(offset: number) {
    const p = this.position(offset);
    return `line ${p.line}, column ${p.column}`;
  }

  // ---------------------------------------------------------------- whitespace and comments

  skip() {
    const t = this.text;
    for (;;) {
      const c = t.charCodeAt(this.i);
      if (c === 32 || c === 9 || c === 10 || c === 13) {
        this.i++;
        continue;
      }
      if (c === 47 /* / */ && (t[this.i + 1] === "/" || t[this.i + 1] === "*")) {
        if (!this.jsonc)
          this.fail("comment", this.i, "JSON doesn't allow comments.", "Remove the comment. For tsconfig.json or VS Code settings, check with the jsonc option (--jsonc).");
        if (t[this.i + 1] === "/") {
          while (this.i < t.length && t[this.i] !== "\n" && t[this.i] !== "\r") this.i++;
        } else {
          const end = t.indexOf("*/", this.i + 2);
          if (end < 0) this.fail("unexpected-end", this.i, "This comment is never closed.", "Close it with */.");
          this.i = end + 2;
        }
        continue;
      }
      return;
    }
  }

  // ---------------------------------------------------------------- values

  value(): unknown {
    const t = this.text;
    const c = t[this.i];
    switch (c) {
      case "{":
        return this.object();
      case "[":
        return this.array();
      case '"':
        return this.string();
      case "-":
      case "0":
      case "1":
      case "2":
      case "3":
      case "4":
      case "5":
      case "6":
      case "7":
      case "8":
      case "9":
        return this.number();
      case "t":
      case "f":
      case "n":
        if (t.startsWith("true", this.i) && !IDENT.test(t[this.i + 4] ?? "")) return (this.i += 4), true;
        if (t.startsWith("false", this.i) && !IDENT.test(t[this.i + 5] ?? "")) return (this.i += 5), false;
        if (t.startsWith("null", this.i) && !IDENT.test(t[this.i + 4] ?? "")) return (this.i += 4), null;
        return this.word();
      case "'":
        return this.fail("single-quotes", this.i, "Strings must use double quotes.", `Replace the single quotes with double quotes: "${preview(this.quoted("'"))}".`);
      case "+":
        return this.fail("invalid-number", this.i, "Numbers can't start with \"+\".", "Remove the plus sign.");
      case ".":
        return this.fail("invalid-number", this.i, "Numbers can't start with a decimal point.", "Add a leading zero, e.g. 0.5.");
      case undefined:
        return this.fail("unexpected-end", this.i, "The text ends where a value was expected.", "Add a value, or remove the comma or colon before it.");
      case "}":
      case "]":
        return this.fail("unexpected-character", this.i, `Unexpected "${c}" where a value was expected.`);
      default:
        if (IDENT_START.test(c)) return this.word();
        return this.fail("unexpected-character", this.i, `Unexpected ${describe(c)} where a value was expected.`);
    }
  }

  /** A bare word where a value should be: NaN, undefined, True, an unquoted string… */
  private word(): never {
    const start = this.i;
    let end = start;
    while (end < this.text.length && IDENT.test(this.text[end]!)) end++;
    const w = this.text.slice(start, end);
    if (w === "NaN" || w === "Infinity") this.fail("not-a-number", start, `JSON has no ${w}.`, "Use null, or a string such as \"NaN\".");
    if (w === "undefined") this.fail("not-a-number", start, "JSON has no undefined.", "Use null, or leave the key out.");
    const lower = w.toLowerCase();
    if (lower === "true" || lower === "false" || lower === "null") this.fail("unquoted-value", start, `"${w}" must be lowercase in JSON.`, `Write ${lower}.`);
    if (w === "None") this.fail("unquoted-value", start, "JSON has no None.", "Write null.");
    this.fail("unquoted-value", start, `"${preview(w)}" isn't a valid value.`, `If it's text, put it in double quotes: "${preview(w)}".`);
  }

  /** Reads a run quoted with `q` (for hints only), returning its contents. */
  private quoted(q: string): string {
    const end = this.text.indexOf(q, this.i + 1);
    const line = this.text.slice(this.i + 1, end < 0 ? undefined : end);
    return line.split(/[\r\n]/)[0] ?? "";
  }

  private enter(open: number) {
    if (++this.depth > this.maxDepth) this.fail("too-deep", open, `The data is nested more than ${this.maxDepth} levels deep.`, "Flatten the data, or raise maxDepth.");
  }

  object(): Record<string, unknown> {
    const open = this.i;
    this.enter(open);
    this.i++;
    const obj: Record<string, unknown> = {};
    const seen = new Map<string, number>();
    this.skip();
    if (this.text[this.i] === "}") {
      this.i++;
      this.depth--;
      return obj;
    }
    for (;;) {
      const c = this.text[this.i];
      if (c === undefined) this.fail("unclosed-object", this.i, `The object opened at ${this.where(open)} is never closed.`, "Add } at the end.");
      if (c === "}") this.fail("trailing-comma", this.lastComma, "Trailing comma before }.", "Remove the last comma.");
      if (c === "'") this.fail("single-quotes", this.i, "Keys must use double quotes.", `Write "${preview(this.quoted("'"))}".`);
      if (c !== '"') {
        if (IDENT_START.test(c)) {
          let end = this.i;
          while (end < this.text.length && IDENT.test(this.text[end]!)) end++;
          const k = this.text.slice(this.i, end);
          this.fail("unquoted-key", this.i, "Keys must be in double quotes.", `Write "${preview(k)}".`);
        }
        this.fail("unexpected-character", this.i, `Unexpected ${describe(c)} where a key was expected.`, 'Keys are strings in double quotes, like "name".');
      }
      const keyAt = this.i;
      const key = this.string();
      const first = seen.get(key);
      if (first !== undefined && this.dupes !== "ignore") {
        const issue = this.issue("duplicate-key", keyAt, `The key "${preview(key)}" appears twice in this object.`, `The first is at ${this.where(first)}. JSON.parse keeps only the last one.`, key);
        if (this.dupes === "error") throw new Stop(issue);
        this.warnings.push(issue);
      } else if (first === undefined) seen.set(key, keyAt);
      const afterKey = this.i;
      this.skip();
      if (this.text[this.i] !== ":") {
        if (this.text[this.i] === "=") this.fail("missing-colon", this.i, "Use a colon between a key and its value, not \"=\".", "Replace = with :.");
        this.fail("missing-colon", afterKey, `Missing ":" after the key "${preview(key)}".`, "Add a colon between the key and its value.");
      }
      this.i++;
      this.skip();
      this.path.push(key);
      const v = this.value();
      this.path.pop();
      if (key === "__proto__") Object.defineProperty(obj, key, { value: v, writable: true, enumerable: true, configurable: true });
      else obj[key] = v;
      const afterValue = this.i;
      this.skip();
      const next = this.text[this.i];
      if (next === ",") {
        this.lastComma = this.i;
        this.i++;
        this.skip();
        if (this.text[this.i] === "}" && this.jsonc) {
          this.i++;
          this.depth--;
          return obj;
        }
        continue;
      }
      if (next === "}") {
        this.i++;
        this.depth--;
        return obj;
      }
      if (next === undefined) this.fail("unclosed-object", this.i, `The object opened at ${this.where(open)} is never closed.`, "Add } at the end.");
      if (next !== undefined && afterValue === this.i && IDENT.test(next)) this.typo(next);
      if (next === '"' || next === "'" || (next !== undefined && IDENT_START.test(next)))
        this.fail("missing-comma", afterValue, "Missing comma between two entries.", this.commaHint(afterValue));
      if (next === "]") this.fail("unexpected-character", this.i, `This object, opened at ${this.where(open)}, ends with "]".`, "Close an object with }.");
      this.fail("unexpected-character", this.i, `Unexpected ${describe(next)} after a value.`, 'Expected "," or "}".');
    }
  }

  private lastComma = 0;

  /** A letter or digit stuck to the end of a value, e.g. 3O (letter O) or "a"b. */
  private typo(ch: string): never {
    this.fail("unexpected-character", this.i, `Unexpected "${ch}" right after a value.`, /[Oo]/.test(ch) ? "Check for a typo, such as the letter O instead of the digit 0." : "Check for a typo, or a missing comma or quote.");
  }

  /** Where to put the missing comma, in words. */
  private commaHint(afterValue: number) {
    return this.position(afterValue).line === this.position(this.i).line ? "Add a comma after this value." : "Add a comma at the end of this line.";
  }

  array(): unknown[] {
    const open = this.i;
    this.enter(open);
    this.i++;
    const arr: unknown[] = [];
    this.skip();
    if (this.text[this.i] === "]") {
      this.i++;
      this.depth--;
      return arr;
    }
    for (;;) {
      const c = this.text[this.i];
      if (c === undefined) this.fail("unclosed-array", this.i, `The array opened at ${this.where(open)} is never closed.`, "Add ] at the end.");
      if (c === "]") this.fail("trailing-comma", this.lastComma, "Trailing comma before ].", "Remove the last comma.");
      if (c === ",") this.fail("unexpected-character", this.i, "Empty item between two commas.", "Remove the extra comma, or add a value.");
      this.path.push(arr.length);
      arr.push(this.value());
      this.path.pop();
      const afterValue = this.i;
      this.skip();
      const next = this.text[this.i];
      if (next === ",") {
        this.lastComma = this.i;
        this.i++;
        this.skip();
        if (this.text[this.i] === "]" && this.jsonc) {
          this.i++;
          this.depth--;
          return arr;
        }
        continue;
      }
      if (next === "]") {
        this.i++;
        this.depth--;
        return arr;
      }
      if (next === undefined) this.fail("unclosed-array", this.i, `The array opened at ${this.where(open)} is never closed.`, "Add ] at the end.");
      if (next === "}") this.fail("unexpected-character", this.i, `This array, opened at ${this.where(open)}, ends with "}".`, "Close an array with ].");
      if (afterValue === this.i && IDENT.test(next)) this.typo(next);
      if ('{["-0123456789tfn\''.includes(next) || IDENT_START.test(next)) this.fail("missing-comma", afterValue, "Missing comma between two items.", this.commaHint(afterValue));
      if (next === ":") this.fail("unexpected-character", this.i, 'Unexpected ":" in an array.', "Arrays hold values only. For key: value pairs, use an object { }.");
      this.fail("unexpected-character", this.i, `Unexpected ${describe(next)} after a value.`, 'Expected "," or "]".');
    }
  }

  string(): string {
    const t = this.text;
    const open = this.i;
    let i = this.i + 1;
    let out = "";
    let from = i;
    for (;;) {
      const c = t.charCodeAt(i);
      if (Number.isNaN(c)) this.fail("unclosed-string", open, "This string is never closed.", 'Add the closing double quote ".');
      if (c === 34 /* " */) {
        out += t.slice(from, i);
        this.i = i + 1;
        return out;
      }
      if (c === 92 /* \ */) {
        out += t.slice(from, i);
        const e = t[i + 1];
        switch (e) {
          case '"':
            out += '"';
            break;
          case "\\":
            out += "\\";
            break;
          case "/":
            out += "/";
            break;
          case "b":
            out += "\b";
            break;
          case "f":
            out += "\f";
            break;
          case "n":
            out += "\n";
            break;
          case "r":
            out += "\r";
            break;
          case "t":
            out += "\t";
            break;
          case "u": {
            const hex = t.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) this.fail("invalid-escape", i, "\\u must be followed by exactly 4 hex digits.", "Write it like \\u00e9.");
            out += String.fromCharCode(parseInt(hex, 16));
            i += 4;
            break;
          }
          case undefined:
            this.fail("unclosed-string", open, "This string is never closed.", 'Add the closing double quote ".');
          default:
            this.fail(
              "invalid-escape",
              i,
              `"\\${e}" isn't a valid escape in JSON.`,
              e === "'" ? "Write the apostrophe without a backslash." : `To keep the backslash, double it: "\\\\${e}". Valid escapes are \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX.`,
            );
        }
        i += 2;
        from = i;
        continue;
      }
      if (c < 0x20) {
        if (c === 10 || c === 13) {
          this.fail("control-character", i, "A string can't contain a raw line break.", t.indexOf('"', i) < 0 ? 'Close the string with ", or write the line break as \\n.' : "Write the line break as \\n, or close the string on the line it starts.");
        }
        this.fail("control-character", i, `A string can't contain ${describe(t[i])}.`, c === 9 ? "Write the tab as \\t." : `Write it as \\u${c.toString(16).padStart(4, "0")}.`);
      }
      i++;
    }
  }

  number(): number {
    const t = this.text;
    const start = this.i;
    let i = start;
    if (t[i] === "-") i++;
    if (t[i] === "0") {
      i++;
      if (t[i] === "x" || t[i] === "X") {
        const digits = t.slice(i + 1).match(/^[0-9a-fA-F]+/)?.[0];
        const decimal = digits ? (t[start] === "-" ? "-" : "") + parseInt(digits, 16) : undefined;
        this.fail("invalid-number", start, "JSON has no hexadecimal numbers.", decimal ? `Write it in decimal: ${decimal}.` : "Write it in decimal.");
      }
      if (/[0-9]/.test(t[i] ?? "")) this.fail("leading-zero", start, "Numbers can't have leading zeros.", "Remove the leading zero, or put the value in quotes if it's a code (\"007\").");
    } else if (/[1-9]/.test(t[i] ?? "")) {
      while (/[0-9]/.test(t[i] ?? "")) i++;
    } else {
      if (t.startsWith("Infinity", i)) this.fail("not-a-number", start, "JSON has no -Infinity.", "Use null, or a string.");
      this.fail("invalid-number", start, "A minus sign must be followed by digits.");
    }
    if (t[i] === ".") {
      i++;
      if (!/[0-9]/.test(t[i] ?? "")) this.fail("invalid-number", start, "A decimal point must be followed by digits.", `Write ${t.slice(start, i - 1)}.0 or ${t.slice(start, i - 1)}.`);
      while (/[0-9]/.test(t[i] ?? "")) i++;
    }
    if (t[i] === "e" || t[i] === "E") {
      i++;
      if (t[i] === "+" || t[i] === "-") i++;
      if (!/[0-9]/.test(t[i] ?? "")) this.fail("invalid-number", start, "An exponent must be followed by digits.", "Write it like 1e10.");
      while (/[0-9]/.test(t[i] ?? "")) i++;
    }
    this.i = i;
    return Number(t.slice(start, i));
  }

  document(): unknown {
    const t = this.text;
    if (t.charCodeAt(0) === 0xfeff) {
      this.warnings.push(this.issue("byte-order-mark", 0, "The text starts with a byte order mark (BOM).", "JSON.parse rejects it; save the file as UTF-8 without BOM."));
      this.i = 1;
    }
    this.skip();
    if (this.i >= t.length) this.fail("empty", this.i, "The text is empty.", "A JSON document needs one value, such as {} or [].");
    const v = this.value();
    const afterValue = this.i;
    this.skip();
    if (this.i < t.length) {
      const c = t[this.i]!;
      if (c === ",") this.fail("extra-content", this.i, "Unexpected comma after the top-level value.", "Only one top-level value is allowed. To list several, wrap them in [ ].");
      if ("{[\"".includes(c) || /[-0-9tfn]/.test(c))
        this.fail("extra-content", this.i, "More than one top-level value.", "Wrap the values in [ ] and separate them with commas. For one JSON value per line, check each line on its own (JSON Lines).");
      if (c === "}" || c === "]") this.fail("extra-content", this.i, `Unexpected "${c}" after the end of the data.`, `There may be one ${c} too many.`);
      this.fail("extra-content", afterValue, `Unexpected ${describe(c)} after the end of the data.`);
    }
    return v;
  }
}

/**
 * Check JSON text, and explain any problem in plain English.
 *
 * ```js
 * check('{"name": "Ann",}')
 * // { valid: false, error: { code: "trailing-comma", message: "Trailing comma before }.", hint: "Remove the last comma.",
 * //   line: 1, column: 15, offset: 14, path: "$" }, warnings: [] }
 * ```
 * Never throws: anything that isn't a string is reported as an error.
 */
export function check(text: string, options: CheckOptions = {}): CheckResult {
  if (typeof text !== "string") {
    return { valid: false, error: { code: "empty", message: `Expected text, got ${text === null ? "null" : typeof text}.`, line: 1, column: 1, offset: 0, path: "$" }, warnings: [] };
  }
  const p = new Parser(text, options);
  try {
    const value = p.document();
    return { valid: true, value, warnings: p.warnings };
  } catch (e) {
    if (e instanceof Stop) return { valid: false, error: e.issue, warnings: p.warnings };
    if (e instanceof RangeError) {
      return { valid: false, error: p.issue("too-deep", p.i, "The data is nested too deeply to check.", "Lower the nesting, or lower maxDepth."), warnings: p.warnings };
    }
    throw e;
  }
}

/** True when the text is valid JSON (duplicate keys are allowed, as in JSON.parse). */
export function isValid(text: string, options: Omit<CheckOptions, "duplicateKeys"> = {}): boolean {
  return check(text, { ...options, duplicateKeys: "ignore" }).valid;
}
