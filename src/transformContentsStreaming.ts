import stream, { Readable, Writable } from 'stream';
import { Context } from './context';
import { iterlinesFromReadable } from './iterLinesFromReadable';
import { iterReplaceTabsWithSpaces } from './iterReplaceTabsWithSpaces';
import { iterSideBySideDiffs } from './iterSideBySideDiffs';
import { iterWithNewlines } from './iterWithNewlines';

/**
 * The formatted output for a diff read from `input`, one line (with its
 * newline) at a time.
 */
export function iterTransformedLines(
    context: Context,
    input: Readable
): AsyncIterable<string> {
    return iterWithNewlines(
        context,
        iterSideBySideDiffs(
            context,
            iterReplaceTabsWithSpaces(context, iterlinesFromReadable(input))
        )
    );
}

export function transformContentsStreaming(
    context: Context,
    input: Readable,
    output: Writable
): Promise<void> {
    return new Promise((resolve, reject) => {
        const transformedInput = Readable.from(
            iterTransformedLines(context, input)
        );

        stream.pipeline(transformedInput, output, (err) => {
            if (err) {
                switch (err.code) {
                    case 'EPIPE':
                        // This can happen if the process exits while we are still
                        // processing the input and writing to stdout.
                        break;
                    default:
                        reject(err);
                        return;
                }
            }
            resolve();
        });
    });
}
