/**
 * @file test/context-fit.test.js
 * @module test/context-fit
 * @purpose Tests of the context of a role: it is fitted to the work the role is about to do.
 *
 *   Роль, которая пишет **таблицу стилей**, не должна получать стандарты про разметку и
 *   доступность, каталог из двадцати четырёх скиллов и двадцать три инструмента, из
 *   которых ей нужны семь.
 *
 *   Это измерено: 77 438 символов на первом ходу шага стилей до всякой правки.
 *
 * @depends node:test, node:assert, roles/context-fit, roles/index, agent/docs, agent/sources
 * @ai.tags test, context, budget, skills, docs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';

import { standardsForKind, skillsForRole, contextBlocks } from '../src/roles/context-fit.js';
import { buildInstructions } from '../src/roles/index.js';
import { documentationFor } from '../src/agent/docs.js';
import { sourceNames } from '../src/agent/sources.js';
import { defaults } from '../src/config.js';

const SKILLS = [
    { name: 'modern-web-guidance', description: 'Search tool for modern web development best practices.' },
    { name: 'a11y-debugging', description: 'Uses Chrome DevTools MCP for accessibility debugging.' },
    { name: 'oil-ui', description: 'UI/UX design skill for AI coding agents.' },
    { name: 'unslop', description: 'Turns vibecoded, AI-looking UI into a designed interface.' },
    { name: 'file-search', description: 'Use when searching codebases for files by name.' },
    { name: 'memory-leak-debugging', description: 'Diagnoses and resolves memory leaks in JavaScript apps.' },
    { name: 'ai-memory-handoff', description: 'Use this skill for session continuity across agents.' },
    { name: 'chrome-extensions', description: 'Build and publish Chrome Extensions using Manifest V3.' },
];

test('the standards of each kind of work are known', () => {
    for (const kind of ['style', 'markup', 'code', 'svg', 'image']) {
        const list = standardsForKind(kind);
        assert.ok(Array.isArray(list) && list.length, `the kind ${kind} has its standards`);
    }
    // A kind that is not known has no standards: роль получает то, что настроено для неё.
    assert.equal(standardsForKind('nothing'), null);
    assert.equal(standardsForKind(''), null);
});

test('the standards of the styles are not the standards of the markup', () => {
    const style = standardsForKind('style');
    const markup = standardsForKind('markup');
    // Стили — про css, а не про разметку.
    assert.ok(style.includes('cssGrid'));
    assert.ok(style.includes('cssLayer'));
    assert.ok(!style.includes('htmlSemantics'));
    // Разметка — про семантику и доступность, а не про сетку.
    assert.ok(markup.includes('htmlSemantics'));
    assert.ok(markup.includes('a11y'));
    assert.ok(!markup.includes('cssGrid'));
});

test('the list of the skills is short, and it is the most relevant', () => {
    const style = skillsForRole(SKILLS, 'builder', 'style');
    const code = skillsForRole(SKILLS, 'builder', 'code');
    // The list is short: иначе он снова стоит десять тысяч символов.
    assert.ok(style.length <= 6, `the list has ${style.length} packs`);
    // The most relevant pack is there.
    assert.ok(style.some((skill) => skill.name === 'modern-web-guidance'));
    // The packs about the memory are not there: они нужны той роли, что спрашивает память.
    assert.ok(!style.some((skill) => skill.name.startsWith('ai-memory-')));
    // The code work has its own list.
    assert.ok(code.some((skill) => skill.name === 'file-search'));
});

test('the order of the blocks puts the work first and the reference last', () => {
    const blocks = contextBlocks([
        { id: 'skills', text: 'the skills' },
        { id: 'standards', text: 'the standards' },
        { id: 'craft', text: 'the craft' },
        { id: 'contract', text: 'the contract' },
        { id: 'memory', text: 'the memory' },
    ]);
    assert.deepEqual(blocks.map((block) => block.id), ['craft', 'contract', 'standards', 'skills', 'memory']);
});

test('the context of a role is fitted to the work of the step', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-context-fit-'));
    try {
        const config = structuredClone(defaults);
        const styles = await buildInstructions({
            role: 'builder',
            config,
            root,
            context: { task: 'x', step: { id: 's', title: 'Styles', files: ['src/styles.scss'] } },
        });
        const markup = await buildInstructions({
            role: 'builder',
            config,
            root,
            context: { task: 'x', step: { id: 'm', title: 'Markup', files: ['index.html'] } },
        });

        // The step of the styles gets the standards of the styles.
        assert.match(styles, /## Standards/);
        assert.match(styles, /cssGrid|css-layer|cascade/i);
        assert.doesNotMatch(styles, /One `<h1>` per page/, 'the markup standards are not here');

        // The step of the markup gets the standards of the markup.
        assert.match(markup, /One `<h1>` per page/);
        assert.doesNotMatch(markup, /cssLayer|cascade-5/, 'the styles standards are not here');

        // Шаг стилей не длиннее шага разметки плюс запас: разница в том, что нужно,
        // а не в том, что больше. Стандарты стилей — самые объёмные, и это осознанно.
        assert.ok(styles.length <= markup.length + 4000, `${styles.length} against ${markup.length}`);
        // И то, и то много меньше, чем было: 28 594 символа инструкций у роли без
        // подгонки под вид работы.
        assert.ok(styles.length < 28594, `the instructions of the styles are ${styles.length}`);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the documentation of a kind of work has both the rules and the pages', () => {
    const names = standardsForKind('markup');
    const text = documentationFor(names);
    assert.ok(text.length > 0, 'the markup standards have a text');
    // The pages of the sources are known — but не у всех: `htmlSemantics`, `a11y` и `svg`
    // это **стандарты без страницы**: их текст встроен в пакет, и открывать нечего.
    const known = sourceNames();
    const withPage = names.filter((name) => known.includes(name));
    assert.ok(withPage.length > 0, 'the markup standards have a page to open');
    assert.ok(withPage.includes('mdnCss'));
    // A standard without a page is still a standard: его текст доходит до роли.
    assert.ok(text.includes('HTML') || text.includes('markup') || text.length > 500);
});
