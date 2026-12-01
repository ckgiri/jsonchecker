import { describe, expect, it } from "vitest";
import { check, codeFrame, format, isValid } from "../src/index";

const err = (text: string, options = {}) => {
  const r = check(text, options);
  expect(r.valid, `expected an error for ${JSON.stringify(text)}`).toBe(false);
  return r.error!;
};

describe("valid JSON", () => {
  it("returns the same value as JSON.parse", () => {
    const samples = [
      "{}",
      "[]",
      '""',
      "0",
      "-0",
      "1.5e-10",
      "-12.34E+5",
      "true",
      "false",
      "null",
      '{"a":[1,{"b":null}],"c":"d"}',
      '  \n\t\r [ 1 , 2 ] \n',
      String.raw`"quote \" backslash \\ slash \/ \b\f\n\r\t é \u00e9 \ud83d\ude00"`,
      '{"__proto__": {"polluted": true}, "constructor": 1}',
      "123456789012345678901234567890",
    ];
    for (const s of samples) {
      const r = check(s);
      expect(r.valid, s).toBe(true);
      expect(r.value, s).toStrictEqual(JSON.parse(s));
    }
  });

  it("never pollutes prototypes", () => {
    const r = check('{"__proto__": {"polluted": true}}');
    expect(Object.prototype.hasOwnProperty.call(r.value, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(r.value)).toBe(Object.prototype);
  });
});

describe("errors", () => {
  it("trailing commas", () => {
    expect(err('{\n  "name": "Ann",\n  "age": 30,\n}')).toMatchObject({ code: "trailing-comma", line: 3, column: 12, hint: "Remove the last comma." });
    expect(err("[1, 2,]")).toMatchObject({ code: "trailing-comma", line: 1, column: 6 });
  });

  it("missing commas, pointing just after the previous value", () => {
    expect(err('{\n  "name": "Ann"\n  "age": 30\n}')).toMatchObject({ code: "missing-comma", line: 2, column: 16, hint: "Add a comma at the end of this line." });
    expect(err("[1 2]")).toMatchObject({ code: "missing-comma", column: 3, hint: "Add a comma after this value." });
    expect(err('{"a": 1 "b": 2}')).toMatchObject({ code: "missing-comma", column: 8 });
  });

  it("quotes", () => {
    expect(err("{'name': 'Ann'}")).toMatchObject({ code: "single-quotes", hint: 'Write "name".' });
    expect(err("['Ann']")).toMatchObject({ code: "single-quotes", hint: 'Replace the single quotes with double quotes: "Ann".' });
    expect(err('{name: "Ann"}')).toMatchObject({ code: "unquoted-key", hint: 'Write "name".' });
    expect(err('{"a": hello}')).toMatchObject({ code: "unquoted-value", path: "$.a" });
  });

  it("strings", () => {
    expect(err('{"a": "hello}')).toMatchObject({ code: "unclosed-string", column: 7 });
    expect(err('{"a": "line\nbreak"}')).toMatchObject({ code: "control-character", line: 1, column: 12 });
    expect(err('["a\tb"]')).toMatchObject({ code: "control-character", hint: "Write the tab as \\t." });
    expect(err(String.raw`{"path": "C:\data"}`)).toMatchObject({ code: "invalid-escape", column: 13, path: "$.path" });
    expect(err(String.raw`{"path": "C:\data"}`).hint).toContain("double it");
    expect(err(String.raw`["\u12"]`)).toMatchObject({ code: "invalid-escape" });
    expect(err(String.raw`["it\'s"]`).hint).toBe("Write the apostrophe without a backslash.");
  });

  it("numbers", () => {
    expect(err('{"zip": 007}')).toMatchObject({ code: "leading-zero", path: "$.zip" });
    expect(err("[0x1F]")).toMatchObject({ code: "invalid-number", hint: "Write it in decimal: 31." });
    expect(err("[1.]").code).toBe("invalid-number");
    expect(err("[.5]").hint).toBe("Add a leading zero, e.g. 0.5.");
    expect(err("[+1]").code).toBe("invalid-number");
    expect(err("[1e]").code).toBe("invalid-number");
    expect(err("[-]").code).toBe("invalid-number");
    expect(err("[NaN]").code).toBe("not-a-number");
    expect(err("[-Infinity]").code).toBe("not-a-number");
    expect(err('{"a": undefined}').code).toBe("not-a-number");
  });

  it("words from other languages", () => {
    expect(err("[True]")).toMatchObject({ code: "unquoted-value", hint: "Write true." });
    expect(err("[NULL]").hint).toBe("Write null.");
    expect(err("[None]").hint).toBe("Write null.");
  });

  it("typos stuck to a value", () => {
    expect(err('{"age": 3O}')).toMatchObject({ code: "unexpected-character", hint: "Check for a typo, such as the letter O instead of the digit 0." });
    expect(err('["a"b]').code).toBe("unexpected-character");
  });

  it("structure", () => {
    expect(err('{\n  "a": [1, 2],\n  "b": 1\n')).toMatchObject({ code: "unclosed-object", message: "The object opened at line 1, column 1 is never closed." });
    expect(err("[1, [2, 3]").code).toBe("unclosed-array");
    expect(err('{"a": [1, 2}')).toMatchObject({ message: 'This array, opened at line 1, column 7, ends with "}".' });
    expect(err('{"a" 1}')).toMatchObject({ code: "missing-colon", column: 5 });
    expect(err('{"a" = 1}').hint).toBe("Replace = with :.");
    expect(err("[1,,2]").message).toBe("Empty item between two commas.");
    expect(err('[{"a": 1}]]').code).toBe("extra-content");
    expect(err('{"a":1}\n{"b":2}')).toMatchObject({ code: "extra-content", line: 2 });
    expect(err("{} ,").code).toBe("extra-content");
    expect(err("").code).toBe("empty");
    expect(err("  \n ").code).toBe("empty");
    expect(err("{").code).toBe("unclosed-object");
    expect(err('{"a":').code).toBe("unexpected-end");
    expect(err("[1 : 2]").hint).toContain("use an object");
  });

  it("gives the path to the problem", () => {
    expect(err('{"users": [{"name": "Ann"}, {"name": "Ben", "age": 3O}]}').path).toBe("$.users[1]");
    expect(err('{"a b": {"c": [0, 1, NaN]}}').path).toBe('$["a b"].c[2]');
  });

  it("comments, and JSONC", () => {
    const text = '{\n  // the name\n  "name": "Ann", /* inline */\n  "list": [1, 2,],\n}';
    expect(err(text)).toMatchObject({ code: "comment", line: 2 });
    const r = check(text, { jsonc: true });
    expect(r.valid).toBe(true);
    expect(r.value).toEqual({ name: "Ann", list: [1, 2] });
    expect(err("/* never closed", { jsonc: true }).code).toBe("unexpected-end");
  });

  it("is never thrown at", () => {
    for (const bad of [null, undefined, 42, {}, [], Symbol.iterator.description]) {
      expect(() => check(bad as never)).not.toThrow();
    }
    expect(check(null as never).valid).toBe(false);
  });
});

describe("warnings", () => {
  it("duplicate keys", () => {
    const r = check('{\n  "a": 1,\n  "b": {"x": 1, "x": 2},\n  "a": 3\n}');
    expect(r.valid).toBe(true);
    expect(r.value).toEqual({ a: 3, b: { x: 2 } });
    expect(r.warnings.map((w) => [w.code, w.path, w.line])).toEqual([
      ["duplicate-key", "$.b.x", 3],
      ["duplicate-key", "$.a", 4],
    ]);
    expect(r.warnings[1]!.hint).toBe("The first is at line 2, column 3. JSON.parse keeps only the last one.");
    expect(check('{"a":1,"a":2}', { duplicateKeys: "error" }).error!.code).toBe("duplicate-key");
    expect(check('{"a":1,"a":2}', { duplicateKeys: "ignore" }).warnings).toEqual([]);
  });

  it("byte order mark", () => {
    const r = check(String.fromCharCode(0xfeff) + '{"a":1}');
    expect(r.valid).toBe(true);
    expect(r.warnings[0]!.code).toBe("byte-order-mark");
  });
});

describe("nesting", () => {
  it("stops cleanly at maxDepth", () => {
    expect(err("[".repeat(1001) + "]".repeat(1001)).code).toBe("too-deep");
    expect(check("[".repeat(1000) + "]".repeat(1000)).valid).toBe(true);
    expect(check("[".repeat(50) + "]".repeat(50), { maxDepth: 10 }).error!.code).toBe("too-deep");
  });

  it("never crashes on extreme nesting", () => {
    const r = check("[".repeat(200_000), { maxDepth: Infinity });
    expect(r.valid).toBe(false);
    expect(["too-deep", "unclosed-array"]).toContain(r.error!.code);
  });
});

describe("agrees with JSON.parse", () => {
  // A small seeded random generator, so failures can be reproduced.
  let seed = 42;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
  const value = (depth: number): unknown => {
    const r = rand();
    if (depth > 3 || r < 0.35) return pick([0, -1, 1.5, 1e21, -2.5e-7, "", "text", 'q"uote', "é😀", "line\nbreak", "\u0001", true, false, null]);
    if (r < 0.7) return Array.from({ length: Math.floor(rand() * 4) }, () => value(depth + 1));
    return Object.fromEntries(Array.from({ length: Math.floor(rand() * 4) }, (_, i) => [pick(["a", "b", "key " + i, "__proto__", ""]) + i, value(depth + 1)]));
  };
  const parses = (s: string) => {
    try {
      JSON.parse(s);
      return true;
    } catch {
      return false;
    }
  };

  it("returns identical values for 3,000 random documents", () => {
    for (let n = 0; n < 3000; n++) {
      const text = JSON.stringify(value(0), null, pick([0, 2, "\t"]));
      const r = check(text);
      expect(r.valid, text).toBe(true);
      expect(r.value, text).toStrictEqual(JSON.parse(text));
    }
  });

  it("agrees on validity for 40,000 one-character mutations", () => {
    const chars = [",", ":", '"', "'", "{", "}", "[", "]", " ", "\n", "0", "1", "-", ".", "e", "a", "t", "\\", "/", "*", "x"];
    for (let n = 0; n < 40_000; n++) {
      const base = JSON.stringify(value(0), null, pick([0, 1]));
      const at = Math.floor(rand() * (base.length + 1));
      const op = rand();
      const text = op < 0.4 ? base.slice(0, at) + pick(chars) + base.slice(at) : op < 0.7 ? base.slice(0, at) + base.slice(at + 1) : base.slice(0, at) + pick(chars) + base.slice(at + 1);
      const ours = check(text, { duplicateKeys: "ignore" });
      expect(ours.valid, text).toBe(parses(text));
      if (ours.valid) expect(ours.value, text).toStrictEqual(JSON.parse(text));
      else expect(ours.error!.offset).toBeLessThanOrEqual(text.length);
    }
  });

  it("is fast on a large file", () => {
    const big = JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ id: i, name: "user " + i, tags: ["a", "b"], score: i / 7, active: i % 2 === 0 })));
    let best = Infinity;
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      expect(check(big).valid).toBe(true);
      best = Math.min(best, performance.now() - t);
    }
    expect(big.length).toBeGreaterThan(3_000_000);
    expect(best).toBeLessThan(1500);
  });
});

describe("isValid", () => {
  it("is true for anything JSON.parse accepts", () => {
    expect(isValid('{"a":1,"a":2}')).toBe(true);
    expect(isValid("{,}")).toBe(false);
    expect(isValid("[1,]", { jsonc: true })).toBe(true);
  });
});

describe("codeFrame and format", () => {
  const text = '{\n  "name": "Ann"\n  "age": 30\n}';
  const r = check(text);

  it("draws a caret under the problem", () => {
    expect(codeFrame(text, r.error!)).toBe(['  1 | {', '> 2 |   "name": "Ann"', '    |                ^', '  3 |   "age": 30', "  4 | }"].join("\n"));
  });

  it("keeps tabs aligned and cuts long lines", () => {
    expect(codeFrame('{\n\t"a": 1\n\t"b": 2}', check('{\n\t"a": 1\n\t"b": 2}').error!, { context: 0 })).toBe('> 2 | \t"a": 1\n    | \t      ^');
    const long = "[" + "1,".repeat(200) + "1 2]";
    const frame = codeFrame(long, check(long).error!, { context: 0 });
    expect(frame).toContain("…");
    const [line, caret] = frame.split("\n");
    expect(line![caret!.indexOf("^")]).toBe(" ");
    expect(line![caret!.indexOf("^") - 1]).toBe("1");
  });

  it("formats a report", () => {
    const out = format(text, r, { file: "user.json" });
    expect(out).toContain("✖ Missing comma between two entries. user.json:2:16 · $ · missing-comma");
    expect(out).toContain("Hint: Add a comma at the end of this line.");
    expect(format("{}", check("{}"))).toBe("");
    expect(format('{"a":1,"a":2}', check('{"a":1,"a":2}'))).toContain("⚠ The key");
    expect(format(text, r, { color: true })).toContain("\u001b[31m");
  });
});
