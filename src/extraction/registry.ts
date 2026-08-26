import * as path from 'path';

/**
 * Which parser family owns a file.
 *
 * This is the single source of truth for file support: the scanner builds its
 * include globs from it and the extraction modes dispatch on it, so discovery
 * and extraction cannot disagree about what Retrograde can parse.
 */
export type SourceFamily = 'css' | 'js' | 'vue';

/** Extensions we can hand to a parser, and which family parses them. */
export const PARSEABLE_EXTENSIONS: Record<string, SourceFamily> = {
  '.css': 'css',
  '.scss': 'css',
  // Less declarations parse as CSS; @-prefixed variables come through as
  // ordinary declarations, so the token values are right even though the
  // Less-specific syntax is not understood.
  '.less': 'css',
  '.js': 'js',
  '.jsx': 'js',
  '.ts': 'js',
  '.tsx': 'js',
  '.vue': 'vue',
};

/**
 * Extensions the scanner finds but no parser can read, with the reason.
 *
 * These are reported, never silently dropped. The AI modes still analyze them
 * as text - the limitation is the AST parsers, not the extraction.
 */
export const UNPARSEABLE_EXTENSIONS: Record<string, string> = {
  '.sass': 'indented Sass syntax has no PostCSS parser here; convert to .scss or use --mode balanced',
};

/** Every extension the scanner should look for. */
export const SCANNED_EXTENSIONS = [
  ...Object.keys(PARSEABLE_EXTENSIONS),
  ...Object.keys(UNPARSEABLE_EXTENSIONS),
];

/** Glob patterns for the scanner, derived from the extensions above. */
export const SCAN_INCLUDE_GLOBS = SCANNED_EXTENSIONS.map((ext) => `**/*${ext}`);

/**
 * Which family parses this file, or null when nothing can.
 */
export function classifyFile(filePath: string): SourceFamily | null {
  return PARSEABLE_EXTENSIONS[path.extname(filePath).toLowerCase()] ?? null;
}

/** Why a file cannot be parsed, or null when it can be. */
export function unsupportedReason(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  if (PARSEABLE_EXTENSIONS[ext]) return null;
  return UNPARSEABLE_EXTENSIONS[ext] ?? `no parser is registered for ${ext || 'files without an extension'}`;
}

export interface ClassifiedFiles {
  css: string[];
  js: string[];
  vue: string[];
  /** Files no parser can read, each with the reason to report. */
  unsupported: Array<{ file: string; reason: string }>;
}

/**
 * Split scanned files by parser family, keeping the leftovers visible.
 */
export function classifyFiles(files: string[]): ClassifiedFiles {
  const result: ClassifiedFiles = { css: [], js: [], vue: [], unsupported: [] };

  for (const file of files) {
    const family = classifyFile(file);
    if (family) {
      result[family].push(file);
    } else {
      result.unsupported.push({ file, reason: unsupportedReason(file)! });
    }
  }

  return result;
}
