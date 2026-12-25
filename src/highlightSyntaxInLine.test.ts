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

test('a repeated line gets the spans a fresh tokenization gives it', async () => {
    const long = `const s = '${'x'.repeat(260)}';`;
    const script: [string, string][] = [
        ['a.md', '# Title with `code` and **bold**'],
        ['a.md', '```ts'],
        ['a.md', 'const a = 1'],
        ['a.md', '# Title with `code` and **bold**'],
        ['a.ts', 'const a = 1'],
        ['a.ts', '}'],
        ['a.ts', ''],
        ['a.ts', '}'],
        ['a.ts', long],
        ['a.ts', long],
        // the same text in another language, then markdown again after the
        // languages it can embed were loaded
        ['a.json', '}'],
        ['a.json', '  "a": 1,'],
        ['a.json', '  "a": 1,'],
        ['b.md', '# Title with `code` and **bold**'],
        ['b.md', '```ts'],
        ['a.html', '<script>const a = 1</script><style>a { color: red }</style>'],
        ['a.css', 'a { color: red }'],
        ['a.html', '<script>const a = 1</script><style>a { color: red }</style>'],
        ['a.ts', 'const a = 1'],
        ['a.ts', '}'],
    ];

    // reference: tokenize every line, loading each language once, in the same order
    const reference = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    const referenceLoaded = new Set<string>();
    const expected = [];
    for (const [file, text] of script) {
        const language = file.split('.')[1] as shiki.BundledLanguage;
        if (!referenceLoaded.has(language)) {
            await reference.loadLanguage(language);
            referenceLoaded.add(language);
        }
        const { tokens } = reference.codeToTokens(text, {
            includeExplanation: false,
            lang: language,
            theme: 'dark-plus',
        });
        expected.push(
            tokens.flat().map((token) => [token.offset, token.content, token.color])
        );
    }

    const highlighter = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    const codeToTokens = highlighter.codeToTokens.bind(highlighter);
    const tokenized: string[] = [];
    highlighter.codeToTokens = (code, options) => {
        tokenized.push(`${options.lang}:${code.length > 40 ? 'long' : code}`);
        return codeToTokens(code, options);
    };
    const hex = (c?: { r: number; g: number; b: number }) =>
        c && '#' + [c.r, c.g, c.b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
    const actual = [];
    for (const [file, text] of script) {
        const line = T().appendString(text);
        await highlightSyntaxInLine(line, file, highlighter, 'dark-plus');
        let offset = 0;
        const lineTokens = [];
        for (const [substring, colors] of line.iterSubstrings()) {
            lineTokens.push([offset, substring, hex(colors[0]?.color)]);
            offset += substring.length;
        }
        actual.push(lineTokens);
    }
    expect(actual).toEqual(
        expected.map((line) => line.map(([o, c, color]) => [o, c, (color as string).toUpperCase()]))
    );

    // which lines reached shiki: repeats do not, lines over 200 characters
    // always do, and a newly loaded language makes earlier lines tokenize again
    expect(tokenized).toEqual([
        'md:# Title with `code` and **bold**',
        'md:```ts',
        'md:const a = 1',
        'ts:const a = 1',
        'ts:}',
        'ts:',
        'ts:long',
        'ts:long',
        'json:}',
        'json:  "a": 1,',
        'md:# Title with `code` and **bold**',
        'md:```ts',
        'html:long',
        'css:a { color: red }',
        'html:long',
        'ts:const a = 1',
        'ts:}',
    ]);
});

test('lines highlighted while a language loads are not remembered', async () => {
    const highlighter = await shiki.createHighlighter({ themes: ['dark-plus'], langs: [] });
    await highlightSyntaxInLine(T().appendString('{}'), 'a.json', highlighter, 'dark-plus');
    const codeToTokens = highlighter.codeToTokens.bind(highlighter);
    let calls = 0;
    highlighter.codeToTokens = (code, options) => {
        calls++;
        return codeToTokens(code, options);
    };

    // json is loaded; ts starts loading and the json lines run before it ends
    const loadingTs = highlightSyntaxInLine(T().appendString('let a'), 'a.ts', highlighter, 'dark-plus');
    await highlightSyntaxInLine(T().appendString('[1]'), 'a.json', highlighter, 'dark-plus');
    await highlightSyntaxInLine(T().appendString('[1]'), 'a.json', highlighter, 'dark-plus');
    expect(calls).toBe(2);
    await loadingTs;
    expect(calls).toBe(3);

    // once the load is over, a line is tokenized once and then remembered
    await highlightSyntaxInLine(T().appendString('[1]'), 'a.json', highlighter, 'dark-plus');
    await highlightSyntaxInLine(T().appendString('[1]'), 'a.json', highlighter, 'dark-plus');
    expect(calls).toBe(4);
});
