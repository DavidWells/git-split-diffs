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

/** What one token adds to a line: addSpan's arguments. */
type TokenSpan = [startIndex: number, endIndex: number, color: ThemeColor];

type HighlighterState = {
    /** Languages whose loadLanguage call has completed. */
    loaded: Set<string>;
    /** loadLanguage calls for a language not yet in `loaded` that are running. */
    pendingLoads: number;
    /** Token spans by theme and language, then by the text of the line. */
    spansByLine: Map<string, Map<string, TokenSpan[]>>;
    /** Total length of the line texts held in `spansByLine`. */
    cachedChars: number;
};

// A diff repeats lines (blank and brace-only lines, imports, the same
// change in many files), and every line is tokenized on its own, from the
// grammar's initial state. Longer lines rarely repeat.
const MAX_CACHED_LINE_LENGTH = 200;
const MAX_CACHED_CHARS = 1_000_000;

const highlighterStates = new WeakMap<shiki.Highlighter, HighlighterState>();

function getHighlighterState(highlighter: shiki.Highlighter): HighlighterState {
    let state = highlighterStates.get(highlighter);
    if (state === undefined) {
        state = {
            loaded: new Set(),
            pendingLoads: 0,
            spansByLine: new Map(),
            cachedChars: 0,
        };
        highlighterStates.set(highlighter, state);
    }
    return state;
}

function forgetSpans(state: HighlighterState): void {
    state.spansByLine.clear();
    state.cachedChars = 0;
}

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
    const state = getHighlighterState(highlighter);
    if (!state.loaded.has(language)) {
        // A new language can change how other languages tokenize (shiki
        // rebuilds the grammars that embed it). Remembered spans are not
        // used while such a load runs and are dropped when it ends.
        state.pendingLoads++;
        try {
            await highlighter.loadLanguage(language);
            state.loaded.add(language);
        } finally {
            state.pendingLoads--;
            forgetSpans(state);
        }
    }

    // No await from here on, so the highlighter cannot change in between.
    const text = line.getString();
    const remember =
        state.pendingLoads === 0 && text.length <= MAX_CACHED_LINE_LENGTH;
    const cacheKey = `${theme}\n${language}`;
    if (remember) {
        const spans = state.spansByLine.get(cacheKey)?.get(text);
        if (spans !== undefined) {
            for (const span of spans) {
                line.addSpan(span[0], span[1], span[2]);
            }
            return;
        }
    }

    const { tokens } = highlighter.codeToTokens(text, {
        includeExplanation: false,
        lang: language,
        theme,
    });

    const spans: TokenSpan[] = [];
    for (const token of tokens.flat()) {
        const span: TokenSpan = [
            token.offset,
            token.offset + token.content.length,
            parseShikiColor(token),
        ];
        spans.push(span);
        line.addSpan(span[0], span[1], span[2]);
    }

    if (remember) {
        if (state.cachedChars + text.length > MAX_CACHED_CHARS) {
            forgetSpans(state);
        }
        let byLine = state.spansByLine.get(cacheKey);
        if (byLine === undefined) {
            byLine = new Map();
            state.spansByLine.set(cacheKey, byLine);
        }
        byLine.set(text, spans);
        state.cachedChars += text.length;
    }
}
