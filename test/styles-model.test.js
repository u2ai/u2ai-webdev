/**
 * @file test/styles-model.test.js
 * @module test/styles-model
 * @purpose Tests of the two things that made the styles worse.
 *
 *   1. **Стили пишет старшая модель.** Вид работы решает, какой моделью идёт шаг: шаг со
 *      стилями — на `gpt-6.2-sol`, шаг со скриптом — на `gpt-6.1-terra`. Страница стоит
 *      дороже скрипта, и ошибка в ней видна сразу. Разметка — на младшую: она пишется по
 *      контракту имён, и контракт уже написан архитектором.
 *
 *   2. **Полировка начинается, когда работа кончена.** Раньше она начиналась после
 *      первого же написанного файла: роль писала `styles.scss` и тут же лишалась
 *      инструментов записи — а потом читала написанное и уже не могла ничего поправить.
 *
 * @depends node:test, node:assert, roles/index, config
 * @ai.tags test, models, ranks, styles, gate
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';

import { runRole, resolveRole } from '../src/roles/index.js';
import { defaults } from '../src/config.js';
import { toolAnswer, schemaAnswer } from './helpers/role-api.js';
import { gptHouseConfig } from './helpers/house.js';

/**
 * A client that answers the turns of a role, one after another.
 * @param {Array<object>} answers the answers, one per turn
 * @param {object[]} requests the list the requests go into
 * @returns {object}
 */
function clientFor(answers, requests) {
    let index = 0;
    return {
        responses: {
            async create(body) {
                requests.push(body);
                const at = index++;
                return answers[Math.min(at, answers.length - 1)];
            },
        },
    };
}

test('the styles are written by the senior model of the family', () => {
    const config = gptHouseConfig();
    // Стили — старшая модель: страница дороже скрипта.
    const styles = resolveRole('builder', config, { stage: 'write', kind: 'style', phase: 'work' });
    assert.equal(styles.model, 'openai/gpt-6.2-sol');
    // Разметка — младшая: она пишется по контракту имён, и контракт уже написан
    // архитектором. Старшая модель тут не нужна, а работа механическая.
    const markup = resolveRole('builder', config, { stage: 'write', kind: 'markup', phase: 'work' });
    assert.equal(markup.model, 'openai/gpt-6.1-terra');
    // Скрипт — младшая модель: он дешевле, а ошибка в нём не видна сразу.
    const code = resolveRole('builder', config, { stage: 'write', kind: 'code', phase: 'work' });
    assert.equal(code.model, 'openai/gpt-6.1-terra');
    // The polish of what is written is always the tail: младшая модель смотрит и говорит,
    // но не пишет заново.
    const polish = resolveRole('builder', config, { stage: 'write', kind: 'style', phase: 'polish' });
    assert.equal(polish.model, 'openai/gpt-6.1-terra');
});

test('the role keeps the tools of the write until every file of the step is written', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-gate-'));
    try {
        const requests = [];
        const client = clientFor([
            toolAnswer('write_ready', {}),
            toolAnswer('write_file', { path: 'a.scss', content: '.a{}' }),
            // The role reads what it has written — и инструменты записи у неё остаются.
            toolAnswer('read_file', { path: 'a.scss' }),
            toolAnswer('write_file', { path: 'b.scss', content: '.b{}' }),
            schemaAnswer('style', { summary: '', files: [], commands: [], notes: '' }),
        ], requests);

        await runRole({
            client,
            config: gptHouseConfig({ model: 'test-model' }),
            role: 'styler',
            input: 'Write the styles.',
            root,
            context: { step: { id: 's1', title: 'Styles', files: ['a.scss', 'b.scss'], criteria: [] } },
            requireFiles: true,
        });

        const writesOf = (request) => (request.tools ?? [])
            .map((tool) => tool.name)
            .filter((name) => ['write_file', 'replace_text', 'patch_file'].includes(name));

        // The turn of the gate has no tools of the write.
        assert.equal(writesOf(requests[0]).length, 0, 'the turn of the gate may not write');
        // The turn of the write has them.
        assert.ok(writesOf(requests[1]).length > 0, 'the turn of the write may write');
        // **The turn after the first file still has them**: работа не кончена.
        assert.ok(writesOf(requests[2]).length > 0, 'the turn after the first file may still write');
        assert.ok(writesOf(requests[3]).length > 0, 'the turn of the second file may write');
        // The polish comes when everything is written.
        assert.equal(writesOf(requests.at(-1)).length, 0, 'the polish may not write');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the model of the work stays senior while the role writes the files of the step', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-gate-model-'));
    try {
        const requests = [];
        const client = clientFor([
            toolAnswer('write_ready', {}),
            toolAnswer('write_file', { path: 'a.scss', content: '.a{}' }),
            toolAnswer('write_file', { path: 'b.scss', content: '.b{}' }),
            schemaAnswer('style', { summary: '', files: [], commands: [], notes: '' }),
        ], requests);

        await runRole({
            client,
            config: gptHouseConfig({ model: 'test-model' }),
            role: 'styler',
            input: 'Write the styles.',
            root,
            context: { step: { id: 's1', title: 'Styles', files: ['a.scss', 'b.scss'], criteria: [] } },
            requireFiles: true,
        });

        // Пока работа не кончена, модель остаётся старшей: стили пишет Sol.
        for (const request of requests.slice(0, 3)) {
            assert.equal(request.model, 'openai/gpt-6.2-sol', `the turn wrote on ${request.model}`);
        }
        // The polish is the tail.
        assert.equal(requests.at(-1).model, 'openai/gpt-6.1-terra');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
