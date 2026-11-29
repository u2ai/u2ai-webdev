/**
 * @file test/assets-inspect.test.js
 * @module test/assets-inspect
 * @purpose Tests of the look before the drawing.
 *
 *   The stage of the graphics used to choose the model of the work **before** the role
 *   looked at the project. Now the look comes first: the junior model sees what is already
 *   there, and the senior model is called only for what is really missing.
 *
 * @depends node:test, node:assert, stages/assets-inspect, stages/graphics
 * @ai.tags test, graphics, assets, model
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';

import { inspectAssets, assetsToDraw, assetInspection } from '../src/stages/assets-inspect.js';

const PICTURES = [
    { name: 'branding-tag', file: 'assets/import/branding-tag.png', kind: 'picture' },
    { name: 'chess-piece', file: 'assets/import/chess-piece.png', kind: 'picture' },
];

test('the look tells what is drawn, what is cut out, and what is missing', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-assets-inspect-'));
    try {
        await mkdir(path.join(root, 'assets', 'images'), { recursive: true });
        // One graphic is already drawn.
        await writeFile(path.join(root, 'assets', 'images', 'done.svg'), '<svg/>', 'utf8');
        const state = await inspectAssets(root, PICTURES, [
            'assets/images/done.svg',
            'assets/images/branding-tag.svg',
            'assets/images/fresh.svg',
        ]);
        assert.deepEqual(state.drawn, ['assets/images/done.svg']);
        // The cut-out of the reference IS the asset: рисовать поверх него — хуже.
        assert.deepEqual(state.prepared, ['assets/images/branding-tag.svg']);
        assert.deepEqual(state.missing, ['assets/images/fresh.svg']);
        // Only the missing one is to be drawn.
        assert.deepEqual(assetsToDraw(state), ['assets/images/fresh.svg']);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the cut-out is found by its name, with and without the number of the crop', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-assets-inspect-'));
    try {
        const state = await inspectAssets(root, [
            { name: 'branding-tag', file: 'assets/import/16-asset-branding-tag.png' },
        ], ['assets/images/branding-tag.svg']);
        assert.deepEqual(state.prepared, ['assets/images/branding-tag.svg']);
        assert.deepEqual(state.missing, []);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the text of the look says what is to be drawn, and what is not', () => {
    const text = assetInspection({
        drawn: ['assets/images/done.svg'],
        prepared: ['assets/images/branding-tag.svg'],
        missing: ['assets/images/fresh.svg'],
    });
    assert.match(text, /Already drawn/);
    assert.match(text, /assets\/images\/done\.svg/);
    assert.match(text, /Cut out of the reference/);
    assert.match(text, /Do not draw over them/);
    assert.match(text, /To draw: assets\/images\/fresh\.svg/);
    // The look of an empty project says so, and does not pretend.
    const empty = assetInspection({});
    assert.match(empty, /No graphic of this step is drawn yet/);
    assert.match(empty, /Nothing of this step has to be drawn/);
});

test('the look is made by the junior model, and the drawing by the senior one', async () => {
    const { resolveRole } = await import('../src/roles/index.js');
    const { defaults } = await import('../src/config.js');
    const config = structuredClone(defaults);

    // Осмотр — всегда хвост семейства: платить старшей модели за осмотр — расточительство.
    // Вид работы не может её поднять: у осмотра нет вида работы.
    const looked = resolveRole('inspector', config, { stage: 'graphics', phase: 'work' });
    assert.equal(looked.model, 'openai/gpt-6.1-terra');
    const lookedByKind = resolveRole('inspector', config, { stage: 'graphics', kind: 'svg', phase: 'work' });
    assert.equal(lookedByKind.model, 'openai/gpt-6.1-terra', 'the kind may not lift the look');

    // Рисунок — старшая модель: векторная графика это геометрия и буквы.
    const drawn = resolveRole('artist', config, { stage: 'graphics', kind: 'svg', phase: 'work' });
    assert.equal(drawn.model, 'openai/gpt-6.2-sol');
    // Раскладка картинок — младшая: это перенос файлов, а не рисунок.
    const placed = resolveRole('artist', config, { stage: 'graphics', kind: 'image', phase: 'work' });
    assert.equal(placed.model, 'openai/gpt-6.1-terra');
});

test('the inspector only reads: it has no tool of writing', async () => {
    const { ROLES } = await import('../src/roles/index.js');
    for (const tool of ROLES.inspector.tools) {
        assert.ok(
            !['write_file', 'replace_text', 'patch_file', 'delete_file', 'make_dir',
                'copy_path', 'batch', 'run_command', 'run_script', 'code_mode']
                .includes(tool),
            `the inspector must not have ${tool}`,
        );
    }
});
