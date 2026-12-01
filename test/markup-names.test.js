/**
 * @file test/markup-names.test.js
 * @module test/markup-names
 * @purpose The contract of the names: the markup names its parts, and the styles answer to
 *          them.
 *
 *   В прогоне `P6RE` роль, писавшая стили, открыла `index.html` с строки 134 — там был
 *   один `<script>`, и ни одного класса. Правило «прочитай `index.html`» было в промпте
 *   роли `styler`, а стадия письма вызывает роль `builder`, и правило осталось мёртвым.
 *   Даже полный файл не помог бы: блок файлов в запросе режется по 6000 символов, и файл
 *   в 6033 символа обрывался ровно на `</script>` — на последнем классе.
 *
 *   Поэтому имена даются готовым списком: разметка называет свои части, и стили
 *   отвечают на эти имена. Список не обрезается и не зависит от того, что роль прочитала.
 *
 * @depends node:test, node:assert, node:path, node:fs/promises, agent/markup-styles,
 *          stages/markup-names, stages/step
 * @ai.tags test, styles, markup, contract
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, writeFile } from 'node:fs/promises';

import { markupClasses, markupIds, markupNames, markupNamesOf, styleClasses, styleIds, anchorIds } from '../src/agent/markup-styles.js';
import { namesBlockText, markupNamesBlock, orphanNamesBlock } from '../src/stages/markup-names.js';
import { namesRule } from '../src/stages/names-rule.js';
import { chunkText, chunksFor, PHASES } from '../src/roles/chunks.js';
import { markupNamesOfStep, styleGapOfStep, runStepStage } from '../src/stages/step.js';

test('the ids of the markup are read apart from the classes', () => {
    const html = '<div id="site-menu" class="nav"><span id="about">A</span></div>';
    assert.deepEqual(markupIds(html), ['about', 'site-menu']);
    assert.deepEqual(markupClasses(html), ['nav']);
    assert.deepEqual(markupNames(html), { classes: ['nav'], ids: ['about', 'site-menu'] });
});

test('the ids of the styles are read apart from the classes', () => {
    const scss = '#site-menu { display: none; }\n#site-menu[hidden] { display: none; }\n.nav { color: red; }\n';
    assert.deepEqual(styleIds(scss), ['site-menu']);
    assert.deepEqual(styleClasses(scss), ['nav']);
});

test('the anchor of a link is told apart from the element that needs a rule', () => {
    const html = '<a href="#about">About</a><nav id="about"></nav><nav id="site-menu"></nav>';
    assert.deepEqual(anchorIds(html), ['about']);
});

test('the attribute of data is not an id and not a class', () => {
    const html = '<div data-id="x" data-class="y" id="real">Z</div>';
    assert.deepEqual(markupIds(html), ['real']);
    assert.deepEqual(markupClasses(html), []);
});

test('the names of the markup of the project are gathered from its files', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-names-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero" id="top"></div>', 'utf8');
    const names = await markupNamesOf({ root, markup: ['index.html'] });
    assert.deepEqual(names.classes, ['hero', 'page']);
    assert.deepEqual(names.ids, ['top']);
});

test('the block of the names names every class of the markup', () => {
    const block = namesBlockText({ classes: ['hero', 'page'], ids: ['site-menu'] });
    assert.match(block, /\.hero/);
    assert.match(block, /\.page/);
    assert.match(block, /#site-menu/);
    assert.match(block, /Do not rename a class/);
});

test('there is no block when there are no names', () => {
    assert.equal(namesBlockText({}), '');
    assert.equal(namesBlockText({ classes: [], ids: [] }), '');
    assert.equal(markupNamesBlock({}), '');
});

test('the names of the markup reach the request of the role of the styles', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-names-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero" id="top"></div>', 'utf8');
    const names = await markupNamesOfStep(root, { files: ['src/styles.scss'] }, null);
    assert.deepEqual(names.classes, ['hero', 'page']);
    assert.deepEqual(names.ids, ['top']);
});

test('the names of the markup of a long file are not cut', async () => {
    // The file is longer than the limit of the block of files (6000 symbols), and the
    // class is at its end: a role that read the file itself would never see it.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-names-'));
    const filler = '<p class="filler">text of the paragraph</p>\n'.repeat(200);
    await writeFile(path.join(root, 'index.html'), `${filler}<div class="last-class"></div>\n`, 'utf8');
    const names = await markupNamesOf({ root, markup: ['index.html'] });
    assert.ok(names.classes.includes('last-class'), 'the last class of a long file is known');
});

test('the gap between the markup and the styles names the classes without a rule', () => {
    const block = orphanNamesBlock({ orphans: ['award-badge', 'icon'], unused: ['services-list'] });
    assert.match(block, /no rule/);
    assert.match(block, /\.award-badge/);
    assert.match(block, /\.icon/);
    assert.match(block, /\.services-list/);
});

test('there is no gap when the names agree', () => {
    assert.equal(orphanNamesBlock({}), '');
    assert.equal(orphanNamesBlock({ orphans: [], unused: [] }), '');
});

test('the gap of the project is found on the disk', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-gap-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero"></div>', 'utf8');
    await writeFile(path.join(root, 'styles.scss'), '.page { color: red; }\n', 'utf8');
    const gap = await styleGapOfStep(root, { files: ['src/styles.scss'] }, null);
    assert.deepEqual(gap.orphans, ['hero']);
    assert.deepEqual(gap.unused, []);
});

test('the anchor of a link is not a defect, and the id that needs a rule is', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-gap-'));
    await writeFile(
        path.join(root, 'index.html'),
        '<a href="#about">About</a><nav id="about"></nav><nav id="panel"></nav>',
        'utf8',
    );
    await writeFile(path.join(root, 'styles.scss'), 'body { color: red; }\n', 'utf8');
    const gap = await styleGapOfStep(root, { files: ['src/styles.scss'] }, null);
    // `about` is the target of a link: it needs no rule. `panel` carries a part of the
    // page, and it stays without a shape.
    assert.deepEqual(gap.idOrphans, ['panel']);
});

test('the gap reaches the request of the role before it writes', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-gap-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero"></div>', 'utf8');
    await writeFile(path.join(root, 'styles.scss'), '.page { color: red; }\n', 'utf8');
    const requests = [];
    const client = {
        responses: {
            /**
             * @param {object} body
             * @returns {Promise<object>}
             */
            async create(body) {
                requests.push(body);
                return { output: [], output_text: '' };
            },
        },
    };
    const plan = {
        summary: 'Styles.',
        steps: [{
            id: 'styles-1',
            title: 'Styles',
            role: 'styler',
            dependsOn: [],
            files: ['src/styles.scss'],
            criteria: ['the styles are there'],
        }],
    };
    await runStepStage({
        client,
        config: { output: { work: './.tmp' } },
        root,
        task: 'Make the styles.',
        role: 'styler',
        plan,
        runId: 'run-gap',
    });

    const text = JSON.stringify(requests[0]?.input ?? []);
    assert.match(text, /The gap between the markup and the styles/);
    assert.match(text, /\.hero/);
});

test('the rule of the names comes first, before the task and the files', async () => {
    // В прогоне `P8RE` список имён стоял на 16 360-м символе из 36 503 — после
    // пятнадцати тысяч символов файлов и гайдов. К моменту записи модель читала хвост
    // запроса, а не начало, и правило «не переименовывай» осталось в хвосте.
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-rule-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero" id="top"></div>', 'utf8');
    const requests = [];
    const client = {
        responses: {
            /**
             * @param {object} body
             * @returns {Promise<object>}
             */
            async create(body) {
                requests.push(JSON.parse(JSON.stringify(body)));
                return { output: [], output_text: '' };
            },
        },
    };
    const plan = {
        summary: 'Styles.',
        steps: [{
            id: 'styles-1',
            title: 'Styles',
            role: 'styler',
            dependsOn: [],
            files: ['src/styles.scss'],
            criteria: ['the styles are there'],
        }],
    };
    await runStepStage({
        client,
        config: { output: { work: './.tmp' } },
        root,
        task: 'Make the styles.',
        role: 'styler',
        plan,
        runId: 'run-rule',
    });

    const text = String(requests[0]?.input?.[0]?.content?.[0]?.text ?? '');
    const rule = text.indexOf('The names are not yours to change');
    const step = text.indexOf('## The step');
    const files = text.indexOf('## The files of the project');
    assert.ok(rule >= 0, 'the rule of the names is in the request');
    assert.ok(rule < step, 'the rule comes before the step');
    assert.ok(rule < files, 'the rule comes before the files');
});

test('the rule of the names says that two underscores are not a hyphen', () => {
    const rule = namesRule();
    assert.match(rule, /Do not rename a class/);
    assert.match(rule, /hero__board/);
    assert.match(rule, /hero-board/);
    assert.match(rule, /--/);
});

test('the rule of the names says that the list is given and the file need not be opened', () => {
    // В прогоне `P8RE` роль полезла читать `index.html` с 140-й строки — хотя список имён
    // был в запросе. Имя она всё равно переименовала, а файл прочитала не с начала.
    const rule = namesRule();
    assert.match(rule, /The list of the names is given to you/);
    assert.match(rule, /from the first line/);
});

test('the rule of reading says to read a file from the first line', () => {
    const read = chunkText(chunksFor({ role: 'builder', phase: PHASES.READ, files: ['src/styles.scss'] }));
    assert.match(read, /Read from the first line/);
});

test('there is no rule of the names when there are no names', () => {
    assert.equal(namesRule({ names: false }), '');
});

test('the names of the markup are in the request of the role of the styles', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-names-'));
    await writeFile(path.join(root, 'index.html'), '<div class="page hero" id="top"></div>', 'utf8');
    const requests = [];
    const client = {
        responses: {
            /**
             * @param {object} body
             * @returns {Promise<object>}
             */
            async create(body) {
                requests.push(body);
                return { output: [], output_text: '' };
            },
        },
    };
    const plan = {
        summary: 'Styles.',
        steps: [{
            id: 'styles-1',
            title: 'Styles',
            role: 'styler',
            dependsOn: [],
            files: ['src/styles.scss'],
            criteria: ['the styles are there'],
        }],
    };
    await runStepStage({
        client,
        config: { output: { work: './.tmp' } },
        root,
        task: 'Make the styles.',
        role: 'styler',
        plan,
        runId: 'run-names',
    });

    const text = JSON.stringify(requests[0]?.input ?? []);
    assert.match(text, /The names of the markup/);
    assert.match(text, /\.page/);
    assert.match(text, /\.hero/);
    assert.match(text, /#top/);
});
