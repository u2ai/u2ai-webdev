/**
 * @file test/effort-reach.test.js
 * @module test/effort-reach
 * @purpose Tests that the effort a role asks for really reaches the model.
 *
 *   The house had a silent failure here: `reasoning.stageEffort` asked for `xhigh` for
 *   every writing role, and `reasoning.kindEffort` **overrode** it — so `xhigh` was never
 *   enabled, anywhere, and the styles that had been written with it came out worse.
 *
 *   A value that stands in the config and does not affect anything is worse than no value
 *   at all: it looks like it works. These tests are here so that it cannot happen again
 *   silently.
 *
 * @depends node:test, node:assert, agent/pace, roles/index, config
 * @ai.tags test, effort, pace, models
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';

import { effortFor, kindEffortFor, stageEffortFor, lowerEffort } from '../src/agent/pace.js';
import { resolveRole } from '../src/roles/index.js';
import { createToolset } from '../src/agent/tools.js';
import { defaults } from '../src/config.js';

test('the effort a role asks for reaches the model', () => {
    const config = structuredClone(defaults);
    // The roles of the writing ask for `xhigh` — и усилие должно быть `xhigh`.
    for (const role of ['builder', 'coder', 'markup', 'styler', 'animator', 'architect']) {
        const asked = stageEffortFor({ config, role });
        assert.equal(asked, 'xhigh', `the role ${role} asks for xhigh`);
        const effective = resolveRole(role, config, { stage: role === 'architect' ? 'architect' : 'write' });
        assert.equal(effective.effort, 'xhigh', `the role ${role} works on xhigh`);
    }
});

test('the kind of the work may lower the effort, but never it', () => {
    const config = structuredClone(defaults);
    // Картинка — не код: вид работы понижает усилие.
    assert.equal(effortFor({ config, role: 'builder', kind: 'image' }), 'low');
    assert.equal(effortFor({ config, role: 'builder', kind: 'svg' }), 'medium');
    // Код и стили — работа мысли: вид работы не срезает просьбу роли.
    assert.equal(effortFor({ config, role: 'builder', kind: 'code' }), 'xhigh');
    assert.equal(effortFor({ config, role: 'builder', kind: 'style' }), 'xhigh');
});

test('the ceiling of the run holds the work under it', () => {
    const config = structuredClone(defaults);
    const low = structuredClone(config);
    low.reasoning.effort = 'medium';
    assert.equal(effortFor({ config: low, role: 'builder', kind: 'style' }), 'medium');
    assert.equal(effortFor({ config: low, role: 'builder', kind: 'code' }), 'medium');
    // The ceiling of the run is above the ask of the roles: иначе потолок — это приказ.
    const order = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    assert.ok(
        order.indexOf(config.reasoning.effort) >= order.indexOf('xhigh'),
        'the ceiling of the run is not below xhigh',
    );
});

test('the effort of the role wins over the kind of the work', () => {
    const config = structuredClone(defaults);
    // Роль просит `medium` — вид работы не поднимет её до `xhigh`.
    const own = structuredClone(config);
    own.roles.builder = { effort: 'medium' };
    assert.equal(effortFor({ config: own, role: 'builder', effort: 'medium', kind: 'code' }), 'medium');
    // И роль с своей просьбой отвечает на неё.
    const resolved = resolveRole('builder', own, { stage: 'write', kind: 'code' });
    assert.equal(resolved.effort, 'medium');
});

test('the table of the kinds is known and may be changed by the config', () => {
    const config = structuredClone(defaults);
    assert.equal(kindEffortFor({ config, kind: 'style' }), 'xhigh');
    assert.equal(kindEffortFor({ config, kind: 'image' }), 'low');
    assert.equal(kindEffortFor({ config, kind: 'nothing' }), null);
    // The profile of the config wins over the built-in one.
    const own = structuredClone(config);
    own.reasoning.kindEffort = { style: 'medium' };
    assert.equal(kindEffortFor({ config: own, kind: 'style' }), 'medium');
});

test('the lower of two efforts is the lower one', () => {
    assert.equal(lowerEffort('xhigh', 'high'), 'high');
    assert.equal(lowerEffort('high', 'xhigh'), 'high');
    assert.equal(lowerEffort('high', null), 'high');
    assert.equal(lowerEffort(null, null), null);
});

test('a patch with a wrong line number says where to look', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-patch-refusal-'));
    try {
        await writeFile(path.join(root, 'a.js'), 'const a = 1;\nconst b = 2;\n', 'utf8');
        const tools = createToolset({ root, config: { tools: {} } });
        // The model counted the lines of another file: the patch names a line that is
        // not there. The refusal must say **how to find the place** — иначе роль
        // остаётся с ошибкой и уходит переписывать файл целиком.
        await assert.rejects(
            () => tools.execute('patch_file', {
                path: 'a.js',
                edits: [{ startLine: 9, endLine: 9, text: 'const b = 22;' }],
            }),
            /find_line/,
        );
        // The file is untouched: a patch that names a line that is not there changes nothing.
        assert.equal(await readFile(path.join(root, 'a.js'), 'utf8'), 'const a = 1;\nconst b = 2;\n');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
