import { Context } from './context';
import { SpannedString } from './SpannedString';
import { reduceThemeColors, ThemeColor } from './themes';
import { replaceEditorLinks } from './editorLinks';

export class FormattedString extends SpannedString<ThemeColor> {}

export function T(): FormattedString {
    return FormattedString.create();
}

/**
 * Any truthy `modifiers` counts, whatever a theme file put there: that is the
 * test the full path uses before it calls CHALK[modifier].
 */
function hasModifiers(color: ThemeColor): boolean {
    return Boolean(color.modifiers);
}

export function applyFormatting(
    context: Context,
    string: FormattedString
): string {
    const { CHALK, DEFAULT_COLOR } = context;

    // With colours off (level 0) chalk returns each string as it is, so the
    // substrings would only be joined back into the text. A line with a
    // modifier takes the full path, where CHALK[modifier] is looked up by name.
    if (
        CHALK.level <= 0 &&
        !hasModifiers(DEFAULT_COLOR) &&
        !string.someAttribute(hasModifiers)
    ) {
        return replaceEditorLinks(string.getString());
    }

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

    // Replace editor link markers with actual ANSI escape sequences
    return replaceEditorLinks(formattedString);
}
