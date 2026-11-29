/**
 * @file test/skeleton.test.js
 * @module test/skeleton
 * @purpose Tests of the skeleton of the source: the entry, the styles and the page.
 *
 *   The skeleton is what the roles of the writing extend. It is written once, at the start,
 *   and it is never overwritten: the file that is there belongs to the project.
 *
 *   The skeleton carries the guidance of the house in its comments — правило стоит там,
 *   где роль его читает.
 *
 * @depends node:test, node:assert, generate/skeleton, stages/setup
 * @ai.tags test, scaffold, skeleton
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';

import { skeletonFiles, skeletonEntry, skeletonStyles, skeletonPage, HOUSE_MARK } from '../src/generate/skeleton.js';
import { ensureScaffold } from '../src/stages/setup.js';

/**
 * A project in a temporary directory.
 * @returns {Promise<{ root: string, cleanup: () => Promise<void> }>}
 */
async function scratch() {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-skeleton-'));
    return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

const VANILLA = { framework: 'vanilla', markup: 'html', style: 'scss', script: 'javascript' };

test('the skeleton of the source has the entry, the styles and the page', () => {
    const files = skeletonFiles({ ...VANILLA });
    assert.deepEqual(Object.keys(files).sort(), ['index.html', 'src/main.js', 'src/styles.scss']);
});

test('the skeleton follows the stack of the project', () => {
    const ts = skeletonFiles({ framework: 'vanilla', stack: { style: 'css', script: 'typescript' } });
    assert.deepEqual(Object.keys(ts).sort(), ['index.html', 'src/main.ts', 'src/styles.css']);
    // The frameworks that own the entry point have no client skeleton: a second entry is
    // a second project.
    assert.deepEqual(skeletonFiles({ ...VANILLA, framework: 'next' }), {});
    assert.deepEqual(skeletonFiles({ ...VANILLA, framework: 'astro' }), {});
    assert.deepEqual(skeletonFiles({ ...VANILLA, framework: 'ssre' }), {});
    assert.deepEqual(skeletonFiles({ kind: 'backend' }), {});
});

test('the stylesheet comes with the script, and not with a link in the page', () => {
    const files = skeletonFiles({ ...VANILLA });
    // The import is relative to the script: `src/main.js` imports `./styles.scss`.
    assert.match(files['src/main.js'], /^import '\.\/styles\.scss';/m);
    // The page has no link to the stylesheet: сборщик выбрасывает её молча.
    assert.doesNotMatch(files['index.html'], /<link[^>]*stylesheet/);
    assert.match(files['index.html'], /<script type="module" src="\.\/src\/main\.js">/);
});

test('the skeleton carries the guidance of the house in its comments', () => {
    const files = skeletonFiles({ ...VANILLA });
    // The guidance is marked: the role knows it is the house speaking and not a note
    // left by someone else.
    assert.match(files['src/main.js'], new RegExp(HOUSE_MARK));
    assert.match(files['src/styles.scss'], new RegExp(HOUSE_MARK));
    assert.match(files['index.html'], new RegExp(HOUSE_MARK));
    // The rule of the styles stands in the stylesheet.
    assert.match(files['src/styles.scss'], /tokens of the project live here/);
    assert.match(files['src/styles.scss'], /is-loading/);
    // The rule of the import stands in the script.
    assert.match(files['src/main.js'], /vanishes from the build silently/);
    // The rule of the canvas stands in the page.
    assert.match(files['index.html'], /canvas of the design/);
});

test('the skeleton is working: it has the canvas and the token of the width', () => {
    const styles = skeletonStyles({ styleLanguage: 'scss' });
    assert.match(styles, /:root \{/);
    assert.match(styles, /\.page \{/);
    assert.match(styles, /--real-page-width/);
    const page = skeletonPage({ scriptFile: 'src/main.js' });
    assert.match(page, /<div class="page"><\/div>/);
    // The styles of a plain css say the same, in the syntax of that language.
    const css = skeletonStyles({ styleLanguage: 'css' });
    assert.match(css, /\/\*/);
    assert.doesNotMatch(css, /^\/\/ /m);
});

test('the skeleton is written at the start, and it is never overwritten', async () => {
    const { root, cleanup } = await scratch();
    try {
        const first = await ensureScaffold({ root, architecture: { stack: VANILLA } });
        assert.ok(first.written.includes('src/main.js'), 'the entry is written');
        assert.ok(first.written.includes('src/styles.scss'), 'the styles are written');
        assert.ok(first.written.includes('index.html'), 'the page is written');

        // The file of the project wins: the skeleton does not touch it.
        await writeFile(path.join(root, 'src', 'main.js'), '// mine\n', 'utf8');
        const second = await ensureScaffold({ root, architecture: { stack: VANILLA } });
        assert.deepEqual(second.written, [], 'nothing is written the second time');
        assert.ok(second.skipped.includes('src/main.js'));
        assert.equal(await readFile(path.join(root, 'src', 'main.js'), 'utf8'), '// mine\n');
    } finally {
        await cleanup();
    }
});

test('the skeleton of the source is written even when the manifest is there', async () => {
    const { root, cleanup } = await scratch();
    try {
        // The manifest is the environment: the project has it, and the source it does not.
        await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }, null, 2), 'utf8');
        const result = await ensureScaffold({ root, architecture: { stack: VANILLA } });
        assert.ok(result.written.includes('src/main.js'), 'the entry is written');
        assert.ok(result.written.includes('src/styles.scss'), 'the styles are written');
        assert.ok(result.written.includes('index.html'), 'the page is written');
        // The manifest of the project is not touched.
        assert.equal(JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).name, 'demo');
    } finally {
        await cleanup();
    }
});
