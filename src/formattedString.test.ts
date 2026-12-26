import { Chalk, ChalkInstance } from 'chalk';
import { Context } from './context';
import { applyFormatting, FormattedString, T } from './formattedString';
import { reduceThemeColors, ThemeColor } from './themes';
import { replaceEditorLinks } from './editorLinks';

const RED: ThemeColor = { color: { r: 255, g: 0, b: 0, a: 255 } };
const BLUE_BG: ThemeColor = { backgroundColor: { r: 0, g: 0, b: 255, a: 128 } };
const BOLD: ThemeColor = { modifiers: ['bold'] };
const DIM_GREEN: ThemeColor = {
    color: { r: 0, g: 255, b: 0, a: 255 },
    modifiers: ['dim'],
};
const NO_MODIFIERS: ThemeColor = { color: RED.color, modifiers: [] };

function context(chalk: ChalkInstance, defaultColor: ThemeColor): Context {
    return { CHALK: chalk, DEFAULT_COLOR: defaultColor } as Context;
}

/** applyFormatting as it was before the shortcut for chalk level 0. */
function referenceApplyFormatting(
    { CHALK, DEFAULT_COLOR }: Context,
    string: FormattedString
): string {
    let formattedString = '';
    for (const [substring, colors] of string.iterSubstrings()) {
        let formattedSubstring = substring;
        const themeColor = reduceThemeColors([...colors, DEFAULT_COLOR]);
        const { color, backgroundColor, modifiers } = themeColor;
        if (color) {
            formattedSubstring = CHALK.rgb(
                Math.floor(color.r),
                Math.floor(color.g),
                Math.floor(color.b)
            )(formattedSubstring);
        }
        if (backgroundColor) {
            formattedSubstring = CHALK.bgRgb(
                Math.floor(backgroundColor.r),
                Math.floor(backgroundColor.g),
                Math.floor(backgroundColor.b)
            )(formattedSubstring);
        }
        if (modifiers) {
            for (const modifier of modifiers) {
                formattedSubstring = CHALK[modifier](formattedSubstring);
            }
        }
        formattedString += formattedSubstring;
    }
    return replaceEditorLinks(formattedString);
}

function lines(): FormattedString[] {
    const link =
        '__EDITOR_LINK__cursor://file/repo/a.ts:7:1__7__EDITOR_LINK_END__';
    return [
        T(),
        T().appendString('plain text'),
        T().appendString('  12 + const a = 1', RED),
        T().appendString('one two three').addSpan(4, 7, RED).addSpan(0, 13, BLUE_BG),
        T().appendString('日本語 😀 e\u0301').addSpan(1, 4, RED),
        T().appendString('    ', RED).appendString(link + ' ', RED).appendString(' + text'),
        T().appendString('title', BOLD),
        T().appendString('@@ -1,2 +1,2 @@').addSpan(0, 40, DIM_GREEN),
        T().appendString('abc').addSpan(1, 1, BOLD),
        T().appendString('abc', NO_MODIFIERS),
        T().appendString('abcdef', RED).slice(2, 4),
        T().appendString('ab', BOLD).appendSpannedString(T().appendString('cd', RED)).slice(1, 3),
    ];
}

test.each([0, 1, 2, 3] as const)(
    'chalk level %i: same text as formatting every substring',
    (level) => {
        const chalk = new Chalk({ level });
        for (const defaultColor of [{}, RED, BLUE_BG, BOLD, NO_MODIFIERS]) {
            const ctx = context(chalk, defaultColor);
            const expected = lines().map((line) =>
                referenceApplyFormatting(ctx, line)
            );
            const actual = lines().map((line) => applyFormatting(ctx, line));
            expect(actual).toEqual(expected);
        }
    }
);

test('chalk level 0 returns the text and still resolves links', () => {
    const ctx = context(new Chalk({ level: 0 }), RED);
    expect(
        applyFormatting(ctx, T().appendString('a b').addSpan(0, 1, BLUE_BG))
    ).toEqual('a b');
    expect(
        applyFormatting(
            ctx,
            T().appendString('__FILE_LINK__file:///a.ts__a.ts__FILE_LINK_END__')
        )
    ).toEqual('\x1b]8;;file:///a.ts\x1b\\a.ts\x1b]8;;\x1b\\');
});

test('a modifier chalk does not have still throws at level 0', () => {
    const ctx = context(new Chalk({ level: 0 }), {});
    const bad = { modifiers: ['no-such-modifier'] } as unknown as ThemeColor;
    expect(() =>
        applyFormatting(ctx, T().appendString('text', bad))
    ).toThrow(TypeError);
    expect(() =>
        applyFormatting(context(new Chalk({ level: 0 }), bad), T().appendString('text'))
    ).toThrow(TypeError);
});
