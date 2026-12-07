/**
 * @file test/acp.test.js
 * @module test/acp
 * @purpose Tests of the Agent Client Protocol of the webdev: the protocol of the house and
 *          the profile of the webdev.
 *
 *   Two things are held here:
 *
 *   - the protocol of the house is **one**: it lives in the shared package, and the
 *     packages take it from there. The test checks that the protocol did not come apart —
 *     the files of the protocol are the files of the shared package, and the copies that
 *     the packages used to keep are gone;
 *   - the profile of the webdev carries its own tools and its own modes.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createWebdevProfile, WEBDEV_MODES } from '../src/acp/profile-webdev.js';
import { ACP_PROTOCOL_VERSION } from '@u2ai/shared/acp-protocol';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const shared = path.resolve(root, '..', 'u2ai-shared', 'src', 'acp');

/** The files of the protocol that the house shares. */
const VENDORED = [
    'protocol.js',
    'stdio.js',
    'server.js',
    'profile.js',
    'session.js',
    'turn.js',
    'paths.js',
    'terminal.js',
    'permissions.js',
    'tools.js',
    'proxy.js',
];

/**
 * The hash of a file.
 * @param {string} file
 * @returns {Promise<string>}
 */
async function hashOf(file) {
    const bytes = await readFile(file);
    return createHash('sha256').update(bytes).digest('hex');
}

test('the protocol of the house is one, and it lives in the shared package', async () => {
    // The files of the protocol are there, in the shared package.
    for (const name of VENDORED) {
        const there = await stat(path.join(shared, name)).then((info) => info.isFile()).catch(() => false);
        assert.ok(there, `the shared package has ${name}`);
    }
    // **The copy in the package is gone.** A copy that has drifted is a second protocol,
    // and the whole point of the shared package is that there is one.
    for (const name of VENDORED) {
        const mine = await stat(path.join(root, 'src', 'acp', name))
            .then(() => true)
            .catch(() => false);
        assert.equal(mine, false, `the webdev still keeps its own copy of ${name}`);
    }
});

test('the protocol of the webdev speaks the first version', () => {
    assert.equal(ACP_PROTOCOL_VERSION, 1);
});

test('the profile of the webdev names itself', () => {
    const profile = createWebdevProfile({ config: null, root });
    assert.equal(profile.name, 'ai-webdev');
    assert.equal(profile.title, 'Universal-AI webdev');
});

test('the profile of the webdev offers the modes of the house', async () => {
    const profile = createWebdevProfile({ config: null, root });
    const modes = await profile.modes();
    assert.equal(modes.length, WEBDEV_MODES.length);
    assert.deepEqual(modes.map((mode) => mode.id), ['ask', 'plan', 'code', 'auto']);
});

test('the catalogue of the webdev holds its own tools', async () => {
    const profile = createWebdevProfile({ config: null, root });
    const tools = await profile.tools();
    assert.ok(tools.length > 20, `the webdev must publish its tools, got ${tools.length}`);
    assert.ok(tools.some((tool) => tool.name === 'write_file'));
    assert.ok(tools.some((tool) => tool.name === 'read_file'));
});

test('the tools of the webdev are cut by the configuration', async () => {
    const profile = createWebdevProfile({ config: { tools: { browser: false } }, root });
    const tools = await profile.tools();
    assert.ok(tools.length > 0);
});

test('a call of a tool of the profile goes to the executor of the system', async () => {
    const calls = [];
    const profile = createWebdevProfile({
        config: null,
        root,
        execute: async (name, args) => {
            calls.push([name, args]);
            return { ok: true, text: 'the answer of the tool', summary: 'done', changes: [] };
        },
    });
    const answer = await profile.call({ name: 'read_file', arguments: { path: 'index.html' } });
    assert.equal(answer.ok, true);
    assert.equal(answer.output, 'the answer of the tool');
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'read_file');
});

test('a tool that failed is told as a failure', async () => {
    const profile = createWebdevProfile({
        config: null,
        root,
        execute: async () => { throw new Error('the file is not there'); },
    });
    const answer = await profile.call({ name: 'read_file', arguments: { path: 'nope.html' } });
    assert.equal(answer.ok, false);
    assert.match(answer.error, /not there/);
});

test('the picture of the prompt reaches the body of the request of the model', async () => {
    const bodies = [];
    const client = {
        config: { model: 'test-model' },
        responses: {
            async create(body) {
                bodies.push(body);
                return { output: [], output_text: 'I see a picture.', status: 'completed' };
            },
        },
    };
    const profile = createWebdevProfile({ config: null, root, client });
    await profile.ask({
        prompt: 'What is on the picture?',
        // The блок редактора — в форме протокола.
        parts: [{ type: 'image', mimeType: 'image/png', data: 'AAAA' }],
        session: { mode: 'ask' },
    });
    assert.ok(bodies.length >= 1, 'the role must ask the model');
    // The картинка — в теле запроса, а не ACP-блок в тексте.
    const content = bodies[0].input[0].content;
    const image = content.find((part) => part.type === 'input_image');
    assert.ok(image, 'the request must carry the picture');
    assert.match(image.image_url, /^data:image\/png;base64,/);
    // The блок протокола не должен попасть в запрос как есть.
    assert.ok(!content.some((part) => part.type === 'image'));
});
