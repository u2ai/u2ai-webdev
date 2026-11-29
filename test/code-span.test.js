/**
 * @file test/code-span.test.js
 * @module test/code-span
 * @purpose Tests of the exact access to the code: the span of a declaration and the tool
 *          that takes it.
 *
 *   The house must not let a model retell the code of the project: a retelling is a
 *   different code — the names drift, the body shrinks, the details are invented. So the
 *   code is **taken**: by the name of the declaration, and taken byte for byte.
 *
 * @depends node:test, node:assert, agent/code-span, agent/tools
 * @ai.tags test, code, symbols, copy
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';

import { findDeclaration, declarationText, symbolsOf, codeFilesOf } from '../src/agent/code-span.js';
import { createToolset } from '../src/agent/tools.js';
import { TOOL_SPECS, toolSpecs } from '../src/agent/tool-specs.js';
import { defaults } from '../src/config.js';

const SOURCE = `import { x } from './x.js';

export function renderCard(card) {
    const title = card.title;
    if (title === '}') {
        return null;
    }
    return \`<div>\${title}</div>\`;
}

export class Gallery {
    constructor(items) {
        this.items = items;
    }

    render() {
        return this.items.map((item) => item.name).join('');
    }
}

export const LIMIT = 10;

const helper = () => {
    return 42;
};
`;

const lines = SOURCE.split('\n');

/**
 * A project with one file of code in it.
 * @returns {Promise<{ root: string, cleanup: () => Promise<void> }>}
 */
async function scratch() {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-code-span-'));
    await mkdir(path.join(root, 'src'), { recursive: true });
    await writeFile(path.join(root, 'src', 'card.js'), SOURCE, 'utf8');
    return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('the names the code declares are found, and the words that only look like them are not', () => {
    const symbols = symbolsOf(lines);
    const names = symbols.map((item) => item.name);
    assert.ok(names.includes('renderCard'));
    assert.ok(names.includes('Gallery'));
    assert.ok(names.includes('LIMIT'));
    assert.ok(names.includes('helper'));
    // `if` opens a block, it declares nothing.
    assert.ok(!names.includes('if'));
});

test('a function is found whole, with its body', () => {
    const found = findDeclaration(lines, 'renderCard');
    assert.equal(found.found, true);
    assert.equal(found.start, 3);
    // The function ends at its own brace — the line 9 — and not at the line after it.
    assert.equal(found.end, 9);
    assert.equal(found.text, SOURCE.split('\n').slice(2, 9).join('\n'));
    // The body is in the text, not only the name.
    assert.match(found.text, /return `<div>\$\{title\}<\/div>`;/);
});

test('a class is found whole, with its methods', () => {
    const found = findDeclaration(lines, 'Gallery');
    assert.equal(found.found, true);
    assert.match(found.text, /constructor\(items\)/);
    assert.match(found.text, /render\(\)/);
    // The class ends with its own block, and not with the end of the file.
    assert.ok(found.end < lines.length);
});

test('a constant is found, and a declaration without a block ends on its own line', () => {
    const limit = findDeclaration(lines, 'LIMIT');
    assert.equal(limit.found, true);
    assert.equal(limit.start, 21);
    assert.equal(limit.end, 21);
    assert.equal(limit.text, 'export const LIMIT = 10;');

    // A function that is written as an arrow: у неё есть своё тело.
    const helper = findDeclaration(lines, 'helper');
    assert.equal(helper.found, true);
    assert.match(helper.text, /return 42;/);
});

test('a brace inside a string or a template is not a brace', () => {
    // The `'}'` in the string and the `${}` in the template must not close the block.
    const found = findDeclaration(lines, 'renderCard');
    assert.equal(found.end, 9, 'the function ends at its own brace');
    assert.match(found.text, /title === '\}'/);
});

test('a name that is not there is answered with the names that are close', () => {
    const found = findDeclaration(lines, 'rende');
    assert.equal(found.found, false);
    assert.match(found.reason, /renderCard/);
    assert.match(found.reason, /not in the file/);
});

test('the tool of the exact code is in the catalogue, and it is a read', () => {
    assert.ok(TOOL_SPECS.copy_code, 'the tool is in the catalogue');
    assert.equal(TOOL_SPECS.copy_code.configKey, 'read');
    assert.deepEqual(TOOL_SPECS.copy_code.required, ['name']);
    const specs = toolSpecs(defaults.tools, { names: ['copy_code'] });
    assert.equal(specs.length, 1);
    assert.equal(specs[0].name, 'copy_code');
});

test('the tool takes the code of a declaration by its name, byte for byte', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('copy_code', { name: 'renderCard' });
        // The answer holds the text as it is on the disk.
        const expected = SOURCE.split('\n').slice(2, 9).join('\n');
        assert.ok(answer.includes(expected), 'the answer holds the declaration');
        assert.ok(answer.includes('src/card.js'), 'the answer says where it is from');
        // The answer does not retell: it holds the text.
        assert.match(answer, /export function renderCard\(card\) \{/);
    } finally {
        await cleanup();
    }
});

test('the tool names the close names when the name is wrong', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('copy_code', { name: 'rende' });
        assert.match(answer, /не найдено/);
        assert.match(answer, /renderCard/);
    } finally {
        await cleanup();
    }
});

test('the tool looks in a named file when it is told where to look', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('copy_code', { name: 'LIMIT', file: 'src/card.js' });
        assert.match(answer, /export const LIMIT = 10;/);
    } finally {
        await cleanup();
    }
});

test('the files of the project that may hold a declaration are found', async () => {
    const { root, cleanup } = await scratch();
    try {
        const files = await codeFilesOf(root);
        assert.ok(files.includes('src/card.js'));
        // The noisy trees are not walked.
        await mkdir(path.join(root, 'node_modules', 'pkg'), { recursive: true });
        await writeFile(path.join(root, 'node_modules', 'pkg', 'index.js'), 'export const x = 1;', 'utf8');
        const after = await codeFilesOf(root);
        assert.ok(!after.some((rel) => rel.includes('node_modules')));
    } finally {
        await cleanup();
    }
});

test('the program of Code Mode copies the file itself, without the code passing through the model', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('code_mode', {
            code: `
                const read = await library.call('access.readFile', [{ path: 'src/card.js' }]);
                await library.call('access.writeFile', [{ path: 'src/copy.js', content: read.content }]);
                return { done: true };
            `,
            purpose: 'the program copies the file',
        });
        assert.match(answer, /The program ran/);
        // The copy is byte for byte the original: the code did not pass through the model.
        const original = await readFile(path.join(root, 'src', 'card.js'), 'utf8');
        const copied = await readFile(path.join(root, 'src', 'copy.js'), 'utf8');
        assert.equal(copied, original);
    } finally {
        await cleanup();
    }
});

test('the program of Code Mode finds the code by the name, and copies it byte for byte', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('code_mode', {
            code: `
                const found = await library.call('access.findCode', [{ name: 'renderCard' }]);
                // The program moves the declaration into another file — through the bytes.
                const target = await library.call('access.readFile', [{ path: 'src/card.js' }]);
                await library.call('access.writeFile', [{ path: 'src/moved.js', content: found.text }]);
                return { path: found.path, start: found.start };
            `,
            purpose: 'the program finds the code and moves it',
        });
        assert.match(answer, /The program ran/);
        assert.match(answer, /src\/card\.js/);
        // The moved code is the code of the project, byte for byte.
        const original = SOURCE.split('\n').slice(2, 9).join('\n');
        const moved = await readFile(path.join(root, 'src', 'moved.js'), 'utf8');
        assert.equal(moved, original);
    } finally {
        await cleanup();
    }
});

test('the program of Code Mode says when the name is not there', async () => {
    const { root, cleanup } = await scratch();
    try {
        const tools = createToolset({ root, config: { tools: {} } });
        const answer = await tools.execute('code_mode', {
            code: `
                const found = await library.call('access.findCode', [{ name: 'rende' }]);
                return { ok: found.ok, error: found.error };
            `,
            purpose: 'the program misses',
        });
        assert.match(answer, /"ok": false/);
        assert.match(answer, /not in the project/);
    } finally {
        await cleanup();
    }
});
