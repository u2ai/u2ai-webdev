/**
 * @file test/senior.test.js
 * @module test/senior
 * @purpose The tests of the dialogue with the senior: the role asks, the senior answers.
 *
 * @depends node:test, node:path, node:fs/promises, roles/index, agent/senior, agent/tool-specs
 * @ai.tags test, roles, advisor, senior
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, readFile } from 'node:fs/promises';

import { runRole, resolveRole } from '../src/roles/index.js';
import { askSenior, seniorInstructions } from '../src/agent/senior.js';
import { TOOL_SPECS, toolSpecs } from '../src/agent/tool-specs.js';
import { defaults } from '../src/config.js';
import { gptHouseConfig } from './helpers/house.js';

/**
 * A response with the calls of one turn.
 * @param {{ name: string, args: object }[]} calls the calls of the turn
 * @returns {object}
 */
function callsAnswer(calls) {
    return {
        id: 'resp_1',
        status: 'completed',
        model: 'test-model',
        output: calls.map((call, index) => ({
            type: 'function_call',
            call_id: `call_${index}_${call.name}`,
            name: call.name,
            arguments: JSON.stringify(call.args ?? {}),
        })),
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    };
}

/**
 * A response with the text of an answer.
 * @param {string} text the text
 * @returns {object}
 */
function textAnswer(text) {
    return {
        id: 'resp_text',
        status: 'completed',
        model: 'test-model',
        output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
        usage: { input_tokens: 12, output_tokens: 6, total_tokens: 18 },
    };
}

test('the tool of the senior is in the catalogue and has a switch of its own', () => {
    assert.ok(TOOL_SPECS.ask_senior, 'the tool of the senior is missing');
    assert.equal(TOOL_SPECS.ask_senior.configKey, 'ask_senior');
    assert.equal(defaults.tools.ask_senior, true);
    const specs = toolSpecs(defaults.tools, { names: ['ask_senior'] });
    assert.equal(specs.length, 1);
    assert.equal(specs[0].name, 'ask_senior');
    assert.deepEqual(specs[0].parameters.required, ['question']);
    // The switch turns the tool off.
    assert.equal(toolSpecs({ ask_senior: false }, { names: ['ask_senior'] }).length, 0);
});

test('the builder may ask the senior', () => {
    // The dialogue is the point: the junior that is stuck has someone to talk to.
    const specs = toolSpecs(defaults.tools, { names: ['ask_senior'], role: 'builder' });
    assert.equal(specs.length, 1);
});

test('the senior of the house is stronger than the role that asks it', () => {
    const config = gptHouseConfig();
    const senior = resolveRole('advisor', config, { stage: 'advisor', phase: 'work' });
    const builder = resolveRole('builder', config, { stage: 'write', phase: 'work' });
    // Разговор без разницы моделей — это разговор с самим собой.
    assert.notEqual(senior.model, builder.model);
    assert.equal(senior.effort, 'xhigh');
});

test('the question of the role reaches the senior, and the answer comes back', async () => {
    const asked = [];
    const client = {
        responses: {
            async create(body) {
                asked.push(body);
                return textAnswer('Use the grid of the architecture: 361px / 1fr / 157px.');
            },
        },
    };
    const answer = await askSenior({
        client,
        model: 'openai/gpt-6.2-sol',
        effort: 'xhigh',
        question: 'How do I lay out the three columns of the hero?',
        context: 'I tried a flex row and the panel overflows.',
        step: { id: 'styles', title: 'Styles', files: ['src/styles.scss'], criteria: ['the hero fits'] },
    });

    assert.equal(answer.ok, true);
    assert.match(answer.text, /361px/);
    // Вопрос и контекст ушли в запрос — и ничего лишнего.
    const body = asked[0];
    assert.match(String(body.instructions), /How do I lay out the three columns/);
    assert.match(String(body.instructions), /I tried a flex row/);
    assert.match(String(body.instructions), /the hero fits/);
    // Узкий запрос: без инструментов и без схемы.
    assert.equal(body.tools, null);
    assert.equal(body.schema, null);
    assert.equal(body.model, 'openai/gpt-6.2-sol');
});

test('an empty question is refused, and a silent senior says so', async () => {
    const empty = await askSenior({ client: { responses: { create: async () => textAnswer('x') } } });
    assert.equal(empty.ok, false);
    assert.match(empty.error, /empty/);

    const silent = await askSenior({
        client: { responses: { create: async () => textAnswer('   ') } },
        question: 'How do I do this?',
    });
    assert.equal(silent.ok, false);
    assert.match(silent.error, /nothing/);
});

test('the instructions of the senior say to answer the question and nothing else', () => {
    const text = seniorInstructions({
        question: 'How do I lay out the hero?',
        context: 'The flex row overflows.',
        step: { title: 'Styles', files: ['src/styles.scss'], criteria: ['the hero fits 1024x768'] },
    });
    assert.match(text, /Answer it/);
    assert.match(text, /How do I lay out the hero\?/);
    assert.match(text, /The flex row overflows/);
    assert.match(text, /src\/styles\.scss/);
    assert.match(text, /the hero fits 1024x768/);
});

test('the role asks the senior in the middle of the work, and the answer lands in the conversation', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-senior-'));
    const requests = [];
    let index = 0;
    const answers = [
        // Первый ход: ворота записи.
        callsAnswer([{ name: 'write_ready', args: {} }]),
        // Второй ход: роль застряла и спрашивает старшую.
        callsAnswer([{ name: 'ask_senior', args: {
            question: 'Which track does the panel take at 1024px?',
            context: 'The flex row overflows the frame.',
        } }]),
        // Третий ход: ответ старшей (отдельный запрос) — узкий, без инструментов.
        textAnswer('The panel takes the third track: 8px and 157px from the right.'),
        // Четвёртый ход: роль пишет файл.
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        // Пятый ход: ответ роли.
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ];
    const client = {
        responses: {
            async create(body) {
                requests.push(body);
                const answer = answers[Math.min(index, answers.length - 1)];
                index += 1;
                return answer;
            },
        },
    };

    try {
        await runRole({
            client,
            config: gptHouseConfig(),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Файл написан — роль спросила старшую и послушала её.
        assert.equal(await readFile(path.join(root, 'index.html'), 'utf8'), '<h1>Привет</h1>');

        // Вопрос ушёл старшей **отдельным** запросом: отдельная модель, отдельный ход.
        const senior = requests.find((request) => String(request?.instructions ?? '').includes('You are the senior of the house'));
        assert.ok(senior, 'the senior was not asked');
        assert.equal(senior.model, 'openai/gpt-6.2-sol');
        assert.match(String(senior.instructions), /Which track does the panel take/);

        // Ответ старшей вернулся в разговор роли.
        const conversation = JSON.stringify(requests.map((request) => request?.input ?? []));
        assert.match(conversation, /third track/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the talk with the senior is available before the write gate', async () => {
    // Роль, что застряла при осмотре, — именно та роль, которой надо спросить.
    // Разговор со старшей не пишет ничего, значит, ворота записи его не касаются.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-senior-gate-'));
    const requests = [];
    let index = 0;
    const answers = [
        // Первый ход: роль спрашивает старшую, ещё не открыв ворота.
        callsAnswer([{ name: 'ask_senior', args: { question: 'Which names does the markup use?' } }]),
        textAnswer('The names of the architecture: .page, .hero, .rail.'),
        callsAnswer([{ name: 'write_ready', args: {} }]),
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ];
    const client = {
        responses: {
            async create(body) {
                requests.push(body);
                const answer = answers[Math.min(index, answers.length - 1)];
                index += 1;
                return answer;
            },
        },
    };

    try {
        await runRole({
            client,
            config: gptHouseConfig(),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Разговор состоялся **до** ворот: его видно в первом запросе роли.
        const first = JSON.stringify(requests[0]?.input ?? []);
        assert.match(first, /names of the architecture/);
        // И инструмент был на столе: ворота его не отняли.
        assert.ok(requests[0]?.tools?.some((tool) => tool?.name === 'ask_senior'));
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the talk with the senior is limited: a role does not ask without end', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-senior-limit-'));
    const requests = [];
    let index = 0;
    const askSenior = () => callsAnswer([{ name: 'ask_senior', args: { question: 'And now?' } }]);
    const answers = [
        askSenior(),
        textAnswer('One.'),
        askSenior(),
        textAnswer('Two.'),
        askSenior(),
        textAnswer('Three.'),
        askSenior(),
        callsAnswer([{ name: 'write_ready', args: {} }]),
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ];
    const client = {
        responses: {
            async create(body) {
                requests.push(body);
                const answer = answers[Math.min(index, answers.length - 1)];
                index += 1;
                return answer;
            },
        },
    };

    try {
        await runRole({
            client,
            config: gptHouseConfig(),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Старшую спросили **дважды**, а не четыре: третий раз — отказ.
        const senior = requests.filter((request) => String(request?.instructions ?? '').includes('You are the senior of the house'));
        assert.equal(senior.length, 2);
        // И роль знает, что лимит исчерпан.
        const conversation = JSON.stringify(requests.map((request) => request?.input ?? []));
        assert.match(conversation, /already talked to the senior/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
