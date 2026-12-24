// Programmatic API for git-split-diffs
import chalk from 'chalk';
import terminalSize from 'terminal-size';
import { Readable, Writable } from 'stream';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { getContextForConfig } from './context';
import { getConfig } from './getConfig';
import {
  iterTransformedLines,
  transformContentsStreaming,
} from './transformContentsStreaming';

// Get the directory of the current module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const THEMES_DIR = path.resolve(__dirname, '../themes');

export interface FormatDiffOptions {
  /**
   * Terminal width for formatting. Defaults to current terminal size.
   */
  width?: number;

  /**
   * Minimum line width. Defaults to 80.
   */
  minLineWidth?: number;

  /**
   * Whether to wrap long lines. Defaults to true.
   */
  wrapLines?: boolean;

  /**
   * Whether to highlight line changes. Defaults to true.
   */
  highlightLineChanges?: boolean;

  /**
   * Theme name to use. Defaults to 'dark'.
   */
  themeName?: string;

  /**
   * Syntax highlighting theme. Optional.
   */
  syntaxHighlightingTheme?: string;

  /**
   * Git repository root directory. Used to resolve file paths for editor links.
   */
  gitRootDir?: string;

  /**
   * Whether to add hyperlinks to file names. Defaults to true.
   */
  hyperlinkFileNames?: boolean;

  /**
   * Whether to add hyperlinks to line numbers. Defaults to true.
   */
  hyperlinkLineNumbers?: boolean;

  /**
   * Whether to hide the file header (separator lines and filename). Defaults to false.
   */
  hideFileHeader?: boolean;

  /**
   * Whether to omit hunk headers (the @@ lines). Defaults to false.
   */
  omitHunkHeaders?: boolean;

  /**
   * Whether to trim trailing empty lines from hunks. Defaults to true.
   */
  trimLastEmptyLine?: boolean;

  /**
   * Whether to disable the default background color. Useful for CI environments
   * where ANSI backgrounds render incorrectly. Keeps red/green diff backgrounds.
   */
  disableDefaultBackground?: boolean;

  /**
   * Whether to hide the top separator line above the filename. Defaults to false.
   */
  hideHeaderTopLine?: boolean;

  /**
   * Whether to hide the bottom separator line below the filename. Defaults to false.
   */
  hideHeaderBottomLine?: boolean;
}

// With no TTY on stdout/stderr and no COLUMNS/LINES (CI, piped output), terminal-size
// spawns tput (and resize on Linux) on every call: ~6ms of blocking processes per
// formatDiff. That answer is kept for the process, like git-er-done's term-size;
// TTY sizes are still read on every call, so they follow resizes.
let spawnedTermSize: { columns: number; rows: number } | undefined;

function getTerminalSize(): { columns: number; rows: number } {
  const { env, stdout, stderr } = process;
  if (
    (stdout?.columns && stdout?.rows) ||
    (stderr?.columns && stderr?.rows) ||
    (env['COLUMNS'] && env['LINES'])
  ) {
    return terminalSize();
  }
  if (!spawnedTermSize) spawnedTermSize = terminalSize();
  return spawnedTermSize;
}

// String.prototype.isWellFormed needs Node 20; before that any surrogate
// sends the line through the (then harmless) UTF-8 round trip.
const hasUnpairedSurrogate: (text: string) => boolean =
  typeof (String.prototype as { isWellFormed?: unknown }).isWellFormed === 'function'
    ? (text) => !(text as unknown as { isWellFormed(): boolean }).isWellFormed()
    : (text) => /[\uD800-\uDFFF]/.test(text);

/**
 * Format a git diff string with split diffs styling
 *
 * @param diffContent - The raw git diff output
 * @param options - Formatting options
 * @returns Promise resolving to formatted diff string
 */
export async function formatDiff(
  diffContent: string,
  options: FormatDiffOptions = {}
): Promise<string> {
  // Get terminal dimensions for max width constraint
  const termWidth = getTerminalSize().columns

  const {
    width: requestedWidth = termWidth,
    minLineWidth = 80,
    wrapLines = true,
    highlightLineChanges = true,
    themeName = 'dark',
    syntaxHighlightingTheme,
    gitRootDir,
    hyperlinkFileNames = true,
    hyperlinkLineNumbers = true,
    hideFileHeader = false,
    omitHunkHeaders = false,
    trimLastEmptyLine = true,
    disableDefaultBackground = false,
    hideHeaderTopLine = false,
    hideHeaderBottomLine = false,
  } = options

  // Clamp width to terminal size to prevent overflow
  const width = Math.min(requestedWidth, termWidth)

  // Create config with options
  const config = getConfig({
    THEME_NAME: themeName,
    THEME_DIRECTORY: THEMES_DIR,
    MIN_LINE_WIDTH: minLineWidth,
    WRAP_LINES: wrapLines,
    HIGHLIGHT_LINE_CHANGES: highlightLineChanges,
    SYNTAX_HIGHLIGHTING_THEME: syntaxHighlightingTheme,
    HYPERLINK_FILE_NAMES: hyperlinkFileNames,
    HYPERLINK_LINE_NUMBERS: hyperlinkLineNumbers,
    HIDE_FILE_HEADER: hideFileHeader,
    OMIT_HUNK_HEADERS: omitHunkHeaders,
    TRIM_LAST_EMPTY_LINE: trimLastEmptyLine,
    HIDE_HEADER_TOP_LINE: hideHeaderTopLine,
    HIDE_HEADER_BOTTOM_LINE: hideHeaderBottomLine,
  })

  // Strip default background color for CI environments where it renders incorrectly
  if (disableDefaultBackground) {
    const stripBg = (c: typeof config.DEFAULT_COLOR) => ({ ...c, backgroundColor: undefined })
    config.DEFAULT_COLOR = stripBg(config.DEFAULT_COLOR)
    config.DELETED_LINE_NO_COLOR = stripBg(config.DELETED_LINE_NO_COLOR)
    config.INSERTED_LINE_NO_COLOR = stripBg(config.INSERTED_LINE_NO_COLOR)
  }

  // Create context
  const context = await getContextForConfig(config, chalk, width, gitRootDir);

  // Create readable stream from diff content
  const inputStream = Readable.from([diffContent]);

  // Capture output to string
  let output = '';

  if (typeof diffContent === 'string') {
    // Collect the lines directly. Piping them through a Writable encoded each
    // line to UTF-8 and decoded it again, which only changes a line with an
    // unpaired surrogate (it becomes U+FFFD); those still take that round trip.
    for await (const line of iterTransformedLines(context, inputStream)) {
      output += hasUnpairedSurrogate(line)
        ? Buffer.from(line, 'utf8').toString()
        : line;
    }
    return output;
  }

  const outputStream = new Writable({
    write(chunk, encoding, callback) {
      output += chunk.toString();
      callback();
    },
  });

  // Transform the diff
  await transformContentsStreaming(context, inputStream, outputStream);

  return output;
}

/**
 * Format a git diff with default options
 *
 * @param diffContent - The raw git diff output
 * @returns Promise resolving to formatted diff string
 */
export async function formatDiffSimple(diffContent: string): Promise<string> {
  return formatDiff(diffContent);
}
