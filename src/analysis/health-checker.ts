import * as fs from 'fs/promises';
import * as path from 'path';
import type { ExtractedToken, TokenValue } from '../types/tokens';

/** Files we search for token usage. */
const SEARCHABLE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.css', '.scss'];

/** Directories never worth walking. */
const SKIPPED_DIRS = new Set(['node_modules', '.next', 'dist', '.git']);

/**
 * Location where a token was found
 */
export interface TokenLocation {
  file: string;
  line: number;
  context: string; // Line of code
}

/**
 * Token that's used but not defined
 */
export interface UndefinedToken {
  token: string;
  usageCount: number;
  locations: TokenLocation[];
  suggestedAction?: string;
}

/**
 * Token that's defined but never used
 */
export interface OrphanedToken {
  token: string;
  definedIn: TokenLocation;
  recommendation: 'remove' | 'document' | 'review';
}

/**
 * Naming inconsistency between tokens
 */
export interface NamingInconsistency {
  tokens: string[];
  issue: 'case-mismatch' | 'prefix-mismatch' | 'format-mismatch';
  suggestion: string;
}

/**
 * Complete health report
 */
export interface HealthReport {
  undefinedTokens: UndefinedToken[];
  orphanedTokens: OrphanedToken[];
  namingInconsistencies: NamingInconsistency[];
  summary: {
    totalTokensExtracted: number;
    definitions: number;
    references: number;
    undefinedCount: number;
    orphanedCount: number;
    healthScore: number; // 0-100
  };
}

/**
 * Analyze design system health from extracted tokens
 */
export async function analyzeDesignSystemHealth(
  extractedTokens: ExtractedToken[],
  projectPath: string
): Promise<HealthReport> {
  console.log('🔍 Analyzing design system health...');

  // Categorize tokens as definitions or references
  const { definitions, references } = categorizeTokens(extractedTokens);

  console.log(`  Found ${definitions.length} definitions and ${references.length} references`);

  // Find undefined token references
  const undefinedTokens = await findUndefinedTokens(
    definitions,
    references,
    projectPath
  );

  // Find orphaned token definitions
  const orphanedTokens = findOrphanedTokens(definitions, references);

  // Find naming inconsistencies
  const namingInconsistencies = findNamingInconsistencies(extractedTokens);

  // Calculate health score
  const healthScore = calculateHealthScore(
    definitions.length,
    undefinedTokens.length,
    orphanedTokens.length
  );

  return {
    undefinedTokens,
    orphanedTokens,
    namingInconsistencies,
    summary: {
      totalTokensExtracted: extractedTokens.length,
      definitions: definitions.length,
      references: references.length,
      undefinedCount: undefinedTokens.length,
      orphanedCount: orphanedTokens.length,
      healthScore,
    },
  };
}

/**
 * Categorize tokens as definitions or references based on context
 */
function categorizeTokens(tokens: ExtractedToken[]): {
  definitions: ExtractedToken[];
  references: ExtractedToken[];
} {
  const definitions: ExtractedToken[] = [];
  const references: ExtractedToken[] = [];

  for (const token of tokens) {
    // Heuristics to determine if it's a definition or reference:
    // 1. If context explicitly says "definition" or "declaration"
    // 2. If it has a concrete value (not a reference like "$other-token")
    // 3. If it's in a known definition file (globals.css, theme files, etc.)

    const isDefinition =
      token.context?.toLowerCase().includes('definition') ||
      token.context?.toLowerCase().includes('declaration') ||
      token.context?.toLowerCase().includes('variable') ||
      !isReferenceValue(token.value);

    if (isDefinition) {
      definitions.push(token);
    } else {
      references.push(token);
    }
  }

  return { definitions, references };
}

/**
 * Does this value point at another token rather than carry one?
 *
 * Only a string that names another token is a reference. Numbers are concrete
 * values: `16` and `0` are definitions, and treating them as references
 * reported every numeric and zero-valued token as an undefined reference.
 */
function isReferenceValue(value: TokenValue | undefined): boolean {
  if (typeof value === 'number') return false;
  if (typeof value !== 'string') return true; // Unknown value - not a definition.

  const trimmed = value.trim();
  return (
    trimmed === '' ||
    trimmed.startsWith('$') || // SCSS
    trimmed.startsWith('@') || // Less
    trimmed.startsWith('{') || // Design-token alias, e.g. {color.brand}
    trimmed.startsWith('var(') // CSS custom property
  );
}

/**
 * Find tokens that are referenced but not defined
 */
async function findUndefinedTokens(
  definitions: ExtractedToken[],
  references: ExtractedToken[],
  projectPath: string
): Promise<UndefinedToken[]> {
  const undefinedMap = new Map<string, UndefinedToken>();

  for (const ref of references) {
    // Check if this reference has a matching definition
    const isDefined = definitions.some((def) =>
      tokensMatch(def.name, ref.name)
    );

    if (!isDefined) {
      const normalizedName = normalizeTokenName(ref.name);

      if (!undefinedMap.has(normalizedName)) {
        undefinedMap.set(normalizedName, {
          token: ref.name,
          usageCount: 0,
          locations: [],
          suggestedAction: generateSuggestion(ref.name, ref.type),
        });
      }

      const entry = undefinedMap.get(normalizedName)!;
      entry.usageCount++;
      entry.locations.push({
        file: ref.file,
        line: ref.line || 0,
        context: '', // Refined by findTokenLocations below.
      });
    }
  }

  // Use grep to find all actual locations and context
  for (const [, undefinedToken] of undefinedMap) {
    await findTokenLocations(undefinedToken, projectPath);
  }

  return Array.from(undefinedMap.values()).sort(
    (a, b) => b.usageCount - a.usageCount
  );
}

/**
 * Find tokens that are defined but never used
 */
function findOrphanedTokens(
  definitions: ExtractedToken[],
  references: ExtractedToken[]
): OrphanedToken[] {
  const orphaned: OrphanedToken[] = [];

  for (const def of definitions) {
    // Check if this definition is referenced anywhere
    const isUsed = references.some((ref) =>
      tokensMatch(def.name, ref.name)
    );

    if (!isUsed) {
      orphaned.push({
        token: def.name,
        definedIn: {
          file: def.file,
          line: def.line || 0,
          context: def.context || '',
        },
        recommendation: getOrphanedRecommendation(def.name),
      });
    }
  }

  return orphaned;
}

/**
 * Find naming inconsistencies
 */
function findNamingInconsistencies(
  tokens: ExtractedToken[]
): NamingInconsistency[] {
  const inconsistencies: NamingInconsistency[] = [];
  const tokensByNormalizedName = new Map<string, ExtractedToken[]>();

  // Group tokens by normalized name
  for (const token of tokens) {
    const normalized = normalizeTokenName(token.name);
    if (!tokensByNormalizedName.has(normalized)) {
      tokensByNormalizedName.set(normalized, []);
    }
    tokensByNormalizedName.get(normalized)!.push(token);
  }

  // Find groups with multiple naming variations
  for (const group of tokensByNormalizedName.values()) {
    if (group.length > 1) {
      const uniqueNames = [...new Set(group.map((t) => t.name))];
      if (uniqueNames.length > 1) {
        inconsistencies.push({
          tokens: uniqueNames,
          issue: detectInconsistencyType(uniqueNames),
          suggestion: generateNamingSuggestion(uniqueNames),
        });
      }
    }
  }

  return inconsistencies;
}

/**
 * Find every source file under projectPath worth searching.
 *
 * Node walk rather than a shell `grep`: token names are untrusted text and must
 * never become executable shell input, and this works the same on Windows.
 */
async function collectSourceFiles(dir: string): Promise<string[]> {
  const files: string[] = [];

  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return files; // Unreadable directory - nothing to search here.
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name)) continue;
      files.push(...(await collectSourceFiles(full)));
    } else if (SEARCHABLE_EXTENSIONS.includes(path.extname(entry.name))) {
      files.push(full);
    }
  }

  return files;
}

/**
 * Find actual locations of a token in the codebase.
 */
async function findTokenLocations(
  undefinedToken: UndefinedToken,
  projectPath: string
): Promise<void> {
  const needle = undefinedToken.token;
  const matches: TokenLocation[] = [];

  for (const file of await collectSourceFiles(projectPath)) {
    let content: string;
    try {
      content = await fs.readFile(file, 'utf-8');
    } catch {
      continue; // Unreadable file - skip it, keep searching the rest.
    }

    if (!content.includes(needle)) continue;

    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(needle)) {
        matches.push({
          file: path.relative(projectPath, file),
          line: i + 1,
          context: lines[i].trim(),
        });
      }
    }
  }

  // Only overwrite the reference-derived locations when we actually found some.
  if (matches.length > 0) {
    undefinedToken.locations = matches.slice(0, 10);
    undefinedToken.usageCount = matches.length;
  }
}

/**
 * Check if two token names match (accounting for different formats)
 */
function tokensMatch(name1: string, name2: string): boolean {
  return normalizeTokenName(name1) === normalizeTokenName(name2);
}

/**
 * Normalize token name for comparison
 */
function normalizeTokenName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(\$|--|\{|\})/, '') // Remove prefixes/wrappers
    .replace(/\}/g, '')
    .replace(/-/g, '')
    .replace(/_/g, '')
    .replace(/\./g, '');
}

/**
 * Generate suggestion for undefined token
 */
function generateSuggestion(tokenName: string, tokenType: string): string {
  if (tokenName.startsWith('$')) {
    return `Add SCSS variable: $${tokenName.slice(1)}: <value>;`;
  } else if (tokenName.startsWith('--')) {
    return `Add CSS custom property to globals.css:\n  ${tokenName}: <value>;`;
  } else {
    return `Define this ${tokenType} token in your design system`;
  }
}

/**
 * Get recommendation for orphaned token
 */
function getOrphanedRecommendation(
  tokenName: string
): 'remove' | 'document' | 'review' {
  // If it's a chart or special color, might be intentional
  if (tokenName.includes('chart') || tokenName.includes('radix')) {
    return 'document';
  }
  return 'remove';
}

/**
 * Detect type of naming inconsistency
 */
function detectInconsistencyType(
  names: string[]
): 'case-mismatch' | 'prefix-mismatch' | 'format-mismatch' {
  const prefixes = names.map((n) => n.match(/^(\$|--)/)?.[1] || '');
  if (new Set(prefixes).size > 1) {
    return 'prefix-mismatch';
  }

  const cases = names.map((n) =>
    n === n.toLowerCase() ? 'lower' : n === n.toUpperCase() ? 'upper' : 'mixed'
  );
  if (new Set(cases).size > 1) {
    return 'case-mismatch';
  }

  return 'format-mismatch';
}

/**
 * Generate naming suggestion
 */
function generateNamingSuggestion(names: string[]): string {
  // Pick the most common format
  const withDashes = names.filter((n) => n.includes('-')).length;
  const withUnderscores = names.filter((n) => n.includes('_')).length;
  const withDots = names.filter((n) => n.includes('.')).length;

  if (withDashes > withUnderscores && withDashes > withDots) {
    return `Standardize on kebab-case: ${names[0]
      .replace(/_/g, '-')
      .toLowerCase()}`;
  } else if (withDots > withDashes && withDots > withUnderscores) {
    return `Standardize on dot notation: ${names[0]
      .replace(/-/g, '.')
      .replace(/_/g, '.')
      .toLowerCase()}`;
  } else {
    return `Standardize naming format across all tokens`;
  }
}

/**
 * Calculate health score (0-100)
 */
function calculateHealthScore(
  definitionsCount: number,
  undefinedCount: number,
  orphanedCount: number
): number {
  if (definitionsCount === 0) return 0;

  const undefinedPenalty = (undefinedCount / (definitionsCount + undefinedCount)) * 50;
  const orphanedPenalty = (orphanedCount / definitionsCount) * 30;

  return Math.max(0, Math.round(100 - undefinedPenalty - orphanedPenalty));
}
