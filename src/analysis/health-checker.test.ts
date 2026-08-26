import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { analyzeDesignSystemHealth } from './health-checker';
import type { ExtractedToken } from '../types/tokens';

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
    type: 'other',
    file,
    line: 1,
  });

  const definition = (name: string, value: string, file: string): ExtractedToken => ({
    name,
    value,
    type: 'other',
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
});
