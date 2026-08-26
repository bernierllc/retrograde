# Retrograde

**Run the design handoff in reverse.** Retrograde reads the design tokens already living in your codebase and generates Figma Tokens Plugin JSON — so your design file catches up with the code, instead of the other way around.

Retrograde analyzes your CSS, SCSS, JavaScript, and TypeScript files to identify design tokens (colors, spacing, typography, etc.) and converts them into a format compatible with the [Figma Tokens plugin](https://www.figma.com/community/plugin/843461159747178978/Figma-Tokens).

## Features

- **AI-Powered Extraction**: Uses Claude (Anthropic) or GPT-4 (OpenAI) to intelligently identify and organize design tokens
- **Multiple Analysis Modes**: Choose between Quick, Balanced, or Thorough analysis based on your needs
- **Framework Agnostic**: Supports CSS, SCSS, styled-components, CSS-in-JS, and JavaScript/TypeScript theme objects
- **Semantic Naming**: Automatically generates hierarchical token names following Figma Tokens conventions
- **Design System Health Analysis**: Automatic health check with 0-100 scoring
  - Identifies undefined token references (used but not defined)
  - Detects orphaned tokens (defined but never used)
  - Finds naming inconsistencies across your codebase
  - Provides exact file:line locations for all findings
  - Suggests actionable remediation steps
- **Duplicate Detection**: Identifies and consolidates duplicate token values
- **Comprehensive Reports**: Generates detailed reports with recommendations and next steps
- **Interactive CLI**: Guides you through the extraction process with smart defaults

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [API Key Setup](#api-key-setup)
- [Usage](#usage)
  - [Extract Command](#extract-command)
  - [Command Options](#command-options)
- [Analysis Modes](#analysis-modes)
  - [Quick Mode](#quick-mode)
  - [Balanced Mode](#balanced-mode)
  - [Thorough Mode](#thorough-mode)
- [Configuration](#configuration)
- [Output Files](#output-files)
- [Figma Tokens Integration](#figma-tokens-integration)
- [Examples](#examples)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

## Installation

### As a Package Dependency

```bash
npm install @bernierllc/retrograde
```

### Global Installation

```bash
npm install -g @bernierllc/retrograde
```

### Running with npx (No Installation)

```bash
npx @bernierllc/retrograde extract
```

## Quick Start

Navigate to your project directory and run:

```bash
retrograde extract
```

The CLI will:
1. Scan your codebase to understand its structure
2. Recommend an analysis mode based on project size
3. Prompt you to select a mode (or use `--mode` flag)
4. Extract tokens using AI analysis
5. Generate `figma-tokens.json` and optional reports

## API Key Setup

Retrograde requires an API key from either Anthropic (recommended) or OpenAI.

### Option 1: Environment Variables (Recommended for CI/CD)

```bash
# For Anthropic (Claude)
export ANTHROPIC_API_KEY="sk-ant-..."

# For OpenAI (GPT-4)
export OPENAI_API_KEY="sk-..."
```

Add to your `.bashrc`, `.zshrc`, or `.env` file for persistence.

`--no-interactive` requires one of these to be set: with no key in the environment the CLI
exits non-zero naming the variable to set, rather than prompting where nobody can answer.

### Option 2: Interactive Prompt (Recommended for Local Development)

When you run the tool without an API key, it will prompt you to:
1. Choose your AI provider (Anthropic or OpenAI)
2. Enter your API key
3. Optionally save it to `~/.retrograde.config.json`

### Option 3: Configuration File

Create `~/.retrograde.config.json`:

```json
{
  "anthropicApiKey": "sk-ant-...",
  "openaiApiKey": "sk-..."
}
```

The tool will use the first available key it finds.

### Getting API Keys

**Anthropic (Claude) - Recommended**
- Visit: https://console.anthropic.com/
- Create an account or sign in
- Go to API Keys section
- Generate a new API key
- Cost: ~$0.50-$2.00 per codebase extraction

**OpenAI (GPT-4)**
- Visit: https://platform.openai.com/
- Create an account or sign in
- Go to API Keys section
- Generate a new API key
- Cost: Similar to Anthropic, varies by mode

## Usage

### Extract Command

Extract design tokens from your current directory:

```bash
retrograde extract
```

### Command Options

```bash
retrograde extract [options]
```

#### Options

| Option | Description | Default |
|--------|-------------|---------|
| `-m, --mode <mode>` | Analysis mode: `quick`, `balanced`, or `thorough` | Interactive prompt |
| `--no-interactive` | Skip interactive questions and use defaults | Interactive mode |
| `-o, --output <path>` | Output file path for tokens JSON | `./figma-tokens.json` |
| `--no-report` | Skip generating the extraction report | Report generated |
| `--no-audit` | Skip generating audit/cleanup tasks | Audit generated |
| `-h, --help` | Display help information | - |
| `-V, --version` | Display version number | - |

#### Examples

**Quick extraction with defaults:**
```bash
retrograde extract
```

**Non-interactive with specific mode:**
```bash
retrograde extract --mode balanced --no-interactive
```

**Custom output path:**
```bash
retrograde extract -o ./design-system/tokens.json
```

**Skip reports and audits:**
```bash
retrograde extract --no-report --no-audit
```

## Analysis Modes

Retrograde offers three analysis modes, each balancing speed, cost, and accuracy.

### Quick Mode (Recommended)

**Best for:** Most projects, general use, projects with many files

**How it works:**
1. Uses AST parsers (PostCSS, Babel) to quickly extract tokens from files
2. Sends extracted tokens to AI for semantic grouping and naming
3. Minimal API calls (1-2 per extraction)

**Characteristics:**
- **Speed**: ~30-60 seconds
- **Cost**: $0.10-$0.50
- **Accuracy**: 85% (based on real-world testing)
- **Reliability**: Won't hit rate limits or JSON truncation issues
- **Best for**: Projects of any size with diverse styling patterns

**Use when:**
- You want reliable results without API issues (Recommended for most use cases)
- Your project has many files (50+ style files)
- You're on a free API tier or have rate limits
- You want fast, cost-effective extraction

### Balanced Mode

**Best for:** Small projects (<20 files), premium API tiers

**How it works:**
1. Loads file contents directly from disk
2. Sends files in batches to AI for comprehensive analysis
3. Single-pass analysis handles all pattern types
4. Merges results from all batches

**Characteristics:**
- **Speed**: ~90 seconds (for small projects)
- **Cost**: $0.50-$1.50
- **Accuracy**: 85%
- **Limitations**: May hit rate limits or JSON truncation with large projects (50+ files)

**Use when:**
- You have a small project with <20 style files
- You're on a premium API tier with higher rate limits
- You prefer AI to analyze full file contents directly

⚠️ **Warning**: For projects with many files, this mode may encounter:
- JSON truncation errors (AI response exceeds token limit)
- Rate limit errors (too many API calls)
- Use Quick Mode instead for projects with 50+ files

### Thorough Mode

**Best for:** Small projects (<20 files) where maximum accuracy is critical, premium API tiers

**How it works:**
1. **Pass 1**: Analyzes each file individually to extract all potential tokens
2. **Pass 2**: Compares tokens across files to find patterns and duplicates
3. **Pass 3**: Organizes tokens into semantic hierarchy (core/semantic/component)
4. **Pass 4**: Creates aliases and references between related tokens

**Characteristics:**
- **Speed**: ~2-5 minutes (for small projects)
- **Cost**: $1.00-$5.00+
- **Accuracy**: 95% (theoretical)
- **Limitations**: 4-pass pipeline makes many API calls, prone to rate limits and JSON truncation

**Use when:**
- You have a very small project (<10 files)
- You're on an enterprise API tier with high rate limits
- Maximum accuracy is absolutely critical
- Cost and reliability are not concerns

⚠️ **Warning**: This mode is most likely to encounter issues:
- JSON truncation errors (AI responses exceed token limits)
- Rate limit errors (4 passes = 4x the API calls)
- For projects with many files, use Quick Mode instead

## Configuration

Retrograde uses smart defaults but can be customized via command-line options.

### Project Discovery

The tool automatically discovers:
- **Frameworks**: React, Vue, Angular, Svelte, etc.
- **Style Files**: CSS, SCSS, LESS, Stylus
- **Component Files**: JS, JSX, TS, TSX
- **Token Files**: Dedicated theme/token files
- **Existing Tokens**: Figma Tokens JSON files

### File Inclusion/Exclusion

By default, the tool:
- **Includes**: `src/`, `styles/`, `components/`, `theme/`, `tokens/`
- **Excludes**: `node_modules/`, `dist/`, `build/`, `.git/`, `test/`, `tests/`

To customize, modify the discovery scanner in your code or use a configuration file (future feature).

## Output Files

### figma-tokens.json

The primary output file containing all extracted tokens in Figma Tokens Plugin v2 format.

```json
{
  "colors": {
    "primary": {
      "500": {
        "value": "#0ea5e9",
        "type": "color"
      }
    }
  },
  "spacing": {
    "md": {
      "value": "16px",
      "type": "spacing"
    }
  }
}
```

### figma-tokens.health.md

Design system health analysis report with:
- **Health Score**: 0-100 rating based on token quality
- **Undefined Tokens**: Tokens referenced but never defined, with:
  - Exact file:line locations where they're used
  - Usage counts
  - Suggested remediation actions
- **Orphaned Tokens**: Tokens defined but never used, with:
  - Definition locations
  - Recommendations (remove/document/review)
- **Naming Inconsistencies**: Format/case/prefix mismatches, with:
  - List of conflicting token names
  - Standardization suggestions

Example findings:
```markdown
## Undefined Token References
### `spacing.lg`
**Usage Count:** 3
**Suggested Action:** Add SCSS variable: $spacing-lg: <value>;
**Locations:**
- `src/components/Button.tsx:45`
- `src/layouts/Header.tsx:23`
```

#### How the health score is calculated

The score starts at 100 and subtracts two penalties:

```
undefined penalty = undefined / (definitions + undefined) * 50
orphaned  penalty = orphaned  / definitions              * 30
score             = max(0, round(100 - undefined penalty - orphaned penalty))
```

So undefined references cost at most 50 points, unused definitions at most 30,
and a project with no definitions at all scores 0 rather than a misleading 100.

#### What the score does and does not claim

It claims: of the tokens Retrograde extracted, this share resolve to a
definition and this share are used somewhere. That is a signal about the
consistency of your token layer, not a grade on your design system.

It does not claim:

- **Completeness.** Only extracted tokens are scored. Anything the extractor
  missed - a hardcoded hex, a computed value, a file outside the analyzed set -
  is invisible to the score, so a high score is not proof of coverage.
- **Correctness of the definition/reference split.** A token is treated as a
  reference when its value points at another token (`$name`, `@name`,
  `var(--name)`, `{color.brand}`) and as a definition otherwise. A file that
  both declares and aliases in one line is counted once.
- **That every finding is real.** Matching normalizes case, prefixes, and
  separators, so `$brand-blue`, `--brand-blue`, and `brand_blue` are one token.
  That is usually what you want, and it is occasionally wrong.

#### Reviewing the findings

Treat the report as a punch list to check, not a task list to execute:

- **Undefined tokens** are the highest-value findings - each one is a
  reference that resolves to nothing at runtime. Check the reported
  `file:line` before changing anything.
- **Orphaned tokens** are only unused *as far as the extraction saw*. Tokens
  consumed by string interpolation, a CMS, or another repository will look
  orphaned. The `document` recommendation (chart and Radix tokens) exists
  because those are usually intentional.
- **Naming inconsistencies** are style findings. Renaming a token is a
  breaking change for its consumers; batch them, don't drip them.
- **Locations** are repository-relative paths with 1-based line numbers, and
  at most 10 are listed per token while `usageCount` reports the true total.
  `node_modules`, `dist`, `.next`, and `.git` are never searched.

### token-extraction-report.md (optional)

A human-readable report with:
- Extraction summary and statistics
- Token breakdown by category
- Recommendations for improvement
- Next steps for Figma integration

See [examples/sample-report.md](./examples/sample-report.md) for a complete example.

### token-audit.json (optional)

A structured list of cleanup tasks and potential issues:
- Duplicate tokens to consolidate
- Inconsistent naming to fix
- Missing tokens to add
- Semantic organization suggestions

## Figma Tokens Integration

### Installing the Figma Tokens Plugin

1. Open Figma
2. Go to **Plugins** → **Browse plugins in Community**
3. Search for **"Figma Tokens"**
4. Click **Install**

### Importing Your Tokens

1. Open the Figma Tokens plugin in your design file
2. Click the **Settings** icon (gear icon)
3. Select **Import** → **Load from JSON**
4. Upload your generated `figma-tokens.json` file
5. Click **Import**

### Applying Tokens to Designs

1. Select any element in Figma
2. Open the Figma Tokens plugin
3. Click on a token to apply it (e.g., a color token to fill)
4. Tokens will update automatically when changed

### Syncing with Your Codebase

To keep tokens in sync between code and design:

1. **Version Control**: Commit `figma-tokens.json` to your repository
2. **Re-run Extraction**: When tokens change in code, run the extractor again
3. **Update Figma**: Import the updated JSON into Figma Tokens
4. **Two-Way Sync**: Consider using Figma Tokens' GitHub sync feature for automatic updates

## Examples

### Example 1: Basic Extraction

```bash
cd my-react-app
retrograde extract
```

Output:
```
Scanning project...
Found 45 files (3,200 lines)
Frameworks: react, styled-components

Recommended mode: BALANCED
Cost: $0.85 | Time: ~90s | Accuracy: 85%

Select Analysis Mode:
> BALANCED [RECOMMENDED]
  QUICK
  THOROUGH

Extracting tokens...
✓ Pass 1 complete (45 files)
✓ Tokens refined

Files written:
  • ./figma-tokens.json
  • ./token-extraction-report.md
  • ./token-audit.json
```

### Example 2: Large Project (Thorough Mode)

```bash
retrograde extract --mode thorough -o ./design-system/tokens.json
```

Output:
```
Scanning project...
Found 230 files (28,500 lines)
Frameworks: react, typescript, emotion

Using mode: THOROUGH
Cost: $3.20 | Time: ~240s | Accuracy: 95%

Extracting tokens...
✓ Pass 1: Per-file extraction (230 files)
✓ Pass 2: Pattern detection (45 patterns found)
✓ Pass 3: Semantic grouping (3 tiers)
✓ Pass 4: Alias detection (67 aliases created)

Files written:
  • ./design-system/tokens.json
  • ./token-extraction-report.md
  • ./token-audit.json
```

### Example 3: CI/CD Integration

Copy [`examples/workflows/token-drift.yml`](./examples/workflows/token-drift.yml) into your
repository's `.github/workflows/`, add `ANTHROPIC_API_KEY` as an Actions secret, and point
`TOKENS_PATH` at your committed tokens. It runs Retrograde non-interactively, publishes the
diff as a job summary and an artifact, and optionally fails the check when the committed
tokens are stale.

No workflow commits or pushes generated tokens — drift is reported, a human commits. See
[examples/ci-cd-example.md](./examples/ci-cd-example.md) for the missing-secret, fork-PR,
cost, and rate-limit behavior.

### Example 4: NPM Scripts

```json
{
  "scripts": {
    "tokens:extract": "retrograde extract",
    "tokens:quick": "retrograde extract --mode quick --no-interactive",
    "tokens:balanced": "retrograde extract --mode balanced --no-interactive",
    "tokens:thorough": "retrograde extract --mode thorough --no-interactive"
  }
}
```

## Troubleshooting

For common issues and solutions, see [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

**Quick Links:**
- [API Key Issues](./TROUBLESHOOTING.md#api-key-issues)
- [File Parsing Errors](./TROUBLESHOOTING.md#file-parsing-errors)
- [AI Timeout/Rate Limits](./TROUBLESHOOTING.md#ai-timeout-and-rate-limits)
- [Output Validation Errors](./TROUBLESHOOTING.md#output-validation-errors)
- [Common Questions](./TROUBLESHOOTING.md#common-questions)

## Contributing

We welcome contributions!

### Development Setup

```bash
# Clone the repository
git clone https://github.com/bernierllc/retrograde.git
cd retrograde

# Install dependencies
npm install

# Build the project
npm run build

# Run tests
npm test

# Run linter
npm run lint

# Type-check without emitting
npm run typecheck

# Smoke-test the packaged CLI (packs the tarball and drives the real binary)
./scripts/smoke-package.sh
```

CI runs exactly these on Node 18, 20, and 22 — see
[`.github/workflows/ci.yml`](./.github/workflows/ci.yml).

### Running Locally

```bash
# Build and link globally
npm run build
npm link

# Use the CLI
retrograde extract
```

### Testing Changes

```bash
# Run test suite
npm test

# Run tests in watch mode
npm test -- --watch

# Run specific test file
npm test -- src/commands/extract.test.ts
```

### Submitting Changes

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Make your changes
4. Run tests: `npm test`
5. Run linter: `npm run lint`
6. Type-check: `npm run typecheck`
7. Commit your changes: `git commit -m "feat: add my feature"`
8. Push to your fork: `git push origin feature/my-feature`
9. Open a Pull Request

## License

MIT License - see [LICENSE](./LICENSE) for details.

## Related Projects

- [Handoff](https://github.com/Convertiv/handoff-app) - Figma-to-code token pipeline (the other direction)
- [Figma Tokens Plugin](https://www.figma.com/community/plugin/843461159747178978/Figma-Tokens) - Manage design tokens in Figma
- [Style Dictionary](https://amzn.github.io/style-dictionary/) - Transform tokens to multiple platforms

## Support

- **Issues**: [GitHub Issues](https://github.com/bernierllc/retrograde/issues)
- **Discussions**: [GitHub Discussions](https://github.com/bernierllc/retrograde/discussions)

---

Made with ❤️ by [Bernier LLC](https://github.com/bernierllc)
