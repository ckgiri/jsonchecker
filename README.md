<div align="center">

<h1>jsonchecker</h1>

<h3>Check JSON, and know exactly what's wrong and how to fix it.</h3>

<p>
  <a href="https://www.npmjs.com/package/@jsonchecker/jsonchecker"><img src="https://img.shields.io/npm/v/@jsonchecker/jsonchecker?color=blue" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@jsonchecker/jsonchecker?activeTab=dependencies"><img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="zero dependencies"></a>
  <a href="https://www.npmjs.com/package/@jsonchecker/jsonchecker"><img src="https://img.shields.io/npm/types/@jsonchecker/jsonchecker" alt="TypeScript types included"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/@jsonchecker/jsonchecker" alt="MIT license"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-brightgreen" alt="contributions welcome"></a>
</p>

<p>
  <a href="#installation">Installation</a> ·
  <a href="#command-line">Command line</a> ·
  <a href="#in-your-code">In your code</a> ·
  <a href="#what-it-explains">What it explains</a> ·
  <a href="#jsonc-tsconfig-and-vs-code">JSONC</a> ·
  <a href="#in-ci">In CI</a> ·
  <a href="#api">API</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#sponsors">Sponsors</a>
</p>

</div>

**jsonchecker** is a lightweight, zero-dependency JSON validator that explains every mistake in plain English. Where `JSON.parse` says `Unexpected string in JSON at position 31`, jsonchecker shows the line, the column, where in the data it happened, the code around it with a caret, and how to fix it.

```bash
npx @jsonchecker/jsonchecker package.json
```

```
✖ Missing comma between two entries. package.json:3:21 · $ · missing-comma
  1 | {
  2 |   "name": "shop",
> 3 |   "version": "1.0.0"
    |                     ^
  4 |   "private": true,
  5 | }
  Hint: Add a comma at the end of this line.
```

## ✨ Features

- 🎯 **Exact location**: line, column, offset, and the path in the data, such as `$.users[2].name`
- 🖍️ **Code frame**: the lines around the problem, with a caret under it
- 💡 **Fix hints** for 20 common mistakes: trailing commas, missing commas and colons, single quotes, unquoted keys, comments, `NaN` and `undefined`, Python's `True` and `None`, raw line breaks in strings, invalid escapes like `C:\data`, leading zeros, hex numbers, unclosed brackets (with where they were opened), and more
- 👯 **Duplicate keys**: `JSON.parse` silently keeps the last one; jsonchecker tells you, with both positions
- 🧩 **JSONC**: comments and trailing commas for `tsconfig.json`, `jsconfig.json`, VS Code settings and `.jsonc` files, detected automatically by the CLI
- ✅ **Same result as JSON.parse**: tested against `JSON.parse` on 3,000 random documents and 40,000 broken variants; it accepts exactly what `JSON.parse` accepts and returns the identical value
- 🛡️ **Safe**: `"__proto__"` keys can't pollute prototypes, very deep nesting gives a clear error instead of a crash, and it never throws
- 📦 **Zero dependencies**: 4.8 KB minified and gzipped; Node.js 18+, browsers, Deno, Bun and edge runtimes, ESM and CommonJS, with TypeScript types

## Installation

```bash
npm install @jsonchecker/jsonchecker
```

The command is called `jsonchecker` once installed. Without installing: `npx @jsonchecker/jsonchecker <file>`.

## Command line

```bash
jsonchecker data.json                 # one file
jsonchecker config/*.json             # several files
cat response.json | jsonchecker       # standard input
jsonchecker data.json --json          # results as JSON
jsonchecker settings.json --jsonc     # allow comments and trailing commas
jsonchecker data.json --strict        # no comments anywhere; duplicate keys are errors
jsonchecker data.json --quiet         # errors only
```

Exit code `0` means every file is valid, `1` means at least one has an error, and `2` means a usage problem, such as a file that can't be read.

## In your code

```js
import { check, format, isValid } from "@jsonchecker/jsonchecker";

const result = check('{"name": "Ann",}');
// {
//   valid: false,
//   error: {
//     code: "trailing-comma",
//     message: "Trailing comma before }.",
//     hint: "Remove the last comma.",
//     line: 1, column: 15, offset: 14, path: "$"
//   },
//   warnings: []
// }

check('{"name": "Ann"}');        // { valid: true, value: { name: "Ann" }, warnings: [] }
isValid("[1, 2]");               // true

console.log(format(text, result, { file: "user.json" })); // the readable report shown above
```

Show errors in your app or editor, such as in a settings page or an API playground:

```js
const { valid, value, error } = check(textarea.value);
if (!valid) showError(`Line ${error.line}: ${error.message} ${error.hint ?? ""}`);
```

## What it explains

| Input | Code | Message and hint |
|---|---|---|
| `{"a": 1,}` | `trailing-comma` | Trailing comma before }. *Remove the last comma.* |
| `{"a": 1 "b": 2}` | `missing-comma` | Missing comma between two entries. *Add a comma after this value.* |
| `{'a': 1}` | `single-quotes` | Keys must use double quotes. *Write "a".* |
| `{a: 1}` | `unquoted-key` | Keys must be in double quotes. *Write "a".* |
| `{"a" 1}` / `{"a" = 1}` | `missing-colon` | Missing ":" after the key "a". *Replace = with :.* |
| `// note` | `comment` | JSON doesn't allow comments. *Use the jsonc option for tsconfig and VS Code files.* |
| `[NaN]` / `{"a": undefined}` | `not-a-number` | JSON has no NaN. *Use null, or a string.* |
| `[True]` / `[None]` | `unquoted-value` | "True" must be lowercase in JSON. *Write true.* |
| `"C:\data"` | `invalid-escape` | "\d" isn't a valid escape in JSON. *To keep the backslash, double it.* |
| `"line` ↵ `break"` | `control-character` | A string can't contain a raw line break. *Write it as \n.* |
| `{"zip": 007}` | `leading-zero` | Numbers can't have leading zeros. *Put it in quotes if it's a code.* |
| `[0x1F]` | `invalid-number` | JSON has no hexadecimal numbers. *Write it in decimal: 31.* |
| `{"age": 3O}` | `unexpected-character` | Unexpected "O" right after a value. *The letter O instead of the digit 0?* |
| `{"a": [1, 2}` | `unexpected-character` | This array, opened at line 1, column 7, ends with "}". |
| `{"a": 1` | `unclosed-object` | The object opened at line 1, column 1 is never closed. |
| `{"a":1}{"b":2}` | `extra-content` | More than one top-level value. *Wrap them in [ ].* |
| `{"a": 1, "a": 2}` | `duplicate-key` (warning) | The key "a" appears twice. *JSON.parse keeps only the last one.* |

Also: `empty`, `unexpected-end`, `unclosed-array`, `unclosed-string`, `too-deep` and `byte-order-mark` (a warning, because `JSON.parse` rejects a BOM).

## JSONC: tsconfig and VS Code

`tsconfig.json`, `jsconfig.json` and VS Code's settings allow comments and trailing commas. Turn that on with `jsonc`:

```js
check(text, { jsonc: true });
```

The CLI does it automatically for `.jsonc` files and files named `tsconfig*.json` or `jsconfig*.json`. Use `--jsonc` for other files, or `--strict` to never allow it.

## In CI

```yaml
- run: npx @jsonchecker/jsonchecker $(git ls-files '*.json')
```

The step fails with a readable report when any JSON file in the repo is broken.

## API

| Export | What it does |
|---|---|
| `check(text, options?)` | `{ valid, value?, error?, warnings }`. Never throws |
| `isValid(text, options?)` | `true` when `JSON.parse` would accept the text |
| `format(text, result, options?)` | A readable report with code frames and hints. Options: `file`, `color`, `context` |
| `codeFrame(text, issue, options?)` | Just the lines around one issue, with a caret |

`check()` options:

| Option | Default | What it does |
|---|---|---|
| `jsonc` | `false` | Allow comments and trailing commas |
| `duplicateKeys` | `"warn"` | `"warn"`, `"error"` or `"ignore"` |
| `maxDepth` | `1000` | Deepest nesting before a `too-deep` error |

Each issue has `code`, `message`, `hint` (when there's a common fix), `line`, `column`, `offset` and `path`. Lines and columns start at 1, and columns count UTF-16 code units, like most editors.

## Contributing

**jsonchecker is open source and contributions are welcome.** The best contribution is a mistake that deserves a clearer message: send the broken JSON and the message you'd want.

```bash
git clone https://github.com/ckgiri/jsonchecker.git
cd jsonchecker
npm install
npm test
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the project layout and the rules that keep jsonchecker reliable. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Sponsors

**Free and open source, MIT-licensed.** If this project saves you or your team time, sponsoring is the best way to give back. It funds maintenance, security fixes and new features across all my open-source packages, so they stay reliable, independent and free for everyone.

<p>
  <a href="https://github.com/sponsors/ckgiri"><img src="https://img.shields.io/badge/Sponsor-ckgiri-ea4aaa?logo=githubsponsors&logoColor=white" alt="Sponsor ckgiri on GitHub"></a>
</p>

| Sponsor as | You get |
|---|---|
| **A company** | Your logo here, with a link to your site, and early answers on issues that affect you |
| **An individual** | Your name here, and my thanks |

Thank you to everyone who supports this work. Your logo or name could be the first one here: [become a sponsor](https://github.com/sponsors/ckgiri).

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © CK Giri
