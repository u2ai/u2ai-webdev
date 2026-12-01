/**
 * @file test/process.test.js
 * @module test/process
 * @purpose The tests of the process management: the plan on the disk, the progress, the
 *          pause, the continuation and the background jobs.
 * @depends node:test, node:path, node:fs/promises, agent/work-plan, stages/index, pipeline,
 *          jobs/manager
 * @ai.tags test, process, progress, jobs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';

import {
    createProgress,
    syncProgress,
    recordStep,
    applyFromStep,
    applyPlanUpdate,
    parsePlanUpdate,
    resolveResumeStep,
    briefProgress,
    isOpenProgress,
    writeProgress,
    readProgress,
} from '../src/agent/work-plan.js';
import { STAGES, STAGE_NAMES, stageByName, stageOrder, enabledStages, stageDependencies, resumeStageName } from '../src/stages/index.js';
import { MIN_TURN_TIMEOUT_MS } from '../src/config/constants.js';
import { runPipeline, resumePipeline, pipelineFiles, NON_FATAL_STAGE_NAMES } from '../src/pipeline.js';
import { createJobManager, jobId } from '../src/jobs/manager.js';

const CONFIG = { output: { work: './.tmp' }, stages: {} };

test('a stage with a step skipped by the operator does not stop the run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-operator-skip-'));
    const order = [];
    const stages = [
        {
            name: 'coding',
            title: 'Coding',
            dependsOn: [],
            // The operator skipped the step of the stage: the stage is partial, not failed.
            run: async () => {
                order.push('coding');
                return {
                    ok: false,
                    partial: true,
                    steps: [{ stage: 'coding', ok: false, skipped: true, summary: 'Skipped by the operator.' }],
                };
            },
        },
        {
            name: 'styling',
            title: 'Styling',
            dependsOn: ['coding'],
            run: async () => { order.push('styling'); return { ok: true }; },
        },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-skip',
        stages,
    });

    // The run went on to the next stage: the skip of a step is not a failure.
    assert.deepEqual(order, ['coding', 'styling']);
    assert.equal(result.status, 'partial');
    assert.equal(result.stages.find((item) => item.name === 'coding').status, 'partial');
});

test('the progress of a run holds the record of every stage', () => {
    const progress = createProgress({
        id: 'run-1',
        task: 'Make a landing.',
        stages: [{ name: 'plan' }, { name: 'code' }],
    });
    assert.equal(progress.stages.length, 2);
    assert.equal(progress.stages[0].status, 'pending');
    assert.equal(progress.stage, null);
    assert.ok(isOpenProgress(progress));
});

test('a finished stage moves the cursor, a failed one does not', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'plan' }, { name: 'code' }] });
    progress = recordStep(progress, { stage: 'plan', status: 'completed', report: 'ok' });
    assert.equal(progress.cursor, 1);
    assert.equal(progress.stages[0].status, 'completed');
    assert.equal(progress.stage, 'plan');

    progress = recordStep(progress, { stage: 'code', status: 'failed', report: 'boom' });
    assert.equal(progress.cursor, 1);
    assert.equal(progress.status, 'failed');
    assert.equal(progress.stages[1].status, 'failed');
});

test('a stage that failed without stopping the run leaves the run partial', () => {
    // В прогоне `P7RE` стадия `graphics` не остановила прогон, а прогресс называл его
    // `failed` — и `isOpenProgress` считал прогон закрытым, хотя дальше было что делать.
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'graphics' }, { name: 'write' }] });
    progress = recordStep(progress, { stage: 'graphics', status: 'failed', report: 'boom', continues: true });
    assert.equal(progress.status, 'partial');
    assert.equal(progress.stages[0].status, 'failed');
    // Дальше есть что делать: прогон открыт.
    assert.ok(isOpenProgress(progress));
});

test('a run that reached the end with a partial stage is closed', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'write' }] });
    progress = recordStep(progress, { stage: 'write', status: 'partial', continues: true });
    assert.equal(progress.status, 'partial');
    assert.equal(isOpenProgress(progress), false);
});

test('a stage that failed and stopped the run leaves the run failed', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'write' }] });
    progress = recordStep(progress, { stage: 'write', status: 'failed', report: 'boom' });
    assert.equal(progress.status, 'failed');
    assert.equal(isOpenProgress(progress), false);
});

test('the progress keeps the done stages when the list changes', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'plan' }] });
    progress = recordStep(progress, { stage: 'plan', status: 'completed' });
    const next = syncProgress(progress, [{ name: 'plan' }, { name: 'code' }]);
    assert.equal(next.stages[0].status, 'completed');
    assert.equal(next.stages[1].status, 'pending');
    assert.equal(next.stages[1].index, 2);
});

test('the stages may be opened again from a point', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'a' }, { name: 'b' }] });
    progress = recordStep(progress, { stage: 'a', status: 'completed' });
    progress = recordStep(progress, { stage: 'b', status: 'completed' });
    const reopened = applyFromStep(progress, 1);
    assert.equal(reopened.stages[0].status, 'completed');
    assert.equal(reopened.stages[1].status, 'pending');
});

test('the update of the plan is read out of the report of a stage', () => {
    const update = parsePlanUpdate([
        'The work is done.',
        '```plan-update',
        JSON.stringify({
            note: 'One more file.',
            addSteps: [{ title: 'Add the favicon', role: 'editor' }],
            revise: [{ id: 'code-1', title: 'Write the code with the favicon' }],
        }),
        '```',
    ].join('\n'));
    assert.equal(update.note, 'One more file.');
    assert.equal(update.addSteps.length, 1);
    assert.equal(update.revise[0].id, 'code-1');
    assert.equal(parsePlanUpdate('nothing here'), null);
    assert.equal(parsePlanUpdate('```plan-update\nnot json\n```'), null);
});

test('the update of the plan revises the pending steps and adds the new ones', () => {
    const plan = {
        steps: [
            { id: 'a', title: 'One', role: 'coder', files: [] },
            { id: 'b', title: 'Two', role: 'coder', files: [] },
        ],
    };
    const { plan: next, note } = applyPlanUpdate(plan, {
        note: 'More.',
        revise: [{ id: 'b', title: 'Two, revised' }],
        addSteps: [{ title: 'Three', role: 'editor' }],
    }, { done: ['a'] });
    assert.equal(note, 'More.');
    assert.equal(next.steps[1].title, 'Two, revised');
    assert.equal(next.steps.length, 3);
    assert.equal(next.steps[2].title, 'Three');
    assert.ok(next.steps[2].id);
});

test('a done step is not revised by an update', () => {
    const plan = { steps: [{ id: 'a', title: 'One' }] };
    const { plan: next } = applyPlanUpdate(plan, { revise: [{ id: 'a', title: 'Changed' }] }, { done: ['a'] });
    assert.equal(next.steps[0].title, 'One');
});

test('the point of the continuation is found by the number or by the id', () => {
    const plan = { steps: [{ id: 'markup-1' }, { id: 'code-1' }] };
    assert.equal(resolveResumeStep(plan, '2'), 1);
    assert.equal(resolveResumeStep(plan, 'markup-1'), 0);
    assert.equal(resolveResumeStep(plan, 'code-1'), 1);
    assert.equal(resolveResumeStep(plan, 'nowhere'), -1);
    assert.equal(resolveResumeStep(plan, '9'), -1);
});

test('the progress of a run is written to the disk and read back', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-progress-'));
    const progress = createProgress({ id: 'run-1', task: 'Make a landing.', stages: [{ name: 'plan' }] });
    await writeProgress(root, CONFIG, 'run-1', progress);
    const back = await readProgress(root, CONFIG, 'run-1');
    assert.equal(back.task, 'Make a landing.');
    assert.ok(back.updatedAt);
    assert.equal(await readProgress(root, CONFIG, 'run-2'), null);
});

test('the short report of the progress names the stages', () => {
    let progress = createProgress({ id: 'run-1', stages: [{ name: 'plan' }] });
    progress = recordStep(progress, { stage: 'plan', status: 'completed' });
    const text = briefProgress(progress);
    assert.match(text, /plan/);
    assert.match(text, /completed/);
});

test('the registry of the stages knows the order and the dependencies', () => {
    assert.ok(STAGE_NAMES.includes('plan'));
    assert.ok(STAGE_NAMES.includes('learn'));
    assert.equal(stageByName('plan').name, 'plan');
    assert.equal(stageByName('nowhere'), null);
    assert.deepEqual(stageDependencies('write'), ['graphics']);
    assert.deepEqual(stageDependencies('nowhere'), []);

    const order = stageOrder([...STAGES]);
    assert.equal(order.warnings.length, 0);
    // Стадия письма одна, и она стоит после графики и до сборки.
    assert.ok(order.stages.findIndex((stage) => stage.name === 'write')
        < order.stages.findIndex((stage) => stage.name === 'build'));

    // The graphics come before the writing: the artist draws and cuts first, and the
    // writing links the pictures by the names the context gives.
    assert.deepEqual(stageDependencies('graphics'), ['setup']);
    assert.ok(order.stages.findIndex((stage) => stage.name === 'graphics')
        < order.stages.findIndex((stage) => stage.name === 'write'));
    assert.ok(order.stages.findIndex((stage) => stage.name === 'plan')
        < order.stages.findIndex((stage) => stage.name === 'architect'));

    // The survey comes before the plan: the project is read before it is planned.
    assert.deepEqual(stageDependencies('scan'), ['collect']);
    assert.ok(order.stages.findIndex((stage) => stage.name === 'collect')
        < order.stages.findIndex((stage) => stage.name === 'scan'));
    assert.ok(order.stages.findIndex((stage) => stage.name === 'scan')
        < order.stages.findIndex((stage) => stage.name === 'plan'));

    // **Каждая стадия ждёт только живую стадию.** Имя, которого нет в реестре, — это
    // опечатка, и раньше она считалась выполненной зависимостью: сборка и взгляд на
    // страницу вставали раньше письма, и прогон смотрел на пустую страницу.
    const names = new Set(STAGE_NAMES);
    for (const stage of STAGES) {
        for (const name of stage.dependsOn ?? []) {
            assert.ok(names.has(name), `стадия ${stage.name} ждёт несуществующей «${name}»`);
        }
    }
});

test('a stage that waits for a stage that does not exist says so', () => {
    // Опечатка в реестре не должна проходить молча: стадия, что ждёт несуществующей
    // стадии, встаёт после всех живых и говорит об этом.
    const broken = [
        { name: 'first', dependsOn: [] },
        { name: 'second', dependsOn: ['nowhere'] },
    ];
    const { stages, warnings } = stageOrder(broken);
    assert.equal(stages.length, 2);
    assert.ok(warnings.some((item) => /nowhere/.test(item)), warnings.join(' | '));
    assert.ok(warnings.some((item) => /несуществующ/.test(item)), warnings.join(' | '));
    // The stage that waits for the missing one does not go first.
    assert.equal(stages[stages.length - 1].name, 'second');
});

test('the names of the non-fatal stages are the names of the live stages', () => {
    // `NON_FATAL_STAGES` перечисляет стадии, что не останавливают прогон. Раньше там
    // стояли мёртвые имена (`pictures`, `vector`, `assets`), а живой стадии `graphics` не
    // было вовсе: провал графики ронял весь прогон.
    const names = new Set(STAGE_NAMES);
    for (const name of NON_FATAL_STAGE_NAMES) {
        assert.ok(names.has(name), `стадия «${name}» не существует, а прогон считает её несмертельной`);
    }
    // The graphics are not the page: their failure does not stop the run.
    assert.ok(NON_FATAL_STAGE_NAMES.has('graphics'), 'the graphics must not stop the run');
    // The page itself does stop it.
    for (const name of ['write', 'build', 'plan']) {
        assert.equal(NON_FATAL_STAGE_NAMES.has(name), false, `${name} останавливает прогон`);
    }
});

test('a stage that is switched off is not in the list', () => {
    const { stages, warnings } = enabledStages({ stages: { review: { enabled: false } } });
    assert.equal(warnings.length, 0);
    assert.ok(!stages.some((stage) => stage.name === 'review'));

    const asked = enabledStages({}, ['plan', 'nowhere']);
    assert.equal(asked.stages.length, 1);
    assert.ok(asked.warnings.some((item) => /nowhere/.test(item)));
});

test('the stage of the continuation is the first one that is not done', () => {
    const progress = createProgress({ id: 'run-1', stages: [{ name: 'plan' }, { name: 'code' }] });
    let next = recordStep(progress, { stage: 'plan', status: 'completed' });
    assert.equal(resumeStageName(next, [{ name: 'plan' }, { name: 'code' }]), 'code');
    next = recordStep(next, { stage: 'code', status: 'completed' });
    assert.equal(resumeStageName(next, [{ name: 'plan' }, { name: 'code' }]), null);
});

/**
 * A stage that does nothing but says what it did.
 * @param {string} name
 * @param {object} [result]
 * @returns {object}
 */
function fakeStage(name, result = {}) {
    return {
        name,
        title: name,
        dependsOn: [],
        run: async () => ({ ok: true, warnings: [], ...result }),
    };
}

test('the pipeline runs the stages in order and writes the progress', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-pipeline-'));
    const order = [];
    const stages = [
        { name: 'first', title: 'First', dependsOn: [], run: async () => { order.push('first'); return { ok: true }; } },
        { name: 'second', title: 'Second', dependsOn: ['first'], run: async () => { order.push('second'); return { ok: true, text: 'done' }; } },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    assert.deepEqual(order, ['first', 'second']);
    assert.equal(result.stages.length, 2);
    assert.match(result.file, /progress\.json$/);

    const progress = JSON.parse(await readFile(result.file, 'utf8'));
    assert.equal(progress.status, 'completed');
    assert.equal(progress.stages[0].status, 'completed');
});

test('the pipeline tells the stages which stages have started', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-pipeline-stages-'));
    const seen = [];
    const stage = (name, dependsOn) => ({
        name,
        title: name,
        dependsOn,
        run: async ({ runContext }) => {
            seen.push([...runContext.startedStages]);
            return { ok: true };
        },
    });
    const stages = [stage('markup', []), stage('coding', ['markup']), stage('styling', ['coding'])];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-stages',
        stages,
    });

    assert.equal(result.status, 'completed');
    assert.deepEqual(seen[0], ['markup']);
    assert.deepEqual(seen[1], ['markup', 'coding']);
    assert.deepEqual(seen[2], ['markup', 'coding', 'styling']);
});

test('the live project URL is attached to the browser MCP before coding roles run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-browser-url-'));
    await writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const server = createServer((request, response) => {
        if (request.method === 'POST') {
            let body = '';
            request.on('data', (chunk) => { body += chunk; });
            request.on('end', () => {
                const message = JSON.parse(body || '{}');
                const result = message.method === 'initialize'
                    ? { protocolVersion: '2025-06-18' }
                    : message.method === 'tools/list' ? { tools: [] } : {};
                response.writeHead(200, { 'Content-Type': 'application/json' });
                response.end(JSON.stringify({ jsonrpc: '2.0', id: message.id ?? null, result }));
            });
            return;
        }
        response.writeHead(200, { 'Content-Type': 'text/html' });
        response.end('<html><body>test</body></html>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/`;
    const stages = [
        { name: 'setup', title: 'Setup', dependsOn: [], run: async () => ({ ok: true }) },
        {
            name: 'write',
            title: 'Write',
            dependsOn: ['setup'],
            run: async ({ runContext }) => {
                assert.equal(runContext.browserUrl, url);
                return { ok: true };
            },
        },
    ];
    try {
        const result = await runPipeline({
            client: { responses: { create: async () => ({ output: [] }) } },
            config: {
                ...CONFIG,
                browser: { devtools: 'off', url },
                mcp: { servers: [{ name: 'chrome-devtools', url: url.replace(/\/$/, '/mcp') }] },
            },
            root,
            task: 'Inspect the project page.',
            runId: 'run-browser-url',
            stages,
            env: { PATH: '' },
        });

        assert.equal(result.status, 'completed');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('the stages that do the steps of the plan go in the order of the plan', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-plan-order-'));
    const order = [];
    const plan = {
        summary: 'A landing.',
        steps: [
            { id: 'markup-1', title: 'Markup', role: 'markup', dependsOn: [], files: ['index.html'] },
            { id: 'icons-1', title: 'Icons', role: 'iconifier', dependsOn: ['markup-1'], files: ['src/assets/icons/'] },
            { id: 'styles-1', title: 'Styles', role: 'styler', dependsOn: ['icons-1'], files: ['src/styles/main.scss'] },
        ],
    };
    const stages = [
        {
            name: 'plan',
            title: 'Plan',
            dependsOn: [],
            run: async () => ({ ok: true, plan }),
            apply: (ctx, result) => { ctx.plan = result.plan; },
        },
        { name: 'write', title: 'Write', dependsOn: [], run: async () => { order.push('write'); return { ok: true }; } },
        { name: 'iconify', title: 'Icons', dependsOn: [], run: async () => { order.push('iconify'); return { ok: true }; } },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    // Стадия письма одна, и иконки кладутся в разметку, которую уже написали.
    assert.equal(result.status, 'completed');
    assert.deepEqual(order, ['write', 'iconify']);
});

test('the pipeline pauses on the border of a stage and may continue', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-pause-'));
    const done = [];
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { done.push('one'); return { ok: true }; } },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => { done.push('two'); return { ok: true }; } },
    ];

    const paused = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        stopAfter: 'one',
    });

    assert.equal(paused.status, 'paused');
    assert.deepEqual(done, ['one']);
    assert.equal(paused.progress.stages[0].status, 'completed');
    assert.equal(paused.progress.stages[1].status, 'pending');

    const continued = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(continued.status, 'completed');
    assert.deepEqual(done, ['one', 'two']);
    assert.equal(continued.stages[0].status, 'skipped');
});

test('the pipeline records an operator stage skip without marking it completed', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-stage-skip-'));
    const ran = [];
    const input = {
        interactive: true,
        setLocation() {},
        takePendingSkips({ namedOnly = false } = {}) { return namedOnly ? [{ target: 'two' }] : []; },
        takeSteering() { return []; },
        shouldQuit() { return false; },
    };
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { ran.push('one'); return { ok: true }; } },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => { ran.push('two'); return { ok: true }; } },
        { name: 'three', title: 'Three', dependsOn: ['two'], run: async () => { ran.push('three'); return { ok: true }; } },
    ];
    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Test skips.',
        runId: 'run-skip',
        stages,
        input,
    });
    assert.deepEqual(ran, ['one', 'three']);
    assert.equal(result.progress.stages.find((stage) => stage.name === 'two').status, 'skipped');
    assert.equal(result.status, 'partial');
});

test('a failed graphics stage does not claim completion and does not stop the run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-optional-graphics-'));
    const order = [];
    const stages = [
        { name: 'write', title: 'Write', dependsOn: [], run: async () => { order.push('write'); return { ok: true }; } },
        { name: 'graphics', title: 'Graphics', dependsOn: ['write'], run: async () => { order.push('graphics'); throw new Error('local SVG validation failed'); } },
        { name: 'iconify', title: 'Icons', dependsOn: ['graphics'], run: async () => { order.push('iconify'); return { ok: true }; } },
    ];
    const result = await runPipeline({
        client: { responses: { async create() { return { output: [] }; } } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-optional-graphics',
        stages,
    });
    // Графика — не страница: провал стадии не отменяет страницу, прогон идёт дальше, а
    // ревью говорит, чего не хватает. Стадия не притворяется сделанной.
    assert.equal(result.status, 'partial');
    assert.deepEqual(order, ['write', 'graphics', 'iconify']);
    assert.equal(result.progress.stages[1].status, 'failed');
});

test('an aborted vector stage pauses the run instead of failing it', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-aborted-vector-'));
    const controller = new AbortController();
    const stages = [
        { name: 'coding', title: 'Code', dependsOn: [], run: async () => ({ ok: true }) },
        { name: 'vector', title: 'Vector', dependsOn: ['coding'], run: async () => {
            controller.abort(new DOMException('The operation was aborted.', 'AbortError'));
            throw controller.signal.reason;
        } },
        { name: 'iconify', title: 'Icons', dependsOn: ['vector'], run: async () => ({ ok: true }) },
    ];
    const result = await runPipeline({
        client: { responses: { async create() { return { output: [] }; } } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-aborted-vector',
        stages,
        signal: controller.signal,
    });
    assert.equal(result.status, 'paused');
    assert.equal(result.progress.stages[1].status, 'pending');
    assert.equal(result.progress.stages[2].status, 'pending');
});

test('a stage that was asked for by name runs again on a resumed run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-asked-stage-'));
    const done = [];
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { done.push('one'); return { ok: true }; } },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => { done.push('two'); return { ok: true }; } },
    ];

    await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });
    assert.deepEqual(done, ['one', 'two']);

    // The stage is asked for by name: it runs again, even though the progress says that
    // it is done. The repair of the review needs it.
    const continued = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        requested: ['two'],
    });

    assert.deepEqual(done, ['one', 'two', 'two']);
    assert.equal(continued.stages[0].status, 'skipped');
    assert.equal(continued.stages[1].status, 'completed');
    assert.ok(continued.warnings.some((item) => /запрошена явно/.test(item)));
});

test('a stage that the earlier run did not know runs on a resumed run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-new-stage-'));
    const done = [];
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { done.push('one'); return { ok: true }; } },
    ];

    await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });
    assert.deepEqual(done, ['one']);

    // The stage is new: the progress of the earlier run knows nothing about it, so it runs.
    const grown = [
        ...stages,
        { name: 'sight', title: 'Look', dependsOn: ['one'], run: async () => { done.push('sight'); return { ok: true }; } },
    ];
    const continued = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages: grown,
    });

    assert.deepEqual(done, ['one', 'sight']);
    assert.equal(continued.stages[0].status, 'skipped');
    assert.equal(continued.stages[1].status, 'completed');
});

test('a stage whose work was lost is done again on a resumed run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-lost-stage-'));
    const done = [];
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { done.push('one'); return { ok: true }; } },
        {
            name: 'two',
            title: 'Two',
            dependsOn: ['one'],
            run: async () => { done.push('two'); return { ok: true }; },
            verify: async () => false,
        },
    ];

    await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });
    assert.deepEqual(done, ['one', 'two']);

    const continued = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    // The work of the stage is gone: the stage runs again.
    assert.deepEqual(done, ['one', 'two', 'two']);
    assert.equal(continued.stages[0].status, 'skipped');
    assert.equal(continued.stages[1].status, 'completed');
    assert.ok(continued.warnings.some((item) => /работа потеряна/.test(item)));
});

test('an aborted signal pauses the run before the next stage', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-abort-'));
    const controller = new AbortController();
    const stages = [
        {
            name: 'one',
            title: 'One',
            dependsOn: [],
            run: async () => {
                controller.abort();
                return { ok: true };
            },
        },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        signal: controller.signal,
    });

    assert.equal(result.status, 'paused');
    assert.equal(result.stages.length, 1);
    assert.ok(result.warnings.some((item) => /two/.test(item)));
});

test('a stage that fails stops the run and is written to the progress', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-fail-'));
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => { throw new Error('the model is down'); } },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error, /the model is down/);
    const progress = JSON.parse(await readFile(result.file, 'utf8'));
    assert.equal(progress.stages[0].status, 'failed');
    assert.equal(progress.stages[1].status, 'pending');
});

test('a stage that hangs fails with the name of the stage and the budget', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-timeout-'));
    const stages = [
        {
            name: 'slow',
            title: 'Slow',
            dependsOn: [],
            run: () => new Promise(() => {}),
        },
        { name: 'next', title: 'Next', dependsOn: ['slow'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 50 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error, /slow/);
    assert.match(result.error, /не закончилась/);
    // The stages after the slow one did not run.
    assert.equal(result.stages.length, 1);
});

test('the budget of a stage stops the work of the stage', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-timeout-stop-'));
    let aborted = false;
    let written = false;
    const stages = [
        {
            name: 'slow',
            title: 'Slow',
            dependsOn: [],
            // The stage works until the budget cancels it, the way a role waits for the
            // answer of the model.
            run: async ({ signal }) => {
                await new Promise((resolve, reject) => {
                    const timer = setTimeout(resolve, 30_000);
                    signal?.addEventListener('abort', () => {
                        aborted = true;
                        clearTimeout(timer);
                        reject(new Error('работа стадии отменена'));
                    }, { once: true });
                });
                written = true;
                return { ok: true };
            },
        },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 50 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error, /не закончилась/);
    // The work stopped with the budget: the stage did not finish its work afterwards.
    assert.equal(aborted, true);
    assert.equal(written, false);
});

test('a decorative stage that fails does not stop the run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-decorative-'));
    const stages = [
        // The graphics are not the page: the run goes on, and the files that landed
        // on the disk stay.
        { name: 'graphics', title: 'Graphics', dependsOn: [], run: () => new Promise(() => {}) },
        { name: 'write', title: 'Write', dependsOn: ['graphics'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 50 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    // The run is not over: the page is still built.
    assert.equal(result.status, 'partial');
    assert.equal(result.stages.length, 2);
    assert.equal(result.stages[0].status, 'failed');
    assert.equal(result.stages[1].status, 'completed');
    assert.ok(result.warnings.some((item) => /прогон идёт дальше/.test(item)), result.warnings.join(' | '));
});

test('a decorative stage that answers with a failure does not stop the run either', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-decorative-ok-'));
    // Стадия вернулась сама (без исключения) и сказала, что не справилась: прогон
    // идёт дальше, файлы, что легли на диск, остаются.
    const stages = [
        { name: 'graphics', title: 'Graphics', dependsOn: [], run: async () => ({ ok: false, warnings: ['картинка не поставлена'] }) },
        { name: 'write', title: 'Write', dependsOn: ['graphics'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'partial');
    assert.equal(result.stages.length, 2);
    assert.equal(result.stages[0].status, 'failed');
    assert.equal(result.stages[1].status, 'completed');
});

test('a stage of the page itself still stops the run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-core-fail-'));
    const stages = [
        { name: 'markup', title: 'Markup', dependsOn: [], run: () => new Promise(() => {}) },
        { name: 'styling', title: 'Styles', dependsOn: ['markup'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 50 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'failed');
    assert.equal(result.stages.length, 1);
});

test('a stage with many steps gets a budget for all of them', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-budget-steps-'));
    // Три шага стиліста делят бюджет стадии: пятнадцати минут на все три не хватает.
    const plan = {
        steps: [
            { id: 'style-1', title: 'Styles', role: 'styler', dependsOn: [], files: ['src/styles.scss'] },
            { id: 'style-2', title: 'Rooms', role: 'styler', dependsOn: ['style-1'], files: ['src/rooms.scss'] },
            { id: 'style-3', title: 'Devices', role: 'styler', dependsOn: ['style-2'], files: ['src/devices.scss'] },
        ],
    };
    const stages = [
        {
            name: 'write',
            title: 'Write',
            dependsOn: [],
            run: async ({ signal }) => await new Promise((resolve, reject) => {
                const timer = setTimeout(resolve, 30_000);
                signal?.addEventListener('abort', () => {
                    clearTimeout(timer);
                    reject(new Error('работа стадии отменена'));
                }, { once: true });
            }),
        },
    ];

    const started = Date.now();
    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 120 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        plan,
    });

    // Три шага — тройной бюджет: 120 мс на шаг, 360 мс на стадию.
    assert.ok(Date.now() - started >= 300, `стадия умерла раньше: ${Date.now() - started} мс`);
    assert.match(result.error, /не закончилась/);
});

test('the budget of a step is a part of the budget of the stage', async () => {
    // Восемь шагов кодера не могут стоять по бюджету одного шага каждый: ход
    // получает восьмую часть бюджета **своего** шага, а не всей стадии.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-budget-step-'));
    const seen = [];
    const plan = {
        steps: [
            { id: 'code-1', title: 'Code', role: 'coder', dependsOn: [], files: ['src/main.js'] },
            { id: 'code-2', title: 'More code', role: 'coder', dependsOn: ['code-1'], files: ['src/other.js'] },
        ],
    };
    const stages = [{
        name: 'write',
        title: 'Write',
        dependsOn: [],
        run: async ({ turnTimeoutMs }) => {
            seen.push(turnTimeoutMs);
            return { ok: true };
        },
    }];

    await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, limits: { ...CONFIG.limits, stageTimeoutMs: 600_000 } },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        plan,
    });

    assert.equal(seen.length, 1);
    // Бюджет стадии — 600 000 * 2 (два шага), один шаг — половина, ход — восьмая
    // часть шага: 75 000 мс. Но **минимум хода — десять минут**: таймаут хода — это
    // тишина сокета, а модель, что думает над таблицей стилей, молчит минутами.
    // Прогон и стадия шага считают одно и то же, иначе лимит прогона мёртв.
    assert.equal(seen[0], MIN_TURN_TIMEOUT_MS);
    assert.equal(seen[0], 600_000);
});

test('a stopped run says where it stood', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-where-'));
    const controller = new AbortController();
    const stages = [
        {
            name: 'coding',
            title: 'Code',
            dependsOn: [],
            run: async ({ signal }) => {
                // The operator stops the run while the stage works.
                setTimeout(() => controller.abort(new DOMException('The operation was aborted.', 'AbortError')), 30);
                await new Promise((resolve, reject) => {
                    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
                });
                return { ok: true };
            },
        },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
        signal: controller.signal,
    });

    assert.equal(result.status, 'paused');
    // Прогон говорит, на чём он стоял: «он завис» — это не ответ.
    assert.ok(result.warnings.some((item) => /Прогон остановлен на стадии coding/.test(item)),
        result.warnings.join(' | '));
});

test('a stage may ask for a budget of its own', async () => {    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-timeout-own-'));
    const stages = [
        {
            name: 'slow',
            title: 'Slow',
            dependsOn: [],
            run: () => new Promise(() => {}),
        },
    ];

    const started = Date.now();
    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: {
            ...CONFIG,
            limits: { ...CONFIG.limits, stageTimeoutMs: 600_000 },
            stages: { slow: { timeoutMs: 100 } },
        },
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    // The budget of the stage won over the budget of the run.
    assert.equal(result.status, 'failed');
    assert.match(result.error, /slow/);
    assert.match(result.error, /не закончилась/);
    assert.ok(Date.now() - started < 10_000);
});

test('a resumed run reads the inputs and the pictures back', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-resume-'));
    const dir = path.join(root, '.tmp', 'run-1');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'inputs.json'), JSON.stringify({
        task: 'Make a landing.',
        design: { present: true },
    }));
    await writeFile(path.join(dir, 'pictures.json'), JSON.stringify({
        pictures: [{ name: 'bishop artwork', file: 'assets/import/bishop-artwork.png' }],
    }));
    await writeFile(path.join(dir, 'progress.json'), JSON.stringify({
        id: 'run-1',
        task: 'Make a landing.',
        status: 'paused',
        cursor: 1,
        stages: [
            { name: 'collect', status: 'completed', index: 1 },
            { name: 'plan', status: 'pending', index: 2 },
        ],
    }));

    let seen = null;
    const stages = [
        { name: 'collect', title: 'Collect', dependsOn: [], run: async () => ({ ok: true }) },
        {
            name: 'plan',
            title: 'Plan',
            dependsOn: ['collect'],
            run: async (args) => { seen = args; return { ok: true }; },
        },
    ];

    const result = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, memory: { enabled: false } },
        root,
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    // The task of the run belongs to the run: the continuation had none of its own.
    assert.equal(seen.task, 'Make a landing.');
    // The collected inputs and the prepared pictures are read back from the run.
    assert.equal(seen.inputs.design.present, true);
    assert.equal(seen.inputs.pictures.length, 1);
    assert.equal(seen.inputs.pictures[0].file, 'assets/import/bishop-artwork.png');
});

test('a resumed run without the inputs collects them again', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-resume-collect-'));
    const dir = path.join(root, '.tmp', 'run-1');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'progress.json'), JSON.stringify({
        id: 'run-1',
        task: 'Make a landing.',
        status: 'paused',
        cursor: 1,
        stages: [
            { name: 'collect', status: 'completed', index: 1 },
            { name: 'plan', status: 'pending', index: 2 },
        ],
    }));

    const done = [];
    const stages = [
        { name: 'collect', title: 'Collect', dependsOn: [], run: async () => { done.push('collect'); return { ok: true }; } },
        { name: 'plan', title: 'Plan', dependsOn: ['collect'], run: async () => { done.push('plan'); return { ok: true }; } },
    ];

    const result = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, memory: { enabled: false } },
        root,
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    // The collection is deterministic, and the later stages need what it finds.
    assert.deepEqual(done, ['collect', 'plan']);
});

test('a resumed run reads the reports of the steps back', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-resume-steps-'));
    const dir = path.join(root, '.tmp', 'run-1');
    await mkdir(path.join(dir, 'steps'), { recursive: true });
    await writeFile(path.join(dir, 'steps', 'rails-style.json'), JSON.stringify({
        id: 'rails-style',
        role: 'styler',
        summary: 'The rails are styled.',
    }));
    await writeFile(path.join(dir, 'progress.json'), JSON.stringify({
        id: 'run-1',
        task: 'Make a landing.',
        status: 'paused',
        cursor: 1,
        stages: [
            { name: 'collect', status: 'completed', index: 1 },
            { name: 'plan', status: 'pending', index: 2 },
        ],
    }));

    let seen = null;
    const stages = [
        { name: 'collect', title: 'Collect', dependsOn: [], run: async () => ({ ok: true }) },
        {
            name: 'plan',
            title: 'Plan',
            dependsOn: ['collect'],
            run: async (args) => { seen = args; return { ok: true }; },
        },
    ];

    const result = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, memory: { enabled: false } },
        root,
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    // The review judges the work of the steps: a continued run has to know what the steps
    // of the earlier run did.
    assert.equal(seen.reports.length, 1);
    assert.equal(seen.reports[0].id, 'rails-style');
    assert.equal(seen.reports[0].summary, 'The rails are styled.');
});

test('a continued run takes the essence of the task of its own flags', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-resume-essence-'));
    await writeFile(path.join(root, 'what-needs.md'), '# What needs\n\n- the drop menu works\n');
    const dir = path.join(root, '.tmp', 'run-1');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'inputs.json'), JSON.stringify({
        task: 'Make a landing.',
        essence: [],
        design: { present: true },
    }));
    await writeFile(path.join(dir, 'progress.json'), JSON.stringify({
        id: 'run-1',
        task: 'Make a landing.',
        status: 'paused',
        cursor: 1,
        stages: [
            { name: 'collect', status: 'completed', index: 1 },
            { name: 'plan', status: 'pending', index: 2 },
        ],
    }));

    let seen = null;
    const stages = [
        { name: 'collect', title: 'Collect', dependsOn: [], run: async () => ({ ok: true }) },
        {
            name: 'plan',
            title: 'Plan',
            dependsOn: ['collect'],
            run: async (args) => { seen = args; return { ok: true }; },
        },
    ];

    const result = await resumePipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: { ...CONFIG, memory: { enabled: false }, inputs: { ...(CONFIG.inputs ?? {}), extra: ['what-needs.md'] } },
        root,
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    assert.equal(seen.inputs.essence.length, 1);
    assert.equal(seen.inputs.essence[0].path, 'what-needs.md');
    assert.match(seen.inputs.essence[0].text, /the drop menu works/);
});

test('the files of the stages are collected', () => {
    const files = pipelineFiles({
        applied: { written: ['index.html'] },
        steps: [{ applied: { written: ['src/main.js'] } }],
    });
    assert.deepEqual(files.sort(), ['index.html', 'src/main.js']);
});

test('a stage that answers in an unexpected shape does not kill the run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-shape-'));
    // The shape the pictures stage used to answer with: `files` is an object, not a list.
    const stages = [
        { name: 'one', title: 'One', dependsOn: [], run: async () => ({ ok: true, files: { measurements: null } }) },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'completed');
    assert.equal(result.stages.length, 2);
    assert.deepEqual(pipelineFiles({ files: { measurements: null } }), []);
    assert.deepEqual(pipelineFiles({ steps: { one: 'two' } }), []);
});

test('a stage whose result cannot be applied is a failed stage, not a dead run', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-apply-'));
    const stages = [
        {
            name: 'one',
            title: 'One',
            dependsOn: [],
            run: async () => ({ ok: true }),
            apply: () => { throw new Error('the result does not fit'); },
        },
        { name: 'two', title: 'Two', dependsOn: ['one'], run: async () => ({ ok: true }) },
    ];

    const result = await runPipeline({
        client: { responses: { create: async () => ({ output: [] }) } },
        config: CONFIG,
        root,
        task: 'Make a landing.',
        runId: 'run-1',
        stages,
    });

    assert.equal(result.status, 'failed');
    assert.match(result.error, /the result does not fit/);
    // The run says what happened instead of dying with a message that names nothing.
    assert.ok(result.warnings.some((item) => /one/.test(item)));
    const progress = JSON.parse(await readFile(result.file, 'utf8'));
    assert.equal(progress.stages[0].status, 'failed');
});

test('the id of a job is a safe name of a directory', () => {
    const id = jobId(new Date('2026-11-13T14:22:33'));
    assert.match(id, /^20261113-142233-[0-9a-f]{6}$/);
});

test('a background job runs apart and the manager waits for it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-jobs-'));
    const manager = createJobManager({ dir });

    const job = await manager.start({
        name: 'the quick one',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("hello")'],
        cwd: dir,
    });

    assert.equal(job.status, 'running');
    assert.ok(job.pid);

    const done = await manager.wait(job.id, { timeoutMs: 20000, pollMs: 50 });
    assert.equal(done.status, 'done');
    assert.equal(done.exitCode, 0);

    const log = await readFile(done.log, 'utf8');
    assert.match(log, /hello/);

    const list = await manager.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, job.id);

    assert.equal(await manager.remove(job.id), true);
    assert.equal(await manager.get(job.id), null);
});

test('a job that fails is reported as failed', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-jobs2-'));
    const manager = createJobManager({ dir });

    const job = await manager.start({
        command: process.execPath,
        args: ['-e', 'process.exit(3)'],
        cwd: dir,
    });

    const done = await manager.wait(job.id, { timeoutMs: 20000, pollMs: 50 });
    assert.equal(done.status, 'failed');
    assert.equal(done.exitCode, 3);
});

test('a running job may be cancelled and removed', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-jobs3-'));
    const manager = createJobManager({ dir });

    const job = await manager.start({
        command: process.execPath,
        args: ['-e', 'setTimeout(() => {}, 60000)'],
        cwd: dir,
    });

    const cancelled = await manager.cancel(job.id);
    assert.equal(cancelled.status, 'cancelled');
    assert.ok(await manager.get(job.id));
    assert.equal(await manager.remove(job.id), true);
});

test('the finished jobs may be cleaned away', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-jobs4-'));
    const manager = createJobManager({ dir });
    const job = await manager.start({
        command: process.execPath,
        args: ['-e', 'process.exit(0)'],
        cwd: dir,
    });
    await manager.wait(job.id, { timeoutMs: 20000, pollMs: 50 });
    const removed = await manager.prune();
    assert.deepEqual(removed, [job.id]);
    assert.equal((await manager.list()).length, 0);
});
