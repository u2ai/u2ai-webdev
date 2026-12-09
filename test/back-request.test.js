/**
 * @file test/back-request.test.js
 * @module test/back-request
 * @purpose The tests of the back request: the gate writes the file, the model sees less.
 *
 * @depends node:test, node:path, node:fs/promises, roles/index, roles/back-request
 * @ai.tags test, roles, back-request, tokens
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';

import { runRole } from '../src/roles/index.js';
import { backRequestOf, contentOf, regionOf, hunksOf } from '../src/roles/back-request.js';
import { defaults } from '../src/config.js';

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
 * A response with the text of a file: ответ узкого запроса.
 * @param {string} text the text of the file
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

/**
 * A client that answers the requests one by one.
 *
 * @param {object[]} answers the answers, one per request
 * @returns {{ client: object, requests: object[] }}
 */
function mockClient(answers) {
    const requests = [];
    let index = 0;
    return {
        requests,
        client: {
            responses: {
                async create(body) {
                    requests.push(body);
                    if (body?.schemaName === 'advice') {
                        return callsAnswer([{ name: 'advice', args: {
                            summary: 'The step is clear.',
                            points: [],
                            risks: [],
                            order: [],
                            notes: '',
                        } }]);
                    }
                    const answer = answers[Math.min(index, answers.length - 1)];
                    index += 1;
                    return answer;
                },
            },
        },
    };
}

test('the back request of the gate names the file and the task', () => {
    const wanted = backRequestOf({ path: 'index.html', prompt: 'The page of the project.' });
    assert.equal(wanted.wanted, true);
    assert.equal(wanted.path, 'index.html');
    assert.equal(wanted.prompt, 'The page of the project.');

    // Без промпта или без пути — это не просьба, а обычные ворота.
    assert.equal(backRequestOf({ path: 'index.html' }).wanted, false);
    assert.equal(backRequestOf({ prompt: 'The page.' }).wanted, false);
    assert.equal(backRequestOf({}).wanted, false);
    assert.equal(backRequestOf(null).wanted, false);

    // Оценка: как у ворот записи.
    assert.equal(backRequestOf({ path: 'a', prompt: 'b', outputTokens: 40_000 }).estimate, 40_000);
    assert.equal(backRequestOf({ path: 'a', prompt: 'b', outputTokens: -5 }).estimate, null);
});

test('the text of the file is taken from the answer, whatever the form of it', () => {
    // Обычный текст.
    assert.equal(contentOf({ text: '<h1>Привет</h1>' }), '<h1>Привет</h1>');
    // JSON с полем содержимого.
    assert.equal(contentOf({ text: '{"content": "<h1>Привет</h1>"}' }), '<h1>Привет</h1>');
    // Текст в ограждении — ограждение срезается, а проза нет.
    assert.equal(contentOf({ text: '```html\n<h1>Привет</h1>\n```' }), '<h1>Привет</h1>');
    // Пустой ответ — пустой текст.
    assert.equal(contentOf({ text: '   ' }), '');
    assert.equal(contentOf(null), '');
});

test('the gate writes the file the role asked for, and the role never sees its text', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-'));
    const { client, requests } = mockClient([
        // Роль просит: вот файл, вот что в нём должно быть.
        callsAnswer([{ name: 'write_ready', args: {
            path: 'index.html',
            prompt: 'The page of the project: the title and one paragraph.',
            purpose: 'markup',
        } }]),
        // Узкий запрос: модель пишет только этот файл.
        textAnswer('<h1>Привет</h1>\n<p>Мир</p>'),
        // Ответ роли: файл уже на диске.
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        const answer = await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Файл на диске — и это тот самый текст, что вернула модель.
        assert.equal(await readFile(path.join(root, 'index.html'), 'utf8'), '<h1>Привет</h1>\n<p>Мир</p>');
        assert.equal(answer.stopped, 'completed');

        // Узкий запрос ушёл отдельным запросом: он без инструментов и без схемы.
        const narrow = requests.find((request) => String(request?.instructions ?? '').includes('You write one file of a web project'));
        assert.ok(narrow, 'the narrow request was not made');
        assert.equal(narrow.tools, null);
        assert.equal(narrow.schema, null);
        // Он знает файл и то, что в нём должно быть.
        const input = JSON.stringify(narrow.input);
        assert.match(input, /index\.html/);
        assert.match(input, /The page of the project/);

        // **Текст готового файла не вернулся в контекст роли.** Это и есть экономия.
        const conversation = JSON.stringify(requests.filter((request) => request !== narrow));
        assert.ok(!conversation.includes('<p>Мир</p>'), 'the text of the file came back into the conversation of the role');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the window of the write goes with the back request, not after it', async () => {
    // **Порядок важен.** Окно записи должно быть в узком запросе — там, где пишется
    // текст файла. Раньше оно приходило в контекст роли следующим ходом, уже после
    // записи: правила приходили слишком поздно, и файл был написан без них.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-window-'));
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {
            path: 'src/styles.scss',
            prompt: 'The stylesheet of the project.',
        } }]),
        textAnswer('.a { color: red; }'),
        callsAnswer([{ name: 'code', args: {
            summary: 'The styles are written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Write the styles.',
            context: { step: { id: 's1', title: 'Styles', files: ['src/styles.scss'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Узкий запрос несёт окно записи: файл должен быть закончен, путь — точным.
        const narrow = requests.find((request) => String(request?.instructions ?? '').includes('You write one file of a web project'));
        assert.ok(narrow, 'the narrow request was not made');
        const window = String(narrow.instructions);
        assert.match(window, /The file is finished/, 'the window of the write did not go with the back request');
        assert.match(window, /Do not write outside the step/);
        assert.match(window, /Keep the style of the project/);

        // И ремесло вида файла: у таблицы стилей — свои правила.
        assert.match(window, /The cascade is held by the layers/);

        // **Правил инструментов там нет**: в узком запросе инструментов нет, и
        // упоминать `patch_file` — упоминать то, чего нет.
        assert.doesNotMatch(window, /patch_file/);
        assert.doesNotMatch(window, /batch/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the role that writes the file herself still gets the rules of the tools', async () => {
    // Вторая дорога: роль пишет сама, и тогда окно записи приходит в её ход — с
    // правилами инструментов, которых в обратном запросе нет и быть не может.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-window-2-'));
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {} }]),
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        const conversation = JSON.stringify(requests[1]?.input ?? []);
        assert.match(conversation, /patch_file/, 'the rules of the tools did not come to the role');
        assert.match(conversation, /batch/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the back request of the gate tells the role what happened', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-answer-'));
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {
            path: 'index.html',
            prompt: 'The page of the project.',
        } }]),
        textAnswer('<h1>Привет</h1>'),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Роль знает, что файл на диске: она не ищет файл, которого нет.
        const conversation = JSON.stringify(requests.map((request) => request?.input ?? []));
        assert.match(conversation, /is written/);
        assert.match(conversation, /index\.html/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('a refused back request does not lie: the file is not written and the role is told', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-refused-'));
    const { client } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {
            path: 'index.html',
            prompt: 'The page of the project.',
        } }]),
        // Модель ответила пустотой: файла нет.
        textAnswer('   '),
        // Роль пишет файл сама.
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Своими руками</h1>' } }]),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Файл на диске — но его написала роль сама, а не обратный запрос.
        assert.equal(await readFile(path.join(root, 'index.html'), 'utf8'), '<h1>Своими руками</h1>');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('a gate without a prompt opens the write as before', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-none-'));
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {} }]),
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        assert.equal(await readFile(path.join(root, 'index.html'), 'utf8'), '<h1>Привет</h1>');
        // Узкого запроса не было: ворота открылись как раньше.
        const narrow = requests.find((request) => String(request?.instructions ?? '').includes('You write one file of a web project'));
        assert.equal(narrow, undefined);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the write window is not held open: the turns that only read cost a read', async () => {
    // **Окно записи не держится открытым.** Раньше широкий потолок стоял с момента
    // ворот и до конца записи, и читающие ходы между ними стоили как запись. Теперь
    // потолок хода смотрит на то, что ход делает: читающий ход — урезанный.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-window-budget-'));
    const { client, requests } = mockClient([
        // Ворота: роль пишет сама, через write_file.
        callsAnswer([{ name: 'write_ready', args: {} }]),
        // Ход записи: инструмент записи на столе — потолок полный.
        callsAnswer([{ name: 'write_file', args: { path: 'index.html', content: '<h1>Привет</h1>' } }]),
        // Ответ роли: инструментов нет — ход только читает, и потолок урезанный.
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        const cap = requests[0]?.maxOutputTokens ?? 0;
        assert.ok(cap > 0, 'the request has no output cap');
        // Ход записи — полный: там пишется файл.
        const writeTurn = requests[1]?.maxOutputTokens ?? 0;
        assert.ok(writeTurn > cap, `the write turn is not wider than the read turn: ${writeTurn} <= ${cap}`);
        // Ход ответа — тоже полный: отчёт пишется в схему, а не в файл.
        const answerTurn = requests[2]?.maxOutputTokens ?? 0;
        assert.equal(answerTurn, writeTurn);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the place of the file that the house sends is the place, not the whole file', () => {
    const text = Array.from({ length: 40 }, (_, index) => `const line${index + 1} = ${index + 1};`).join('\n');

    // Весь файл влезает — он и есть кусок.
    const whole = regionOf(text);
    assert.equal(whole.whole, true);
    assert.equal(whole.from, 1);
    assert.equal(whole.to, 40);

    // Роль назвала строки — кусок это и есть, с окружением.
    const named = regionOf(text, { from: 10, to: 12, around: 2 });
    assert.equal(named.from, 8);
    assert.equal(named.to, 14);
    assert.equal(named.whole, false);

    // Файл не влезает в потолок — кусок это его начало, и дом говорит об этом.
    const big = regionOf(text, { budget: 128 });
    assert.equal(big.cut, true);
    assert.ok(big.lines.length < 40);
});

test('the hunks of the answer say which lines change', () => {
    // Один кусок с заголовком.
    const one = hunksOf('@@ 12-14 @@\nconst a = 1;\nconst b = 2;');
    assert.deepEqual(one, [{ from: 12, to: 14, text: 'const a = 1;\nconst b = 2;' }]);

    // Несколько кусков.
    const two = hunksOf('@@ 2-3 @@\nfirst\n@@ 9-9 @@\nsecond');
    assert.equal(two.length, 2);
    assert.equal(two[0].from, 2);
    assert.equal(two[1].to, 9);
    assert.equal(two[1].text, 'second');

    // Ответ без заголовков — это замена всего куска, который дом послал.
    const plain = hunksOf('just the text', { from: 5, to: 7 });
    assert.deepEqual(plain, [{ from: 5, to: 7, text: 'just the text' }]);
});

test('the back request of an existing file is a patch: the house sends the place and applies the answer', async () => {
    // **Настоящий патч.** Файл есть — дом шлёт модели место, а не файл, и вклеивает
    // ответ на место.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-patch-'));
    await writeFile(path.join(root, 'index.html'), [
        '<h1>Привет</h1>',
        '<p>Мир</p>',
        '<footer>Конец</footer>',
    ].join('\n'), 'utf8');
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {
            path: 'index.html',
            prompt: 'The page of the project: the title and one paragraph.',
        } }]),
        // Узкий запрос: модель отвечает куском — и говорит, какие строки меняет.
        textAnswer('@@ 1-1 @@\n<h1>Здравствуйте</h1>'),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Файл на диске — и изменён **только** первый заголовок.
        const written = await readFile(path.join(root, 'index.html'), 'utf8');
        assert.equal(written, '<h1>Здравствуйте</h1>\n<p>Мир</p>\n<footer>Конец</footer>');

        // Узкий запрос несёт кусок файла с номерами строк, а не файл целиком.
        const narrow = requests.find((request) => String(request?.instructions ?? '').includes('You change part of one file'));
        assert.ok(narrow, 'the narrow request of the patch was not made');
        const input = JSON.stringify(narrow.input);
        assert.match(input, /1\| <h1>Привет<\/h1>/);
        assert.match(input, /3\| <footer>Конец<\/footer>/);
        // И ответ — кусок, а не весь файл.
        assert.match(String(narrow.instructions), /@@ 12-18 @@/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the back request writes the file in a request of its own, with the budget of the write', async () => {    // Ворота — интент. Дом берёт его и шлёт **отдельный** запрос на запись, с
    // увеличенным потолком: ответ — это целый файл, и урезанного потолка ему мало.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-back-own-request-'));
    const { client, requests } = mockClient([
        callsAnswer([{ name: 'write_ready', args: {
            path: 'index.html',
            prompt: 'The page of the project.',
            outputTokens: 40_000,
        } }]),
        // Отдельный запрос на запись.
        textAnswer('<h1>Привет</h1>'),
        callsAnswer([{ name: 'code', args: {
            summary: 'The page is written.',
            files: [],
            commands: [],
            notes: '',
        } }]),
    ]);

    try {
        await runRole({
            client,
            config: structuredClone(defaults),
            role: 'builder',
            input: 'Make the page.',
            context: { step: { id: 'm1', title: 'Markup', files: ['index.html'], criteria: [] } },
            root,
            requireFiles: true,
        });

        // Запрос на запись — отдельный, и он шире хода роли.
        const write = requests.find((request) => String(request?.instructions ?? '').includes('You write one file of a web project'));
        assert.ok(write, 'the write request was not made');
        const roleTurn = requests.find((request) => String(request?.instructions ?? '').includes('You are the builder'));
        assert.ok(write.maxOutputTokens > roleTurn.maxOutputTokens,
            `the write request is not wider than the turn of the role: ${write.maxOutputTokens} <= ${roleTurn.maxOutputTokens}`);
        // И он несёт оценку модели — потолок посчитан по ней.
        assert.ok(write.maxOutputTokens > 0);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
