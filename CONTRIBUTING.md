# Contributing to jsonchecker

Thanks for helping! jsonchecker checks JSON and explains every mistake in plain English. Every clearer message makes broken JSON quicker to fix for everyone.

## Ways to contribute

| You can… | How |
|---|---|
| Suggest a clearer message or hint | [Open an issue](https://github.com/ckgiri/jsonchecker/issues/new?template=feature-request.yml) with the broken JSON and the message you'd want |
| Report a wrong result | [Open a bug report](https://github.com/ckgiri/jsonchecker/issues/new?template=bug-report.yml): JSON that jsonchecker and `JSON.parse` disagree on is always a bug |
| Improve the docs | Typos, clearer wording, better examples. Small PRs are welcome without an issue |

## Set up

You need Node.js 18 or later.

```bash
git clone https://github.com/ckgiri/jsonchecker.git
cd jsonchecker
npm install
npm test           # all tests, including the comparison with JSON.parse
npm run typecheck  # TypeScript
npm run build      # builds dist/
node dist/cli.js some.json
```

## Project layout

| Path | What's in it |
|---|---|
| [src/check.ts](src/check.ts) | The parser: positions, paths, messages and hints |
| [src/format.ts](src/format.ts) | `codeFrame()` and `format()` |
| [src/cli.ts](src/cli.ts) | The `jsonchecker` command |
| [test/jsonchecker.test.ts](test/jsonchecker.test.ts) | Tests, including random comparisons with `JSON.parse` |

## Rules that keep jsonchecker reliable

1. **Agree with JSON.parse.** In strict mode, jsonchecker accepts exactly what `JSON.parse` accepts and returns the identical value. The random comparison tests must keep passing.
2. **Point at the fix.** The position is where the fix goes (after the value that needs a comma, not at the next key).
3. **Plain English.** Messages say what is wrong in one sentence; hints say what to type.
4. **Never throw, never pollute.** Bad input gives an error result, and `"__proto__"` keys stay own properties.
5. **Zero dependencies.**

## Tests

For every new message, add the broken input, the expected code, position and hint, and a near miss that must stay valid. Run `npm test` and `npm run typecheck` before opening a PR.

## Pull requests

- Keep each PR focused on one thing; several small PRs beat one large one.
- All checks must pass on Node 18, 20, 22 and 24.
- Don't bump the version or edit the changelog; that happens at release time.

## Code of conduct

Be kind and assume good intent. Everyone taking part agrees to the [Code of Conduct](CODE_OF_CONDUCT.md).
