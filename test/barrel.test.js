/**
 * @file test/barrel.test.js
 * @module test/barrel
 * @purpose Tests of the public entry of the package: the barrel loads, and it names files that are there.
 *
 *   Стадии `markup`, `coding` и `styling` слились в одну стадию `write` (step-137), а их
 *   файлы удалили. Оба barrel'а — корневой `index.js` и `src/index.js` — продолжали
 *   экспортировать их: `import('@u2ai/webdev')` падал с «Cannot find module».
 *
 *   Клиент не замечает этого: CLI идёт по `src/cli.js`, а тесты — по `src/roles/index.js`.
 *   Падает только тот, кто импортирует пакет как библиотеку. Поэтому тест здесь: он
 *   смотрит на сам barrel, а не на то, что он экспортирует.
 *
 * @depends node:test, node:assert, node:path, node:fs/promises
 * @ai.tags test, barrel, package
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, stat } from 'node:fs/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The barrels of the package: the public entry and the entry of the sources. */
const BARRELS = ['index.js', 'src/index.js'];

/**
 * The files a barrel exports, as they are named in it.
 * @param {string} text the text of the barrel
 * @returns {string[]}
 */
function exportedPaths(text) {
    return [...text.matchAll(/export \* from '\.\/(.+?)';/g)].map((match) => match[1]);
}

/**
 * Is there such a file?
 * @param {string} abs
 * @returns {Promise<boolean>}
 */
async function there(abs) {
    return await stat(abs).then((info) => info.isFile()).catch(() => false);
}

test('every file a barrel exports is there', async () => {
    for (const barrel of BARRELS) {
        const text = await readFile(path.join(ROOT, barrel), 'utf8');
        const base = path.dirname(path.join(ROOT, barrel));
        for (const rel of exportedPaths(text)) {
            assert.ok(
                await there(path.join(base, rel)),
                `${barrel} exports ${rel}, and there is no such file`,
            );
        }
    }
});

test('the public entry of the package loads', async () => {
    const module = await import('../index.js');
    assert.ok(Object.keys(module).length > 0, 'the public entry exports something');
    // The stages of the writing are one stage now: its stage is there.
    assert.equal(typeof module.writeStage, 'function');
    assert.equal(typeof module.runRole, 'function');
});

test('the entry of the sources loads', async () => {
    const module = await import('../src/index.js');
    assert.ok(Object.keys(module).length > 0, 'the entry of the sources exports something');
});

test('the barrel does not export the stages that are gone', async () => {
    for (const barrel of BARRELS) {
        const text = await readFile(path.join(ROOT, barrel), 'utf8');
        for (const gone of ['markup.js', 'coding.js', 'styling.js']) {
            assert.ok(
                !new RegExp(`export \\* from '\\./(?:src/)?stages/${gone.replace('.', '\\.')}'`).test(text),
                `${barrel} still exports the stage that is gone: ${gone}`,
            );
        }
    }
});
