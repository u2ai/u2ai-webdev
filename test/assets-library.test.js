/**
 * @file test/assets-library.test.js
 * @module test/assets-library
 * @purpose Tests of the library of the assets in the webdev: the look into the library before
 *          the drawing, and the asset that is found there is not drawn again.
 *
 * @depends node:test, node:assert, node:fs/promises, node:os, node:path,
 *          stages/assets-inspect, assets/store
 * @ai.tags test, graphics, assets, library
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';

import { inspectAssets, assetsToDraw, lookInLibrary } from '../src/stages/assets-inspect.js';
import { openAssetsStore } from '@u2ai/shared/assets-store';

/** The bytes of a small PNG: the header carries the frame. */
const PNG = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x40, 0x00, 0x00, 0x00, 0x40,
]);

/**
 * A library with one asset, and a project that asks for a picture of the same name.
 * @returns {Promise<{ root: string, home: string, dir: string }>}
 */
async function tempLibrary() {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-assets-library-'));
    const root = path.join(dir, 'project');
    const home = path.join(dir, 'library');
    await writeFile(path.join(root, '..', 'logo.png'), PNG);
    const library = await openAssetsStore({ home });
    try {
        await library.add({ file: path.join(dir, 'logo.png'), name: 'branding-tag', tags: ['logo', 'sign'] });
    } finally {
        library.close();
    }
    return { root, home, dir };
}

test('the library of the assets answers by its words', async () => {
    const { root, home, dir } = await tempLibrary();
    try {
        const found = await lookInLibrary({
            config: { assets: { home } },
            root,
            vectors: ['assets/images/branding-tag.svg'],
        });
        assert.ok(found.found.length, 'the asset is found');
        assert.equal(found.found[0].name, 'branding-tag');
        assert.deepEqual(found.found[0].tags, ['logo', 'sign']);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('the asset of the library is not drawn again', async () => {
    const { root, home, dir } = await tempLibrary();
    try {
        const library = await lookInLibrary({
            config: { assets: { home } },
            root,
            vectors: ['assets/images/branding-tag.svg'],
        });
        const state = await inspectAssets(root, [], ['assets/images/branding-tag.svg'], library.found);
        // The asset is there already: it is prepared, not missing.
        assert.deepEqual(state.prepared, ['assets/images/branding-tag.svg']);
        assert.deepEqual(state.missing, []);
        assert.deepEqual(assetsToDraw(state), []);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('a graphic that is nowhere is still missing', async () => {
    const { root, home, dir } = await tempLibrary();
    try {
        const library = await lookInLibrary({
            config: { assets: { home } },
            root,
            vectors: ['assets/images/fresh.svg'],
        });
        const state = await inspectAssets(root, [], ['assets/images/fresh.svg'], library.found);
        assert.deepEqual(state.missing, ['assets/images/fresh.svg']);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('a library that is switched off is not asked', async () => {
    const { root, dir } = await tempLibrary();
    try {
        const found = await lookInLibrary({
            config: { assets: { enabled: false, home: null } },
            root,
            vectors: ['assets/images/branding-tag.svg'],
        });
        assert.deepEqual(found.found, []);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});
