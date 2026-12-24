import wcwidth from 'wcwidth';

/**
 * A string whose substrings can be marked by arbitrary objects.
 *
 * The string can be iterated over to get substrings with the list of objects
 * applied to them, in the order they were applied.
 */
type Span<T> = {
    id: number;
    attribute: T;
    isStart: boolean;
};

/**
 * Whether a link marker can open anywhere in the string. `getCharWidths`
 * only leaves its "outside a marker" state after reading one of these.
 */
function hasLinkMarkerStart(string: string): boolean {
    return (
        string.includes('__EDITOR_LINK__') || string.includes('__FILE_LINK__')
    );
}

/**
 * Screen width of the UTF-16 code unit at `index`. Printable ASCII is one
 * column wide in wcwidth's tables (not a control character, below the first
 * combining character U+0300 and the first wide character U+1100).
 */
function charWidth(string: string, index: number): number {
    const code = string.charCodeAt(index);
    return code >= 0x20 && code < 0x7f ? 1 : wcwidth(string[index]);
}

export class SpannedString<T> {
    private _string: string = '';
    private _spanMarkers: (Span<T>[] | undefined)[] = [undefined];
    private _nextId: number = 0;

    constructor(
        string: string,
        spans: (Span<T>[] | undefined)[],
        nextId: number
    ) {
        this._string = string;
        this._spanMarkers = spans;
        this._nextId = nextId;
    }

    static create<T>() {
        return new SpannedString<T>('', [undefined], 0);
    }

    addSpan(startIndex: number, endIndex: number, attribute: T) {
        this._spanMarkers[startIndex] = this._spanMarkers[startIndex] ?? [];
        this._spanMarkers[startIndex]!.push({
            id: this._nextId,
            attribute,
            isStart: true,
        });

        this._spanMarkers[endIndex] = this._spanMarkers[endIndex] ?? [];
        this._spanMarkers[endIndex]!.push({
            id: this._nextId,
            attribute,
            isStart: false,
        });

        this._nextId++;

        return this;
    }

    appendString(string: string, ...attributes: T[]): SpannedString<T> {
        const startIndex = this._string.length;
        const endIndex = startIndex + string.length;

        this._string += string;
        // One empty marker slot per new character. The array belongs to this
        // string alone, so it can grow in place.
        this._spanMarkers.length += string.length;

        for (const attribute of attributes) {
            this.addSpan(startIndex, endIndex, attribute);
        }

        return this;
    }

    appendSpannedString(other: SpannedString<T>): SpannedString<T> {
        this._string = this._string.concat(other._string);

        // The trailing span marker of this string and leading span marker of
        // the other string will overlap, so we need to merge it
        // Grows in place, like appendString. Appending a string to itself
        // reads from a copy of the markers, as if they had not grown yet.
        const otherSpanMarkers =
            other === this ? other._spanMarkers.slice() : other._spanMarkers;
        const otherLength = otherSpanMarkers.length;
        const spanMarkers = this._spanMarkers;
        const overlappingSpanIndex = spanMarkers.length - 1;
        spanMarkers.length += otherLength - 1;
        for (let otherIndex = 0; otherIndex < otherLength; otherIndex++) {
            const otherSpans = otherSpanMarkers[otherIndex];
            if (otherSpans) {
                const index = otherIndex + overlappingSpanIndex;
                spanMarkers[index] = spanMarkers[index] ?? [];
                spanMarkers[index]?.push(
                    ...otherSpans.map((span) => ({
                        ...span,
                        // Remap ids to avoid collisions
                        id: span.id + this._nextId,
                    }))
                );
            }
        }
        this._nextId = this._nextId + other._nextId;

        return this;
    }

    slice(
        startIndex: number,
        endIndex: number = this._string.length
    ): SpannedString<T> {
        if (startIndex < 0 || endIndex < 0) {
            throw new Error('Invalid start or end index');
        }
        if (startIndex > this._string.length) {
            startIndex = this._string.length;
        }
        if (endIndex > this._string.length) {
            endIndex = this._string.length;
        }

        let index = 0;
        const activeSpansById = new Map<number, Span<T>>();
        const updatedActiveSpans = () => {
            for (const span of this._spanMarkers[index] ?? []) {
                if (span.isStart) {
                    activeSpansById.set(span.id, span);
                } else {
                    activeSpansById.delete(span.id);
                }
            }
        };
        const getActiveSpans = () => {
            return [...activeSpansById.values()];
        };

        const newSpanMarkers: (Span<T>[] | undefined)[] = new Array(
            endIndex + 1 - startIndex
        );

        // Collect all the active spans before the new string starts
        while (index < startIndex) {
            updatedActiveSpans();
            index++;
        }
        newSpanMarkers[0] = getActiveSpans().map((span) => ({ ...span }));

        // Copy over spans active in the new string
        while (index < endIndex) {
            const spans = this._spanMarkers[index];
            updatedActiveSpans();
            if (spans) {
                const newIndex = index - startIndex;
                newSpanMarkers[newIndex] = newSpanMarkers[newIndex] ?? [];
                newSpanMarkers[newIndex]!.push(...spans);
            }
            index++;
        }

        // Close any spans that are still active at the end of the new string
        newSpanMarkers[endIndex - startIndex] = getActiveSpans().map(
            (span) => ({ ...span, isStart: false })
        );

        return new SpannedString<T>(
            this._string.slice(startIndex, endIndex),
            newSpanMarkers,
            this._nextId
        );
    }

    fillWidth(width: number, fillString?: string) {
        const paddingLength = width - this.getWidth();
        if (paddingLength > 0) {
            this.appendString(''.padEnd(paddingLength, fillString));
        }
        return this;
    }

    getString(): string {
        return this._string;
    }

    /**
     * Returns the screen width of the string in columns, i.e. accounting for
     * characters that may occupy more than one character width in the terminal.
     * Link markers are excluded from width calculation.
     */
    getWidth(): number {
        const string = this._string;
        if (hasLinkMarkerStart(string)) {
            return this.getCharWidths().reduce((a, b) => a + b, 0);
        }
        // No link marker: every character counts, so add the widths up
        // without building the per-character array.
        let width = 0;
        for (let i = 0; i < string.length; i++) {
            width += charWidth(string, i);
        }
        return width;
    }

    /**
     * Returns the screen width per character.
     * Editor link and file link markers are treated as zero-width.
     */
    getCharWidths(): number[] {
        if (!hasLinkMarkerStart(this._string)) {
            // No link marker can start, so no character is inside one.
            const string = this._string;
            const widths: number[] = [];
            for (let i = 0; i < string.length; i++) {
                widths.push(charWidth(string, i));
            }
            return widths;
        }

        const charWidths: number[] = [];
        let insideMarker = false;
        let markerBuffer = '';
        const markerStart = ['__EDITOR_LINK__', '__FILE_LINK__'];
        const markerEnd = ['__EDITOR_LINK_END__', '__FILE_LINK_END__'];

        for (let i = 0; i < this._string.length; i++) {
            const char = this._string[i];

            if (!insideMarker) {
                markerBuffer += char;

                // Check if we're at the start of any marker
                const foundMarker = markerStart.find(marker => markerBuffer.endsWith(marker));
                if (foundMarker) {
                    insideMarker = true;
                    // Set width to 0 for all characters in the marker we just detected
                    for (let j = 0; j < foundMarker.length; j++) {
                        charWidths[charWidths.length - foundMarker.length + j] = 0;
                    }
                    markerBuffer = '';
                } else {
                    charWidths.push(wcwidth(char));
                    // Keep buffer to last 20 chars to detect marker start
                    if (markerBuffer.length > 20) {
                        markerBuffer = markerBuffer.slice(-20);
                    }
                }
            } else {
                markerBuffer += char;
                charWidths.push(0); // Zero width for marker content

                // Check if we're at the end of any marker
                if (markerEnd.some(marker => markerBuffer.endsWith(marker))) {
                    insideMarker = false;
                    markerBuffer = '';
                }
            }
        }

        return charWidths;
    }

    /**
     * Whether the predicate accepts the attribute of any span on the string,
     * wherever that span starts and ends.
     */
    someAttribute(predicate: (attribute: T) => boolean): boolean {
        const spanMarkers = this._spanMarkers;
        for (let index = 0; index < spanMarkers.length; index++) {
            const spans = spanMarkers[index];
            if (spans === undefined) {
                continue;
            }
            for (const span of spans) {
                if (span.isStart && predicate(span.attribute)) {
                    return true;
                }
            }
        }
        return false;
    }

    *iterSubstrings(): IterableIterator<[string, T[]]> {
        const activeSpansById = new Map<number, Span<T>>();

        function getActiveAttributes() {
            return (
                Array.from(activeSpansById.values())
                    // Attributes should be returned in the order they were
                    // applied.
                    .sort((a, b) => a.id - b.id)
                    .map((span) => span.attribute)
            );
        }

        let lastIndex = 0;
        for (let spanIndex = 0; spanIndex <= this._string.length; spanIndex++) {
            const spans = this._spanMarkers[spanIndex];

            if (spans === undefined || spans.length === 0) {
                continue;
            }

            if (spanIndex > lastIndex) {
                yield [
                    this._string.slice(lastIndex, spanIndex),
                    getActiveAttributes(),
                ];
            }

            for (const span of spans) {
                if (span.isStart) {
                    activeSpansById.set(span.id, span);
                } else {
                    activeSpansById.delete(span.id);
                }
            }

            lastIndex = spanIndex;
        }

        if (lastIndex < this._string.length) {
            yield [this._string.slice(lastIndex), getActiveAttributes()];
        }
    }
}
