# CI/CD Integration

How to run Retrograde in CI, and how to watch your committed design tokens for drift.

The copyable workflow lives at [`examples/workflows/token-drift.yml`](./workflows/token-drift.yml). This page explains what it does and what it deliberately does not do.

## The model: detect, don't commit

Retrograde calls a paid AI provider and produces a generated file. Two consequences shape every recommendation here:

1. **No workflow writes to your default branch.** Drift shows up as a job summary, an artifact, and (optionally) a failing check. A human commits the regenerated tokens. Bot pushes to a protected branch are the failure mode this design avoids — recursive runs, unreviewed generated output, and a branch protection bypass all at once.
2. **Extraction is not free and not instant.** Run it on the paths that matter, not on every push. See [Cost and rate limits](#cost-and-rate-limits).

## Quick start

1. Copy `examples/workflows/token-drift.yml` into `.github/workflows/` in your repository.
2. Add your provider key as a repository secret: **Settings → Secrets and variables → Actions → New repository secret**, named `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY` — set the same name in the workflow's `env:` block).
3. Set `TOKENS_PATH` in the workflow's `env:` block to wherever your committed tokens live.
4. Adjust the `paths:` filter to the directories that actually hold styles.

That is the whole setup. Drift appears in the PR's checks as a job summary plus a `token-drift` artifact.

### Making drift a red check

The workflow reports by default and fails only when told to. Two ways to flip it:

- Per run: dispatch it manually and tick **Fail the job when the committed tokens are stale**.
- Always: change the default in the workflow.

```yaml
env:
  FAIL_ON_DRIFT: 'true'
```

Start in reporting mode. Turn on failure once you trust that the extraction is stable for your codebase — an AI-backed extractor is not bit-identical run to run, and a check that flaps gets ignored.

## Behavior you should know before enabling it

### Missing secret

The workflow checks for the key before spending anything and stops with an annotation naming the exact setting to change. It never echoes the value.

Retrograde itself behaves the same way: `retrograde extract --no-interactive` with no key in the environment exits non-zero with a message naming the variable to set, rather than prompting for a key that nobody is there to type. That behavior is covered by `scripts/smoke-package.sh`.

### Fork pull requests

GitHub does not expose secrets to workflows triggered by a PR from a fork, so extraction cannot run there. The workflow **skips** on fork PRs rather than failing a contributor's check for something they cannot fix.

`pull_request_target` would make secrets available to fork PRs — and would run this repository's workflow against untrusted code with a key in the environment. Retrograde's examples do not use it, and neither should yours.

### Secrets and source in logs and artifacts

- The key is passed only to the steps that need it, and only via `env:`.
- The `if [ -z "${ANTHROPIC_API_KEY}" ]` check tests presence, never printing the value. GitHub also masks registered secrets in logs, but do not rely on masking as the only control.
- The uploaded artifact contains the generated tokens and the diff of that one file — not the source files that were analyzed, and not the request payloads sent to the provider.
- The diff step is scoped to `-- "${TOKENS_PATH}"` for the same reason.

### Cost and rate limits

Each run is a real, billable set of provider requests, and the amount scales with how much of your codebase matches the discovery scan.

- **Mode** drives cost most. `quick` is AST-first and cheapest; `balanced` is the default recommendation; `thorough` makes multiple passes and costs the most. `--mode balanced` in the example is a deliberate middle.
- **Scope the trigger.** The `paths:` filter is the single most effective cost control. A token-drift check on a docs-only PR is pure spend.
- **Rate limits** surface as provider 429s. Retrograde retries with exponential backoff, and `balanced`/`thorough` insert deliberate delays between batches and passes. A large repository on a low rate limit will therefore be slow rather than failing — budget the wall-clock, or drop to `quick`.
- **Do not run it on `push` to every branch**, on a tight `schedule`, or from a `postinstall` hook. All three multiply cost with no added signal.

## This repository's own CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) is Retrograde's own pipeline, and it is worth reading as a reference for the two jobs every Node CLI wants:

- **`verify`** — `npm ci`, `npm run typecheck`, `npm run build`, `npm run lint`, `npm test` on Node 18, 20, and 22, from a clean checkout. No API key is set, so the suite never reaches a provider.
- **`smoke`** — `scripts/smoke-package.sh`: packs the tarball, installs it into a throwaway project, and drives the real `retrograde` binary. A broken `files` or `bin` entry fails here instead of after publishing. Run it locally with `./scripts/smoke-package.sh`.

Both jobs declare `permissions: contents: read` and cancel superseded runs via `concurrency`.

## Local usage

Add the scripts you actually want people to run by hand:

```json
{
  "scripts": {
    "tokens:extract": "retrograde extract --mode balanced --no-interactive --output design-system/figma-tokens.json",
    "tokens:check": "npm run tokens:extract && git diff --exit-code -- design-system/figma-tokens.json"
  }
}
```

`tokens:check` is the same idea as the workflow, on your machine, and is the command to run when the drift check goes red.

Skip the pre-commit hook. A hook that makes a paid, multi-second AI request on every commit is a hook people uninstall.

## Other CI providers

The workflow's logic is four steps — check the secret is present, extract to a fixed path, diff that one path, publish the diff — and ports directly. Keep the invariants:

- Fixed output path, so diffs mean something.
- Key from the provider's secret store, never a plain variable, never echoed.
- No push to a protected branch.
- Skip, don't fail, when the key is legitimately unavailable (forks, external contributors).
