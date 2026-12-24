import * as shiki from 'shiki';
import { T } from './formattedString';
import { highlightSyntaxInLine } from './highlightSyntaxInLine';

test('highlighting should load languages on-demand', async () => {
    const string = 'int main {}';
    const referenceString = T().appendString(string);

    const highlighter = await shiki.createHighlighter({
        themes: ['dark-plus'],
        langs: [],
    });
    expect(highlighter.getLoadedLanguages()).toEqual([]);

    await highlightSyntaxInLine(
        referenceString,
        'test.c',
        highlighter,
        'dark-plus'
    );
    expect(highlighter.getLoadedLanguages()).toEqual(['c']);
});

function spans(line: ReturnType<typeof T>) {
    return Array.from(line.iterSubstrings());
}

test('a language is loaded once per highlighter, and lines highlight the same', async () => {
    const lines = [
        'const a: number = 1;',
        'export function f(x) { return `${x}` }',
        '',
        '  // comment',
        '<div className="a">{b}</div>',
    ];
    const files = ['a.ts', 'b.tsx', 'c.md', 'd.json', 'a.ts', 'e.unknownext', 'f'];

    // reference: a highlighter that is asked to load the language for every line
    const reference = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    const expected = [];
    for (const file of files) {
        for (const text of lines) {
            const language = file.split('.')[1] as shiki.BundledLanguage;
            const line = T().appendString(text);
            if (shiki.bundledLanguages[language]) {
                await reference.loadLanguage(language);
                await highlightSyntaxInLine(line, file, reference, 'dark-plus');
            }
            expected.push(spans(line));
        }
    }

    const highlighter = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    const loadLanguage = highlighter.loadLanguage.bind(highlighter);
    const requested: string[] = [];
    highlighter.loadLanguage = (...langs) => {
        requested.push(...(langs as string[]));
        return loadLanguage(...langs);
    };
    const actual = [];
    for (const file of files) {
        for (const text of lines) {
            const line = T().appendString(text);
            await highlightSyntaxInLine(line, file, highlighter, 'dark-plus');
            actual.push(spans(line));
        }
    }
    expect(actual).toEqual(expected);
    expect(requested).toEqual(['ts', 'tsx', 'md', 'json']);

    // lines that start before the first load has finished each wait for a load
    const fresh = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    const concurrent = lines.map((text) => T().appendString(text));
    await Promise.all(
        concurrent.map((line) => highlightSyntaxInLine(line, 'a.ts', fresh, 'dark-plus'))
    );
    expect(concurrent.map(spans)).toEqual(expected.slice(0, lines.length));
});
