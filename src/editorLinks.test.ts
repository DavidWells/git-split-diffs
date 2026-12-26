import * as path from 'path';
import {
    createEditorLink,
    createFileLink,
    replaceEditorLinks,
} from './editorLinks';

/** replaceEditorLinks as it was when it built both regexes on every call. */
function referenceReplaceEditorLinks(text: string): string {
    const ansiPattern = '(?:[\\s\\S]|(?:\\x1b\\[[0-9;]*m))+?';
    for (const marker of ['FILE_LINK', 'EDITOR_LINK']) {
        const linkRegex = new RegExp(
            `__${marker}__(${ansiPattern})__(${ansiPattern})__${marker}_END__`,
            'g'
        );
        text = text.replace(linkRegex, (match, url, display) => {
            const cleanUrl = url.replace(/\x1b\[[0-9;]*m/g, '');
            const cleanDisplay = display.replace(/\x1b\[[0-9;]*m/g, '');
            return `\x1b]8;;${cleanUrl}\x1b\\${cleanDisplay}\x1b]8;;\x1b\\`;
        });
    }
    return text;
}

test('text without link markers is returned as it is', () => {
    for (const text of ['', 'plain', '\x1b[31mred\x1b[39m', '__LINK__', '__FILE_LINK_END__', '_EDITOR_LINK__x']) {
        expect(replaceEditorLinks(text)).toBe(text);
    }
});

test('a file link and an editor link become OSC 8 hyperlinks', () => {
    // '/repo/src/a.ts' on POSIX; a drive path with backslashes on Windows
    const absolutePath = path.resolve('/repo', 'src/a.ts');
    expect(replaceEditorLinks(createFileLink('src/a.ts', '/repo'))).toEqual(
        `\x1b]8;;file://${absolutePath}\x1b\\src/a.ts\x1b]8;;\x1b\\`
    );
    expect(
        replaceEditorLinks(createEditorLink('src/a.ts', 12, 1, '12', '/repo'))
    ).toEqual(
        `\x1b]8;;cursor://file${absolutePath}:12:1\x1b\\12\x1b]8;;\x1b\\`
    );
});

test('same result as building the regexes on every call', () => {
    const file = createFileLink('src/a b.ts', '/repo');
    const editor = createEditorLink('src/a.ts', 3, 1, '3', '/repo');
    const texts = [
        file,
        editor,
        `${file} -> ${createFileLink('b.ts', '/repo')}`,
        `   ${editor} + const a = 1`,
        `${editor}${editor}\n${file}`,
        // colour codes that chalk puts inside and around the markers
        `\x1b[48;5;235m__EDITOR_LINK__cursor://file/a.ts:1:1__\x1b[38;5;241m1\x1b[39m__EDITOR_LINK_END__\x1b[49m`,
        `__FILE_LINK__file:///a\x1b[1m.ts__a.ts\x1b[22m__FILE_LINK_END__`,
        // unterminated and nested markers
        '__FILE_LINK__file:///a.ts__a.ts',
        '__EDITOR_LINK__x__EDITOR_LINK_END__',
        '__EDITOR_LINK____EDITOR_LINK_END__',
        `__FILE_LINK__u__${editor}__FILE_LINK_END__`,
        `__EDITOR_LINK__u__${file}__EDITOR_LINK_END__`,
        // the editor marker only appears once the file link is replaced
        '__FILE_LINK____EDITOR_\x1b[0mLINK__u__d__EDITOR_LINK_END____x__FILE_LINK_END__',
        '__FILE_LINK__a____EDITOR\x1b[0m_LINK__u__d__EDITOR_LINK_END____FILE_LINK_END__',
        'diff text that mentions __FILE_LINK__ and __EDITOR_LINK__ only',
    ];
    // twice over, in both orders: the shared regexes keep no state between calls
    for (const text of [...texts, ...texts.slice().reverse()]) {
        expect(replaceEditorLinks(text)).toEqual(
            referenceReplaceEditorLinks(text)
        );
    }
});
