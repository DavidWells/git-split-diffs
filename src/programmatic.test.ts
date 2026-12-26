import chalk from 'chalk';
import * as path from 'path';
import { Readable, Writable } from 'stream';
import { fileURLToPath } from 'url';
import { getContextForConfig } from './context';
import { getConfig } from './getConfig';
import { formatDiff } from './programmatic';
import { transformContentsStreaming } from './transformContentsStreaming';

const DIFF = `diff --git a/example.js b/example.js
index 1111111..2222222 100644
--- a/example.js
+++ b/example.js
@@ -1,3 +1,3 @@
 export function example() {
-  return 'old'
+  return 'new'
 }
`;

test('formatDiff reuses shiki highlighter instances', async () => {
    const originalWarn = console.warn;
    const warnings: unknown[][] = [];
    console.warn = (...args: unknown[]) => {
        warnings.push(args);
    };

    try {
        for (let i = 0; i < 12; i++) {
            await formatDiff(DIFF, {
                width: 100,
                wrapLines: false,
                syntaxHighlightingTheme: 'dark-plus',
            });
        }
    } finally {
        console.warn = originalWarn;
    }

    expect(
        warnings.some(([message]) =>
            String(message).includes('Shiki is supposed to be used as a singleton')
        )
    ).toBe(false);
});

/**
 * formatDiff as it was when it piped every line through a Readable and a
 * Writable (for the options these tests use).
 */
async function formatDiffThroughStreams(
    diffContent: string,
    width: number,
    wrapLines: boolean
): Promise<string> {
    const config = getConfig({
        THEME_NAME: 'dark',
        THEME_DIRECTORY: path.resolve(
            path.dirname(fileURLToPath(import.meta.url)),
            '../themes'
        ),
        MIN_LINE_WIDTH: 80,
        WRAP_LINES: wrapLines,
        HIGHLIGHT_LINE_CHANGES: true,
        SYNTAX_HIGHLIGHTING_THEME: '',
        HYPERLINK_FILE_NAMES: true,
        HYPERLINK_LINE_NUMBERS: true,
        HIDE_FILE_HEADER: false,
        OMIT_HUNK_HEADERS: false,
        TRIM_LAST_EMPTY_LINE: true,
        HIDE_HEADER_TOP_LINE: false,
        HIDE_HEADER_BOTTOM_LINE: false,
    });
    const context = await getContextForConfig(config, chalk, width);
    let output = '';
    const outputStream = new Writable({
        write(chunk, encoding, callback) {
            output += chunk.toString();
            callback();
        },
    });
    await transformContentsStreaming(
        context,
        Readable.from([diffContent]),
        outputStream
    );
    return output;
}

test('formatDiff returns what the stream pipeline wrote', async () => {
    const hunk = (lines: string[]) =>
        `diff --git a/a.txt b/a.txt\nindex 1111111..2222222 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1,${lines.length} +1,${lines.length} @@\n${lines.join('\n')}\n`;
    const inputs = [
        '',
        'not a diff',
        'not a diff\n\n',
        DIFF,
        DIFF + DIFF.replace(/example/g, 'other'),
        DIFF.replace(/\n/g, '\r\n'),
        hunk([' context', '-old 日本語 😀', '+new 日本語 👨‍👩‍👧', ' \ttabbed']),
        // unpaired surrogates: the pipeline wrote them as U+FFFD
        hunk([' high \ud83d alone', '-low \ude00 alone', '+both \ud83d\ude00 and \ude00\ud83d swapped', ' end\ud83d']),
        `commit 1234567\nAuthor: A <a@b.c>\n\n    title \ud83d\n\n${DIFF}`,
    ];
    for (const input of inputs) {
        for (const [width, wrapLines] of [
            // formatDiff clamps the width to the terminal's, so stay narrow
            [60, false],
            [60, true],
            [44, true],
        ] as const) {
            const expected = await formatDiffThroughStreams(input, width, wrapLines);
            const actual = await formatDiff(input, {
                width,
                wrapLines,
                syntaxHighlightingTheme: '',
            });
            expect(actual).toEqual(expected);
        }
    }
    const withSurrogate = await formatDiff(inputs[7], { width: 60, syntaxHighlightingTheme: '' });
    expect(withSurrogate).toContain('high \ufffd alone');
    expect(withSurrogate).toContain('both \ud83d\ude00 and \ufffd\ufffd swapped');
    expect(/[\ud800-\udfff]/.test(withSurrogate.replace(/\ud83d\ude00/g, ''))).toBe(false);
});

test('formatDiff runs concurrent calls independently', async () => {
    const inputs = Array.from({ length: 8 }, (_, i) =>
        DIFF.replace(/example/g, `file${i}`).replace("'new'", `'new ${i}'`)
    );
    const options = { width: 100, wrapLines: false, syntaxHighlightingTheme: '' };
    const sequential = [];
    for (const input of inputs) {
        sequential.push(await formatDiff(input, options));
    }
    const concurrent = await Promise.all(
        inputs.map((input) => formatDiff(input, options))
    );
    expect(concurrent).toEqual(sequential);
});

test('formatDiff rejects with the error a formatter throws', async () => {
    // a hunk header without line ranges fails an assertion while formatting
    await expect(
        formatDiff('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ broken\n x\n', {
            width: 80,
            syntaxHighlightingTheme: '',
        })
    ).rejects.toThrow();
});
