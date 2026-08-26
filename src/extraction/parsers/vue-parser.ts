import * as fs from 'fs/promises';
import { PostCSSParser } from './postcss-parser';
import { BabelParser } from './babel-parser';
import type { ExtractedToken } from '../../types/tokens';

/** One `<style>` or `<script>` block of a single-file component. */
interface SFCBlock {
  /** Block body, with the tag's `lang` attribute if it had one. */
  content: string;
  lang: string | null;
  /** 1-based line in the .vue file where the body starts. */
  startLine: number;
}

/**
 * Parser for Vue single-file components.
 *
 * A .vue file is a container, not a language: the tokens live in its `<style>`
 * and `<script>` blocks. This splits the blocks out and hands them to the
 * parsers that already understand them, so Vue support is a dispatch concern
 * rather than a second implementation.
 */
export class VueParser {
  constructor(
    private cssParser: PostCSSParser = new PostCSSParser(),
    private jsParser: BabelParser = new BabelParser()
  ) {}

  async parse(filePath: string): Promise<ExtractedToken[]> {
    const content = await fs.readFile(filePath, 'utf-8');
    return this.parseContent(content, filePath);
  }

  parseContent(content: string, filePath: string): ExtractedToken[] {
    const tokens: ExtractedToken[] = [];

    for (const block of extractBlocks(content, 'style')) {
      // Padding the body with the newlines that preceded it keeps the parser's
      // line numbers pointing at the real line in the .vue file - cheaper and
      // harder to get wrong than offsetting every token afterwards.
      tokens.push(
        ...this.cssParser.parseContent(pad(block), filePath, {
          scss: block.lang === 'scss' || block.lang === 'sass',
        })
      );
    }

    for (const block of extractBlocks(content, 'script')) {
      tokens.push(...this.jsParser.parseContent(pad(block), filePath));
    }

    return tokens;
  }
}

function pad(block: SFCBlock): string {
  return '\n'.repeat(block.startLine - 1) + block.content;
}

/**
 * Pull out every top-level block of one kind.
 *
 * Deliberately regex-based rather than a full SFC compiler: the blocks are
 * delimited at column zero by convention and Retrograde only needs their text.
 * A component that nests a matching tag inside a template will confuse it -
 * that is the known ceiling; swap in @vue/compiler-sfc if it starts to matter.
 */
function extractBlocks(source: string, tag: 'style' | 'script'): SFCBlock[] {
  const blocks: SFCBlock[] = [];
  const open = new RegExp(`<${tag}\\b([^>]*)>`, 'gi');

  let match: RegExpExecArray | null;
  while ((match = open.exec(source)) !== null) {
    const bodyStart = match.index + match[0].length;
    const close = source.toLowerCase().indexOf(`</${tag}>`, bodyStart);
    if (close === -1) continue; // Unclosed block - nothing reliable to parse.

    blocks.push({
      content: source.slice(bodyStart, close),
      lang: /lang\s*=\s*["']([^"']+)["']/i.exec(match[1])?.[1]?.toLowerCase() ?? null,
      // The body starts on the line after the opening tag's own line only when
      // the tag is followed by a newline; counting newlines before it is exact.
      startLine: countLines(source, bodyStart),
    });

    open.lastIndex = close;
  }

  return blocks;
}

function countLines(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (source[i] === '\n') line++;
  }
  return line;
}
