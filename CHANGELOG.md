# Changelog

## 1.0.0

First release.

- `check()`: validates JSON and explains the first syntax error with its line, column, path and a fix hint; reports duplicate keys and a byte order mark as warnings. Accepts exactly what `JSON.parse` accepts and returns the identical value.
- `jsonc` option for comments and trailing commas.
- `format()` and `codeFrame()` for readable reports.
- `jsonchecker` command: checks files or standard input, detects JSONC files by name, and exits with code 1 on errors.
