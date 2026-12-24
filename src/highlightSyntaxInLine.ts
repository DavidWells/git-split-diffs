import path from 'path';
import * as shiki from 'shiki';
import { FormattedString } from './formattedString';
import { ColorModifier, parseColorDefinition, ThemeColor } from './themes';
export type HighlightedText = [string, ThemeColor | null];

function parseShikiColor(token: shiki.ThemedToken): ThemeColor {
    let modifiers: ColorModifier[] | undefined;
    if (
        token.fontStyle !== undefined &&
        token.fontStyle !== shiki.FontStyle.NotSet &&
        token.fontStyle !== shiki.FontStyle.None
    ) {
        modifiers = [];
        if (token.fontStyle & shiki.FontStyle.Bold) {
            modifiers.push('bold');
        }
        if (token.fontStyle & shiki.FontStyle.Italic) {
            modifiers.push('italic');
        }
        if (token.fontStyle & shiki.FontStyle.Underline) {
            modifiers.push('underline');
        }
    }
    const themeColor = parseColorDefinition({
        color: token.color,
        backgroundColor: token.bgColor,
        modifiers,
    });
    return themeColor;
}

/** Per highlighter, the languages whose loadLanguage call has completed. */
const loadedLanguages = new WeakMap<shiki.Highlighter, Set<string>>();

export async function highlightSyntaxInLine(
    line: FormattedString,
    fileName: string,
    highlighter: shiki.Highlighter,
    theme: shiki.BundledTheme
): Promise<void> {
    const language = path.extname(fileName).slice(1) as shiki.BundledLanguage;
    if (!shiki.bundledLanguages[language]) {
        return;
    }

    // Loading a language that this highlighter already has changes nothing,
    // but shiki still resolves it and walks every loaded language, once per
    // line. Ask only until a load of the language has finished.
    let loaded = loadedLanguages.get(highlighter);
    if (loaded === undefined) {
        loaded = new Set();
        loadedLanguages.set(highlighter, loaded);
    }
    if (!loaded.has(language)) {
        await highlighter.loadLanguage(language);
        loaded.add(language);
    }

    const { tokens } = highlighter.codeToTokens(line.getString(), {
        includeExplanation: false,
        lang: language,
        theme,
    });

    for (const token of tokens.flat()) {
        line.addSpan(
            token.offset,
            token.offset + token.content.length,
            parseShikiColor(token)
        );
    }
}
