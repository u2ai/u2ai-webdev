/**
 * @file test/placement.test.js
 * @module test/placement
 * @purpose Tests of the placement of the assets: the house puts them on their places.
 *
 *   Проблема, которую это решает, выросла из прогона `P3RE`: роль `artist` получила в
 *   своём шаге файлы **склада** (`assets/import/award-badge.png`), и вектор лёг рядом с
 *   вырезкой. Разметка ссылалась на склад, потому что там была свежая версия, — и
 *   страница показывала не то место.
 *
 *   Раскладка — работа дома: дом знает, где склад и где место.
 *
 * @depends node:test, node:assert, stages/placement
 * @ai.tags test, assets, placement, paths
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

import { placeOf, placeAssets, rewriteMarkup, ASSET_SUBDIR } from '../src/stages/placement.js';

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

test('the place of a picture is under the images directory', () => {
    const picture = { name: 'award-badge', file: 'assets/import/award-badge.png' };
    assert.equal(placeOf(picture, { assetsDir: 'assets' }), 'assets/images/award-badge.png');
    assert.equal(placeOf(picture, { assetsDir: 'assets', subdir: '' }), 'assets/award-badge.png');
    assert.equal(ASSET_SUBDIR, 'images');
    // The extension of the source is kept: a vector stays a vector.
    const vector = { name: 'badge', file: 'assets/import/badge.svg' };
    assert.equal(placeOf(vector, { assetsDir: 'assets' }), 'assets/images/badge.svg');
    // Nothing to place — no place.
    assert.equal(placeOf({}, { assetsDir: 'assets' }), '');
});

test('the house puts the pictures on their places', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-place-'));
    try {
        await mkdir(path.join(root, 'assets', 'import'), { recursive: true });
        await writeFile(path.join(root, 'assets', 'import', 'badge.png'), PNG);

        const result = await placeAssets({
            root,
            pictures: [{ name: 'badge', file: 'assets/import/badge.png' }],
            settings: { assetsDir: 'assets' },
        });
        assert.equal(result.placed.length, 1);
        assert.equal(result.placed[0].file, 'assets/images/badge.png');
        // The file is really on its place.
        const there = await readFile(path.join(root, 'assets', 'images', 'badge.png'));
        assert.equal(there.length, PNG.length);
        // The stock stays: по нему видно, что было вырезано из референса.
        const stock = await readFile(path.join(root, 'assets', 'import', 'badge.png'));
        assert.equal(stock.length, PNG.length);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('a picture that is already on its place is not touched', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-place-'));
    try {
        await mkdir(path.join(root, 'assets', 'import'), { recursive: true });
        await mkdir(path.join(root, 'assets', 'images'), { recursive: true });
        await writeFile(path.join(root, 'assets', 'import', 'badge.png'), PNG);
        await writeFile(path.join(root, 'assets', 'images', 'badge.png'), Buffer.from('ready'));

        const result = await placeAssets({
            root,
            pictures: [{ name: 'badge', file: 'assets/import/badge.png' }],
            settings: { assetsDir: 'assets' },
        });
        assert.equal(result.placed.length, 0);
        assert.equal(result.skipped.length, 1);
        // The ready file is untouched: второй раз класть готовое — значит рисковать им.
        const there = await readFile(path.join(root, 'assets', 'images', 'badge.png'), 'utf8');
        assert.equal(there, 'ready');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the links of the markup are rewritten from the stock to the place', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-place-'));
    try {
        await writeFile(
            path.join(root, 'index.html'),
            '<img src="./assets/import/badge.svg" /><img src="./assets/import/piece.png" />',
        );
        const result = await rewriteMarkup({
            root,
            files: ['index.html'],
            mapping: [
                { from: 'assets/import/badge.svg', to: 'assets/images/badge.svg' },
                { from: 'assets/import/piece.png', to: 'assets/images/piece.png' },
            ],
        });
        assert.deepEqual(result.changed, ['index.html']);
        const text = await readFile(path.join(root, 'index.html'), 'utf8');
        assert.ok(text.includes('./assets/images/badge.svg'));
        assert.ok(text.includes('./assets/images/piece.png'));
        assert.ok(!text.includes('import/'), 'the stock is still in the markup');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the markup without a link to the stock is not touched', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-place-'));
    try {
        await writeFile(path.join(root, 'index.html'), '<img src="./assets/images/badge.svg" />');
        const result = await rewriteMarkup({
            root,
            files: ['index.html'],
            mapping: [{ from: 'assets/import/badge.svg', to: 'assets/images/badge.svg' }],
        });
        assert.deepEqual(result.changed, []);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
