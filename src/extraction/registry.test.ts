import {
  PARSEABLE_EXTENSIONS,
  SCAN_INCLUDE_GLOBS,
  UNPARSEABLE_EXTENSIONS,
  classifyFile,
  classifyFiles,
  unsupportedReason,
} from './registry';

describe('extraction registry', () => {
  it('routes each extension to the family that can parse it', () => {
    expect(classifyFile('/p/theme.css')).toBe('css');
    expect(classifyFile('/p/theme.scss')).toBe('css');
    expect(classifyFile('/p/theme.less')).toBe('css');
    expect(classifyFile('/p/theme.ts')).toBe('js');
    expect(classifyFile('/p/Theme.tsx')).toBe('js');
    expect(classifyFile('/p/Button.vue')).toBe('vue');
  });

  it('is case-insensitive about the extension', () => {
    expect(classifyFile('/p/THEME.CSS')).toBe('css');
  });

  it('returns null with a reason for a file no parser can read', () => {
    expect(classifyFile('/p/theme.sass')).toBeNull();
    expect(unsupportedReason('/p/theme.sass')).toContain('indented Sass');
    expect(unsupportedReason('/p/notes.md')).toContain('no parser is registered');
    expect(unsupportedReason('/p/Makefile')).toContain('without an extension');
  });

  it('reports nothing unsupported for a file that parses', () => {
    expect(unsupportedReason('/p/theme.scss')).toBeNull();
  });

  it('scans exactly the extensions it can parse or explain', () => {
    // The scanner must not find a file the modes have no answer for: every glob
    // it looks for is backed by either a parser or a stated reason.
    const scanned = SCAN_INCLUDE_GLOBS.map((g) => g.replace('**/*', ''));
    const known = [
      ...Object.keys(PARSEABLE_EXTENSIONS),
      ...Object.keys(UNPARSEABLE_EXTENSIONS),
    ];

    expect(scanned.sort()).toEqual(known.sort());
    expect(SCAN_INCLUDE_GLOBS).toContain('**/*.vue');
  });

  it('splits a mixed file list without dropping anything', () => {
    const files = [
      '/p/a.css',
      '/p/b.scss',
      '/p/c.ts',
      '/p/d.jsx',
      '/p/E.vue',
      '/p/f.sass',
      '/p/g.md',
    ];

    const { css, js, vue, unsupported } = classifyFiles(files);

    expect(css).toEqual(['/p/a.css', '/p/b.scss']);
    expect(js).toEqual(['/p/c.ts', '/p/d.jsx']);
    expect(vue).toEqual(['/p/E.vue']);
    expect(unsupported.map((u) => u.file)).toEqual(['/p/f.sass', '/p/g.md']);
    expect(css.length + js.length + vue.length + unsupported.length).toBe(files.length);
  });

  it('every unsupported entry carries a reason to report', () => {
    const { unsupported } = classifyFiles(['/p/f.sass', '/p/g.md']);

    for (const entry of unsupported) {
      expect(entry.reason).toBeTruthy();
    }
  });
});
