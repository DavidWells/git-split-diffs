import wcwidth from 'wcwidth';
import { SpannedString } from './SpannedString';

function S() {
    return SpannedString.create<string>();
}

function apply(string: SpannedString<string>) {
    return Array.from(string.iterSubstrings())
        .map(([substring, tags]) => {
            let s = substring;
            for (const tag of tags) {
                s = `<${tag}>${s}</${tag}>`;
            }
            return s;
        })
        .join('');
}

function format(string: string, spans: [number, number, string][]) {
    const s = S().appendString(string);
    for (const span of spans) {
        s.addSpan(...span);
    }
    return apply(s);
}

test('no spans', () => {
    expect(format('one two', [])).toEqual('one two');
});

test('single span', () => {
    expect(format('one two', [[0, 3, 'b']])).toEqual('<b>one</b> two');

    expect(format('one two', [[3, 4, 'b']])).toEqual('one<b> </b>two');

    expect(format('one two', [[4, 7, 'b']])).toEqual('one <b>two</b>');
});

test('non-overlapping spans', () => {
    expect(
        format('one two', [
            [0, 3, 'b'],
            [4, 7, 'i'],
        ])
    ).toEqual('<b>one</b> <i>two</i>');

    expect(
        format('one two', [
            [4, 7, 'i'],
            [0, 3, 'b'],
        ])
    ).toEqual('<b>one</b> <i>two</i>');
});

test('adjacent spans', () => {
    expect(
        format('one two', [
            [0, 4, 'b'],
            [4, 7, 'i'],
        ])
    ).toEqual('<b>one </b><i>two</i>');
});

test('containing spans', () => {
    expect(
        format('one two', [
            [2, 4, 'b'],
            [0, 7, 'i'],
        ])
    ).toEqual('<i>on</i><i><b>e </b></i><i>two</i>');

    expect(
        format('one two three', [
            [0, 3, 'i'],
            [4, 7, 'b'],
            [0, 13, 'u'],
        ])
    ).toEqual('<u><i>one</i></u><u> </u><u><b>two</b></u><u> three</u>');

    expect(
        format('one two', [
            [1, 6, 'i'],
            [2, 5, 'b'],
            [3, 4, 'u'],
        ])
    ).toEqual(
        'o<i>n</i><b><i>e</i></b><u><b><i> </i></b></u><b><i>t</i></b><i>w</i>o'
    );
});

test('overlapping spans', () => {
    expect(
        format('one two', [
            [0, 4, 'b'],
            [3, 7, 'i'],
        ])
    ).toEqual('<b>one</b><i><b> </b></i><i>two</i>');

    expect(
        format('one two', [
            [3, 7, 'i'],
            [0, 4, 'b'],
        ])
    ).toEqual('<b>one</b><b><i> </i></b><i>two</i>');
});

test('order of application', () => {
    expect(
        format('one', [
            [0, 3, 'b'],
            [0, 3, 'i'],
        ])
    ).toEqual('<i><b>one</b></i>');

    expect(
        format('one', [
            [0, 3, 'i'],
            [0, 3, 'b'],
        ])
    ).toEqual('<b><i>one</i></b>');

    expect(
        format('one', [
            [0, 3, 'b'],
            [1, 3, 'i'],
        ])
    ).toEqual('<b>o</b><i><b>ne</b></i>');

    expect(
        format('one', [
            [1, 3, 'i'],
            [0, 3, 'b'],
        ])
    ).toEqual('<b>o</b><b><i>ne</i></b>');
});

test('construction', () => {
    const string = S()
        .appendString('one', 'b')
        .appendString(' ')
        .appendString('two', 'b', 'i')
        .appendString(' ')
        .appendString('three', 'u');

    expect(Array.from(string.iterSubstrings())).toEqual([
        ['one', ['b']],
        [' ', []],
        ['two', ['b', 'i']],
        [' ', []],
        ['three', ['u']],
    ]);
});

test('identical attributes', () => {
    {
        const a = S()
            .appendString('one', 'b')
            .appendString('two')
            .addSpan(0, 6, 'u');
        expect(apply(a)).toEqual('<u><b>one</b></u><u>two</u>');
    }

    {
        const a = S()
            .appendString('one', 'b')
            .appendString('two')
            .addSpan(0, 6, 'b');
        expect(apply(a)).toEqual('<b><b>one</b></b><b>two</b>');
    }
});

describe('slice', () => {
    test('containing spans', () => {
        const string = S().appendString('one', 'b').addSpan(1, 3, 'i');
        expect(apply(string)).toEqual('<b>o</b><i><b>ne</b></i>');

        expect(apply(string.slice(1))).toEqual('<i><b>ne</b></i>');

        expect(apply(string.slice(0, 1))).toEqual('<b>o</b>');

        expect(apply(string.slice(1, 2))).toEqual('<i><b>n</b></i>');

        expect(apply(string.slice(2, 3))).toEqual('<i><b>e</b></i>');
    });

    test('overlapping spans', () => {
        const string = S()
            .appendString('one two three')
            .addSpan(0, 7, 'b')
            .addSpan(4, 13, 'i');
        expect(apply(string)).toEqual(
            '<b>one </b><i><b>two</b></i><i> three</i>'
        );

        expect(apply(string.slice(4, 7))).toEqual('<i><b>two</b></i>');

        expect(apply(string.slice(0, 3))).toEqual('<b>one</b>');

        expect(apply(string.slice(8, 13))).toEqual('<i>three</i>');
    });

    test('empty span', () => {
        const string = S().appendString('one', 'b');
        expect(apply(string.slice(0, 0))).toEqual('');
    });

    test('out of bounds indexes', () => {
        const a = S().appendString('one');

        expect(apply(a.slice(0, 10))).toEqual('one');

        expect(apply(a.slice(10, 10))).toEqual('');

        expect(() => apply(a.slice(-1, 3))).toThrow();
    });

    test('discard leading spans', () => {
        const a = S()
            .appendString('12')
            .addSpan(0, 1, 'i')
            .slice(1, 2)
            .appendString('3');
        expect(apply(a)).toEqual('23');
    });

    test('discard trailing spans', () => {
        const a = S()
            .appendString('12')
            .addSpan(1, 2, 'i')
            .slice(0, 1)
            .appendString('3');
        expect(apply(a)).toEqual('13');
    });
});

describe('appendSpannedString', () => {
    test('no spans', () => {
        const s = S()
            .appendString('one')
            .appendSpannedString(S().appendString('two'));
        expect(apply(s)).toEqual('onetwo');
    });

    test('one span', () => {
        const a = S()
            .appendString('one', 'b')
            .appendSpannedString(S().appendString('two'));
        expect(apply(a)).toEqual('<b>one</b>two');
    });

    test('adjacent spans', () => {
        const a = S()
            .appendString('one', 'b')
            .appendSpannedString(S().appendString('two', 'i'));
        expect(apply(a)).toEqual('<b>one</b><i>two</i>');
    });

    test('multiple spans', () => {
        const a = S()
            .appendString('one', 'b')
            .addSpan(1, 2, 'u')
            .appendSpannedString(
                S().appendString('two', 'i').addSpan(2, 3, 'u')
            );
        expect(apply(a)).toEqual(
            '<b>o</b><u><b>n</b></u><b>e</b><i>tw</i><u><i>o</i></u>'
        );
    });

    test('modify concatenated string', () => {
        const a = S().appendString('one', 'b');
        const b = S().appendString('two', 'i');
        a.appendSpannedString(b).addSpan(0, 6, 'u').addSpan(3, 6, 'em');
        const c = a.slice(3, 6);

        expect(apply(a)).toEqual('<u><b>one</b></u><em><u><i>two</i></u></em>');
        expect(apply(b)).toEqual('<i>two</i>');
        expect(apply(c)).toEqual('<em><u><i>two</i></u></em>');
    });
});

/**
 * The width algorithm as it was before the fast path for strings without
 * link markers: one state machine over every UTF-16 code unit.
 */
function referenceCharWidths(string: string): number[] {
    const charWidths: number[] = [];
    let insideMarker = false;
    let markerBuffer = '';
    const markerStart = ['__EDITOR_LINK__', '__FILE_LINK__'];
    const markerEnd = ['__EDITOR_LINK_END__', '__FILE_LINK_END__'];

    for (let i = 0; i < string.length; i++) {
        const char = string[i];
        if (!insideMarker) {
            markerBuffer += char;
            const foundMarker = markerStart.find((marker) =>
                markerBuffer.endsWith(marker)
            );
            if (foundMarker) {
                insideMarker = true;
                for (let j = 0; j < foundMarker.length; j++) {
                    charWidths[charWidths.length - foundMarker.length + j] = 0;
                }
                markerBuffer = '';
            } else {
                charWidths.push(wcwidth(char));
                if (markerBuffer.length > 20) {
                    markerBuffer = markerBuffer.slice(-20);
                }
            }
        } else {
            markerBuffer += char;
            charWidths.push(0);
            if (markerEnd.some((marker) => markerBuffer.endsWith(marker))) {
                insideMarker = false;
                markerBuffer = '';
            }
        }
    }
    return charWidths;
}

test('widths match the per-character state machine', () => {
    const atoms = [
        'a', 'Z', ' ', '~', '_', '__', '0', '\t', '\n', '\x00', '\x1b[31m',
        '\x7f', '\u0080', '\u009f', '\u00a0', 'é', 'e\u0301', '\u200b', '─',
        '■', '日本', 'ＡＢ', '한', '\u1160', '😀', '\ud83d', '\ude00', '👨‍👩‍👧',
        '\u2329', '\ufe0f', '\uffe0', '\uffff',
        '__EDITOR_LINK__', '__EDITOR_LINK_END__', '__FILE_LINK__',
        '__FILE_LINK_END__', '__EDITOR_LINK_', '_FILE_LINK__', 'LINK__',
        '__EDITOR_LINK__cursor://file/a/b.ts:1:1__12__EDITOR_LINK_END__',
        '__FILE_LINK__file:///a/b.ts__b.ts__FILE_LINK_END__',
    ];
    const strings: string[] = ['', ...atoms];
    // every UTF-16 code unit on its own, and between ASCII characters
    for (let code = 0; code <= 0xffff; code++) {
        strings.push(String.fromCharCode(code));
        if (code % 97 === 0) {
            strings.push(`ab${String.fromCharCode(code)}cd`);
        }
    }
    // seeded random concatenations of the atoms
    let seed = 0x2f6e2b1;
    const random = () => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        return seed / 0x80000000;
    };
    for (let i = 0; i < 6000; i++) {
        let string = '';
        const parts = 1 + Math.floor(random() * 12);
        for (let j = 0; j < parts; j++) {
            string += atoms[Math.floor(random() * atoms.length)];
        }
        strings.push(string);
    }

    for (const string of strings) {
        const expected = referenceCharWidths(string);
        const spanned = S().appendString(string);
        const actual = spanned.getCharWidths();
        // toEqual ignores the "-1" property the state machine sets for a
        // marker at the very start, so compare the indexed values and sums
        expect(Array.from(actual)).toEqual(Array.from(expected));
        expect(spanned.getWidth()).toBe(expected.reduce((a, b) => a + b, 0));
    }
});

test('fillWidth pads to the screen width', () => {
    expect(S().appendString('ab').fillWidth(5).getString()).toEqual('ab   ');
    expect(S().appendString('日本').fillWidth(5).getString()).toEqual('日本 ');
    expect(S().appendString('abcdef').fillWidth(5).getString()).toEqual('abcdef');
    expect(S().fillWidth(3, '─').getString()).toEqual('───');
});

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * appendString and appendSpannedString as they were when each call copied
 * the marker array (Array.prototype.concat) instead of growing it in place.
 */
class CopyingSpannedString<T> extends SpannedString<T> {
    static make<T>() {
        return new CopyingSpannedString<T>('', [undefined], 0);
    }

    appendString(string: string, ...attributes: T[]): SpannedString<T> {
        const self = this as any;
        const startIndex = self._string.length;
        const endIndex = startIndex + string.length;
        self._string += string;
        self._spanMarkers = self._spanMarkers.concat(new Array(string.length));
        for (const attribute of attributes) {
            this.addSpan(startIndex, endIndex, attribute);
        }
        return this;
    }

    appendSpannedString(other: SpannedString<T>): SpannedString<T> {
        const self = this as any;
        const otherAny = other as any;
        self._string = self._string.concat(otherAny._string);
        const spanMarkers = self._spanMarkers.concat(
            new Array(otherAny._spanMarkers.length - 1)
        );
        const overlappingSpanIndex = self._spanMarkers.length - 1;
        for (
            let otherIndex = 0;
            otherIndex < otherAny._spanMarkers.length;
            otherIndex++
        ) {
            const otherSpans = otherAny._spanMarkers[otherIndex];
            if (otherSpans) {
                const index = otherIndex + overlappingSpanIndex;
                spanMarkers[index] = spanMarkers[index] ?? [];
                spanMarkers[index]?.push(
                    ...otherSpans.map((span: any) => ({
                        ...span,
                        id: span.id + self._nextId,
                    }))
                );
            }
        }
        self._spanMarkers = spanMarkers;
        self._nextId = self._nextId + otherAny._nextId;
        return this;
    }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

test('appending in place gives the same strings and spans as copying', () => {
    let seed = 0x51f15e;
    const random = (n: number) => {
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
        return Math.floor((seed / 0x80000000) * n);
    };
    const words = ['', 'a', 'bc', 'def ', '日本', '  ', 'x'.repeat(9)];
    const tags = ['b', 'i', 'u', 'em'];

    for (let round = 0; round < 400; round++) {
        // the same operations on a pair of strings: [in place, copying]
        const pairs: [SpannedString<string>, SpannedString<string>][] = [
            [S(), CopyingSpannedString.make<string>()],
            [S(), CopyingSpannedString.make<string>()],
        ];
        for (let step = 0; step < 14; step++) {
            const [a, b] = pairs[random(pairs.length)];
            const length = a.getString().length;
            switch (random(6)) {
                case 0:
                case 1: {
                    const word = words[random(words.length)];
                    const attributes = tags.slice(0, random(3));
                    a.appendString(word, ...attributes);
                    b.appendString(word, ...attributes);
                    break;
                }
                case 2: {
                    // spans may end past the end of the string (fillWidth
                    // callers do that for wide characters)
                    const start = random(length + 1);
                    const end = start + random(length + 4);
                    const tag = tags[random(tags.length)];
                    a.addSpan(start, end, tag);
                    b.addSpan(start, end, tag);
                    break;
                }
                case 3: {
                    // append another string, sometimes the string itself
                    const [otherA, otherB] = pairs[random(pairs.length)];
                    a.appendSpannedString(otherA);
                    b.appendSpannedString(otherB);
                    break;
                }
                case 4: {
                    const start = random(length + 1);
                    const end = start + random(length - start + 1);
                    expect(apply(a.slice(start, end))).toEqual(
                        apply(b.slice(start, end))
                    );
                    break;
                }
                default: {
                    const width = a.getWidth() + random(4);
                    a.fillWidth(width);
                    b.fillWidth(width);
                    break;
                }
            }
            expect(a.getString()).toEqual(b.getString());
            expect(apply(a)).toEqual(apply(b));
        }
    }
});
