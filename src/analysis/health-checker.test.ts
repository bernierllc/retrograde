import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { analyzeDesignSystemHealth } from './health-checker';
import type { ExtractedToken, TokenType, TokenValue } from '../types/tokens';

// Real files on a real temp dir - the location search reads the filesystem, so
// mocking fs would only test the mock.
describe('analyzeDesignSystemHealth', () => {
  let projectPath: string;

  beforeEach(async () => {
    projectPath = await fs.mkdtemp(path.join(os.tmpdir(), 'health-checker-'));
  });

  afterEach(async () => {
    await fs.rm(projectPath, { recursive: true, force: true });
  });

  const write = async (relPath: string, content: string) => {
    const full = path.join(projectPath, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf-8');
  };

  const reference = (name: string, file: string): ExtractedToken => ({
    name,
    value: `$${name}`, // A value starting with $ makes this a reference, not a definition.
    type: 'color',
    file,
    line: 1,
  });

  const definition = (
    name: string,
    value: TokenValue,
    file: string,
    type: TokenType = 'color'
  ): ExtractedToken => ({
    name,
    value,
    type,
    file,
    line: 1,
  });

  it('reports an undefined token with its real file locations', async () => {
    await write('src/button.css', '.a { color: var(--brand-blue); }\n.b { border-color: var(--brand-blue); }\n');

    const report = await analyzeDesignSystemHealth(
      [reference('--brand-blue', 'src/button.css')],
      projectPath
    );

    expect(report.summary.undefinedCount).toBe(1);
    const [undef] = report.undefinedTokens;
    expect(undef.token).toBe('--brand-blue');
    expect(undef.usageCount).toBe(2);
    expect(undef.locations).toEqual([
      { file: path.join('src', 'button.css'), line: 1, context: '.a { color: var(--brand-blue); }' },
      { file: path.join('src', 'button.css'), line: 2, context: '.b { border-color: var(--brand-blue); }' },
    ]);
  });

  it('treats a token name containing shell metacharacters as literal text', async () => {
    const sentinel = path.join(projectPath, 'pwned');
    const hostile = '"; touch ' + sentinel + '; echo "';
    await write('src/evil.css', `/* ${hostile} */\n`);

    const report = await analyzeDesignSystemHealth(
      [reference(hostile, 'src/evil.css')],
      projectPath
    );

    await expect(fs.access(sentinel)).rejects.toThrow(); // Nothing executed.
    expect(report.undefinedTokens[0].locations[0].line).toBe(1);
  });

  it('does not search node_modules or dist', async () => {
    await write('node_modules/pkg/index.js', 'const x = "--brand-blue";\n');
    await write('dist/bundle.js', 'const y = "--brand-blue";\n');
    await write('src/real.css', '.a { color: var(--brand-blue); }\n');

    const report = await analyzeDesignSystemHealth(
      [reference('--brand-blue', 'src/real.css')],
      projectPath
    );

    expect(report.undefinedTokens[0].usageCount).toBe(1);
    expect(report.undefinedTokens[0].locations[0].file).toBe(path.join('src', 'real.css'));
  });

  it('caps reported locations at 10 while still counting them all', async () => {
    const lines = Array.from({ length: 25 }, () => '.a { color: var(--brand-blue); }').join('\n');
    await write('src/many.css', lines + '\n');

    const report = await analyzeDesignSystemHealth(
      [reference('--brand-blue', 'src/many.css')],
      projectPath
    );

    expect(report.undefinedTokens[0].usageCount).toBe(25);
    expect(report.undefinedTokens[0].locations).toHaveLength(10);
  });

  it('reports a defined-but-unused token as orphaned', async () => {
    const report = await analyzeDesignSystemHealth(
      [definition('--unused', '#fff', 'src/theme.css')],
      projectPath
    );

    expect(report.summary.orphanedCount).toBe(1);
    expect(report.orphanedTokens[0].token).toBe('--unused');
    expect(report.summary.undefinedCount).toBe(0);
  });

  it('scores a project with matching definitions and references as healthy', async () => {
    const report = await analyzeDesignSystemHealth(
      [
        definition('--brand-blue', '#00f', 'src/theme.css'),
        reference('--brand-blue', 'src/button.css'),
      ],
      projectPath
    );

    expect(report.summary.undefinedCount).toBe(0);
    expect(report.summary.orphanedCount).toBe(0);
    expect(report.summary.healthScore).toBe(100);
  });

  it('survives a project path that does not exist', async () => {
    const report = await analyzeDesignSystemHealth(
      [reference('--brand-blue', 'src/button.css')],
      path.join(projectPath, 'nope')
    );

    // No filesystem match, so the reference-derived location stands.
    expect(report.undefinedTokens[0].locations).toEqual([
      { file: 'src/button.css', line: 1, context: '' },
    ]);
  });
  it('treats numeric and zero values as definitions, not references', async () => {
    // Regression: the value check required a string, so `16` and `0` were
    // classified as references and reported as undefined tokens.
    const report = await analyzeDesignSystemHealth(
      [
        definition('spacing-md', 16, 'src/theme.ts', 'spacing'),
        definition('opacity-none', 0, 'src/theme.ts', 'opacity'),
        reference('spacing-md', 'src/card.css'),
        reference('opacity-none', 'src/card.css'),
      ],
      projectPath
    );

    expect(report.summary.definitions).toBe(2);
    expect(report.summary.undefinedCount).toBe(0);
    expect(report.summary.orphanedCount).toBe(0);
  });

  it('matches an SCSS definition against a CSS custom-property reference', async () => {
    await write('src/_tokens.scss', '$brand-blue: #0000ff;\n');
    await write('src/button.css', '.a { color: var(--brand-blue); }\n');

    const report = await analyzeDesignSystemHealth(
      [
        definition('$brand-blue', '#0000ff', 'src/_tokens.scss'),
        reference('--brand-blue', 'src/button.css'),
      ],
      projectPath
    );

    // Normalization strips the `$` and `--` prefixes, so these are one token.
    expect(report.summary.undefinedCount).toBe(0);
    expect(report.summary.orphanedCount).toBe(0);
  });

  it('reports a theme-object alias whose target is missing as undefined', async () => {
    await write('src/theme.ts', "export const theme = { accent: '{color.brand}' };\n");

    const report = await analyzeDesignSystemHealth(
      [definition('accent', '{color.brand}', 'src/theme.ts')],
      projectPath
    );

    // A `{...}` value points at another token, so this is a reference.
    expect(report.summary.references).toBe(1);
    expect(report.undefinedTokens.map((t) => t.token)).toEqual(['accent']);
  });

  it('reports a renamed definition as orphaned and its old name as undefined', async () => {
    await write('src/theme.css', ':root { --brand-primary: #00f; }\n');
    await write('src/button.css', '.a { color: var(--brand-blue); }\n');

    const report = await analyzeDesignSystemHealth(
      [
        definition('--brand-primary', '#00f', 'src/theme.css'),
        reference('--brand-blue', 'src/button.css'),
      ],
      projectPath
    );

    expect(report.orphanedTokens.map((t) => t.token)).toEqual(['--brand-primary']);
    expect(report.undefinedTokens.map((t) => t.token)).toEqual(['--brand-blue']);
    expect(report.summary.healthScore).toBeLessThan(100);
  });

  it('flags a prefix mismatch between two spellings of the same token', async () => {
    const report = await analyzeDesignSystemHealth(
      [
        definition('$brand-blue', '#00f', 'src/_tokens.scss'),
        definition('--brand-blue', '#00f', 'src/theme.css'),
      ],
      projectPath
    );

    expect(report.namingInconsistencies).toHaveLength(1);
    const [issue] = report.namingInconsistencies;
    expect(issue.tokens.sort()).toEqual(['$brand-blue', '--brand-blue']);
    expect(issue.issue).toBe('prefix-mismatch');
  });

  it('flags a case mismatch and a separator mismatch separately', async () => {
    const report = await analyzeDesignSystemHealth(
      [
        definition('brand-blue', '#00f', 'src/theme.ts'),
        definition('BRAND-BLUE', '#00f', 'src/theme.ts'),
        definition('spacing_md', '16px', 'src/theme.ts', 'spacing'),
        definition('spacing.md', '16px', 'src/theme.ts', 'spacing'),
      ],
      projectPath
    );

    const byIssue = new Map(
      report.namingInconsistencies.map((i) => [i.issue, i])
    );
    expect(byIssue.get('case-mismatch')?.tokens.sort()).toEqual([
      'BRAND-BLUE',
      'brand-blue',
    ]);
    expect(byIssue.get('format-mismatch')?.tokens.sort()).toEqual([
      'spacing.md',
      'spacing_md',
    ]);
  });

  it('does not flag duplicate values under the same name as an inconsistency', async () => {
    const report = await analyzeDesignSystemHealth(
      [
        definition('--brand-blue', '#00f', 'src/theme.css'),
        definition('--brand-blue', '#0000ff', 'src/legacy.css'),
      ],
      projectPath
    );

    // Same name twice is a duplicate, not a naming inconsistency.
    expect(report.namingInconsistencies).toEqual([]);
  });

  it('recommends documenting an orphaned chart token rather than removing it', async () => {
    const report = await analyzeDesignSystemHealth(
      [
        definition('--chart-1', '#f00', 'src/theme.css'),
        definition('--legacy-gray', '#999', 'src/theme.css'),
      ],
      projectPath
    );

    const byToken = new Map(report.orphanedTokens.map((t) => [t.token, t]));
    expect(byToken.get('--chart-1')?.recommendation).toBe('document');
    expect(byToken.get('--legacy-gray')?.recommendation).toBe('remove');
  });
});
