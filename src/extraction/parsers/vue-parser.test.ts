import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { VueParser } from './vue-parser';

// Real .vue files on disk driven through the real PostCSS and Babel parsers.
describe('VueParser', () => {
  let dir: string;
  let parser: VueParser;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vue-parser-'));
    parser = new VueParser();
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const writeComponent = async (name: string, content: string) => {
    const file = path.join(dir, name);
    await fs.writeFile(file, content, 'utf-8');
    return file;
  };

  it('extracts tokens from a plain <style> block with .vue line numbers', async () => {
    const file = await writeComponent(
      'Button.vue',
      [
        '<template>',
        '  <button class="btn">Go</button>',
        '</template>',
        '',
        '<style>',
        ':root {',
        '  --brand-blue: #0000ff;',
        '}',
        '</style>',
        '',
      ].join('\n')
    );

    const tokens = await parser.parse(file);
    const brand = tokens.find((t) => t.name === '--brand-blue');

    expect(brand).toBeDefined();
    expect(brand!.value).toBe('#0000ff');
    expect(brand!.type).toBe('color');
    expect(brand!.file).toBe(file);
    expect(brand!.line).toBe(7); // The line it really occupies in the .vue file.
  });

  it('parses a <style lang="scss"> block as SCSS', async () => {
    const file = await writeComponent(
      'Card.vue',
      ['<style lang="scss">', '$spacing-md: 16px;', '</style>', ''].join('\n')
    );

    const tokens = await parser.parse(file);
    const spacing = tokens.find((t) => t.name === '$spacing-md');

    expect(spacing).toBeDefined();
    expect(spacing!.value).toBe('16px');
    expect(spacing!.line).toBe(2);
  });

  it('extracts tokens from a TypeScript <script> block', async () => {
    const file = await writeComponent(
      'Theme.vue',
      [
        '<script lang="ts">',
        'export const theme = {',
        '  colors: {',
        "    primary: '#ff0000',",
        '  },',
        '};',
        '</script>',
        '',
      ].join('\n')
    );

    const tokens = await parser.parse(file);
    const primary = tokens.find((t) => t.name.endsWith('primary'));

    expect(primary).toBeDefined();
    expect(primary!.value).toBe('#ff0000');
    expect(primary!.file).toBe(file);
    expect(primary!.line).toBe(4);
  });

  it('reads every block when a component has more than one', async () => {
    const file = await writeComponent(
      'Multi.vue',
      [
        '<style>',
        ':root { --a: #111111; }',
        '</style>',
        '',
        '<style scoped>',
        ':root { --b: #222222; }',
        '</style>',
        '',
      ].join('\n')
    );

    const names = (await parser.parse(file)).map((t) => t.name);

    expect(names).toEqual(expect.arrayContaining(['--a', '--b']));
  });

  it('returns nothing for a component with no style or script block', async () => {
    const file = await writeComponent('Empty.vue', '<template><p>hi</p></template>\n');

    expect(await parser.parse(file)).toEqual([]);
  });

  it('ignores an unclosed block rather than throwing', async () => {
    const file = await writeComponent('Broken.vue', '<style>\n:root { --a: #111111; }\n');

    expect(await parser.parse(file)).toEqual([]);
  });
});
