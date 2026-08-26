# Retrograde architecture

Retrograde reads a codebase's real styling and produces Figma-ready design
tokens plus a health audit. This document describes the live pipeline, who owns
what, and where to plug in new support — read it before adding a parser, a mode,
or an output format.

## The pipeline

```
retrograde extract
  │
  ├─ 1. Discovery        src/discovery/
  │      FileScanner globs the project for source files
  │      FrameworkDetector guesses the stack, file/line counts size the job
  │      → a mode recommendation the user can override with --mode
  │
  ├─ 2. Classification   src/extraction/registry.ts
  │      each discovered file → 'css' | 'js' | 'vue' | unsupported(+reason)
  │
  ├─ 3. Extraction       src/analysis/modes/{quick,balanced,thorough}.ts
  │      quick     AST parsers, then one AI pass to name and group
  │      balanced  one AI pass over file contents
  │      thorough  batched AI passes with cross-file reconciliation
  │      → ExtractedToken[] wrapped in a TokenSet
  │
  ├─ 4. Analysis         src/analysis/health-checker.ts (optional)
  │      undefined / orphaned tokens, naming inconsistencies, 0–100 score
  │
  └─ 5. Output           src/output/
         figma-tokens.ts  tokens.json for the Figma Tokens plugin
         report.ts        token-extraction-report.md
         audit.ts         the health audit
         cleanup.ts       suggested removals
```

`src/commands/extract.ts` is the only orchestrator. Everything below it is a
library: no module reaches back into the command, and no module prompts, spins,
or prints.

## Responsibilities

| Layer | Owns | Does not own |
|---|---|---|
| `discovery/` | Which files exist, how big the project is, what framework it looks like | What a file means |
| `extraction/registry.ts` | Which extensions are supported and by whom | Reading files |
| `extraction/parsers/` | Turning one file's text into `ExtractedToken[]` with real `file`/`line` provenance | Naming, grouping, deduping |
| `analysis/modes/` | How deep to look and how to spend AI budget | Which extensions exist |
| `analysis/ai-client.ts` | Talking to Anthropic/OpenAI | Prompt content (the modes own their prompts) |
| `analysis/health-checker.ts` | Definition/reference classification, findings, score | Extraction |
| `output/` | File formats | Deciding what is a token |

## The registry is the single source of truth for file support

`src/extraction/registry.ts` maps extension → parser family. Both sides derive
from it:

- `FileScanner`'s default include globs are `SCAN_INCLUDE_GLOBS`.
- Quick mode's dispatch is `classifyFiles()`.

This is deliberate. The scanner used to hardcode its own glob list while
`extract.ts` re-derived families with its own regexes; the two drifted, and
every `.vue` file the scanner counted was silently dropped before parsing. One
registry makes that class of bug impossible: a file the scanner finds is either
routed to a parser or reported with a reason.

**Nothing is silently dropped.** `classifyFiles()` returns an `unsupported`
array where each entry carries the reason, and quick mode prints them.

## Support matrix

| Extension | Family | Parser | Notes |
|---|---|---|---|
| `.css` | css | PostCSS | custom properties, declarations |
| `.scss` | css | PostCSS + `postcss-scss` | `$variables` and declarations |
| `.less` | css | PostCSS | `@variables` come through as ordinary declarations; Less-specific syntax is not understood |
| `.js` `.jsx` `.ts` `.tsx` | js | Babel | object literals, exported theme constants; JSX and decorators enabled |
| `.vue` | vue | VueParser → PostCSS + Babel | `<style>` and `<script>` blocks, `lang="scss"` honored |
| `.sass` | — | none | indented syntax has no parser here; convert to `.scss`, or use `--mode balanced` (which reads the text) |

CSS-in-JS (styled-components, Emotion) is only extracted where the values sit in
a plain object literal. Tokens written inside tagged template literals are seen
by the AI modes but not by the Babel parser.

**Mode selection changes analysis depth, not support truth.** Balanced and
thorough hand file contents to the model, so they can find tokens the AST
parsers miss — but the set of files considered is the same in every mode, and a
file is never supported in one mode and invisible in another.

## Line provenance in embedded blocks

A `.vue` file is a container, not a language, so `VueParser` reuses the CSS and
JS parsers rather than reimplementing them. To keep line numbers pointing at the
`.vue` file, each block's body is padded with `'\n'.repeat(startLine - 1)`
before parsing — the parser's own line numbers then land on the right line with
no offset arithmetic afterwards.

Block splitting is regex-based, with a known ceiling: a component that nests a
matching tag inside its `<template>` will confuse it. Swap in
`@vue/compiler-sfc` if that starts to matter.

## Extension points

### Registering a new parser

Adding Stylus support, end to end:

1. **Write the parser** — `src/extraction/parsers/stylus-parser.ts`, exposing
   `parse(filePath)` for file input and `parseContent(content, filePath)` so
   embedded blocks can reuse it. Return `ExtractedToken[]` with `file` and
   1-based `line` set from the source.
2. **Register the extension** — in `registry.ts`, add `'.styl': 'stylus'` to
   `PARSEABLE_EXTENSIONS` and `'stylus'` to `SourceFamily`. The scanner picks up
   the new glob and `classifyFiles()` gains a `stylus` bucket for free.
3. **Dispatch it** — pass the parser into `QuickMode`'s constructor and its
   files into `extract()`. The other modes need no change: they consume file
   contents, not families.
4. **Test with real files** — a temp-dir fixture through the real parser, plus a
   registry case. No parser mocks; a mocked parser only tests the mock.

If a format cannot be parsed, add it to `UNPARSEABLE_EXTENSIONS` with a reason
the user can act on. That is a complete, honest answer — better than a scanner
that counts the file and an extractor that ignores it.

### Adding a mode

Modes live in `src/analysis/modes/` and return a `TokenSet`. Keep the prompt in
the mode and the transport in `ai-client.ts`. A new mode must not introduce its
own idea of which files exist.

### Adding an output format

Add a generator in `src/output/` that consumes `TokenSet` (and `HealthReport`
where relevant) and writes a file. `HealthReport`'s shape is consumed by the
audit output — extend it additively.

## Testing conventions

Real files, real parsers, `fs.mkdtemp` fixtures. Mocks are for third-party
services only: the AI providers. Token names are untrusted text, so nothing in
extraction or analysis builds a shell command from them — the health checker's
location search is a Node `fs` walk with `String.includes`, which is also what
makes it work on Windows.
