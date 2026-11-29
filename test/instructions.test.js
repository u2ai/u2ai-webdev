/**
 * @file test/instructions.test.js
 * @module test/instructions
 * @purpose Tests of the instructions of the run: the stock ones of the house and the ones of
 *          the operator.
 *
 *   The house says several things before the work begins: the structure of the project and
 *   the rules of the craft. The operator says what this work is. The order is the order of
 *   the authority, and the operator **adds** to the house instead of replacing it.
 *
 * @depends node:test, node:assert, config/instructions, inputs/index, cli/run, cli
 * @ai.tags test, instructions, context
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';

import { stockInstructions, structureInstruction, structureText, craftInstruction } from '../src/config/instructions.js';
import { collectBrief, collectInputs, inputContext, mergeInputs } from '../src/inputs/index.js';
import { configOverrides } from '../src/cli/run.js';
import { VALUE_FLAGS } from '../src/cli.js';
import { defaults } from '../src/config.js';

/**
 * A project in a temporary directory.
 * @returns {Promise<{ root: string, cleanup: () => Promise<void> }>}
 */
async function scratch() {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-instructions-'));
    return { root, cleanup: () => rm(root, { recursive: true, force: true }) };
}

test('the house says the structure of the project and the rules of the craft', () => {
    const stock = stockInstructions({});
    assert.equal(stock.length, 2);
    // The structure is a place, and not a fixed text: the stack decides the extensions, and
    // the architect decides the stack — after the config is loaded.
    assert.deepEqual(stock[0], { place: 'structure' });
    assert.ok(craftInstruction().length > 0);
});

test('the structure of the project names the real paths of the house', () => {
    const text = structureInstruction({ stack: { style: 'scss', script: 'javascript', framework: 'vanilla' } });
    assert.match(text, /node_modules/);
    assert.match(text, /assets\//);
    assert.match(text, /icons\/\*/);
    assert.match(text, /images\/\*/);
    assert.match(text, /src\//);
    assert.match(text, /styles\.scss/);
    assert.match(text, /main\.js/);
    assert.match(text, /index\.html/);
    assert.match(text, /package\.json/);
    assert.match(text, /vite\.config\.js/);
    // The stylesheet comes with the script, and not with a link in the page.
    assert.match(text, /imported by the script/);
});

test('the structure follows the stack of the project', () => {
    const ts = structureInstruction({ stack: { style: 'css', script: 'typescript', framework: 'vanilla' } });
    assert.match(ts, /styles\.css/);
    assert.match(ts, /main\.ts/);
    // The frameworks that own the entry point have no tree of the client.
    const next = structureInstruction({ stack: { framework: 'next', style: 'scss', script: 'typescript' } });
    assert.doesNotMatch(next, /styles\.scss/);
    assert.doesNotMatch(next, /main\.ts/);
    assert.match(next, /owns the entry point/);
});

test('the instruction of the operator is a flag, and it may be given many times', () => {
    assert.ok(VALUE_FLAGS.has('brief'), 'the flag takes a value');
    const overrides = configOverrides({ brief: ['Make it dark.', 'No gradients.'] });
    assert.deepEqual(overrides.instructions.brief, ['Make it dark.', 'No gradients.']);
    // A flag without a value is a mistake: the name says what it wants.
    assert.throws(() => configOverrides({ brief: true }), /--brief: нужно значение\./);
    // No flag — no instruction.
    assert.deepEqual(configOverrides({}), {});
});

test('the instruction of the operator reaches the roles, and the house keeps its voice', async () => {
    const { root, cleanup } = await scratch();
    try {
        const config = structuredClone(defaults);
        config.instructions.brief = ['Make it dark.', 'No gradients.'];
        const inputs = await collectInputs({ root, config, task: 'Make a landing.' });
        const context = inputContext(inputs, { stack: { style: 'scss', script: 'javascript', framework: 'vanilla' } });

        // The house speaks first: the stock instruction is the way the work is done.
        const structure = context.indexOf('## The structure of the project');
        const operator = context.indexOf('# The instruction of the run');
        assert.ok(structure >= 0, 'the stock instruction is in the context');
        assert.ok(operator >= 0, 'the instruction of the operator is in the context');
        assert.ok(structure < operator, 'the house speaks before the operator');
        // Both of them are there: the operator adds, he does not replace.
        assert.match(context, /Make it dark\./);
        assert.match(context, /No gradients\./);
        assert.match(context, /## The rules of every file of the project/);
    } finally {
        await cleanup();
    }
});

test('the placeholder of an instruction is replaced with the task of the run', () => {
    const brief = collectBrief(['The task is {{message}}. Make it dark.'], 'Make a landing.');
    assert.equal(brief.length, 1);
    assert.equal(brief[0].text, 'The task is Make a landing.. Make it dark.');
    // An instruction without the placeholder stays as it is.
    assert.equal(collectBrief(['Make it dark.'], 'Make a landing.')[0].text, 'Make it dark.');
});

test('the house may be told to say nothing', async () => {
    const { root, cleanup } = await scratch();
    try {
        const config = structuredClone(defaults);
        // `false` — это «никаких стоковых инструкций», а пустой список — «стоковые».
        config.instructions.default = false;
        const inputs = await collectInputs({ root, config, task: 'Make a landing.' });
        const context = inputContext(inputs, { stack: null });
        assert.doesNotMatch(context, /## The structure of the project/);
        assert.doesNotMatch(context, /## The rules of every file of the project/);
    } finally {
        await cleanup();
    }
});

test('a project may replace the stock instruction of the house', async () => {
    const { root, cleanup } = await scratch();
    try {
        const config = structuredClone(defaults);
        config.instructions.default = ['## The rule of this project\nOnly one page.'];
        const inputs = await collectInputs({ root, config, task: 'Make a landing.' });
        const context = inputContext(inputs, { stack: null });
        assert.match(context, /## The rule of this project/);
        assert.doesNotMatch(context, /## The structure of the project/);
    } finally {
        await cleanup();
    }
});

test('a continued run keeps the instructions of the operator', () => {
    const merged = mergeInputs(
        { essence: [], brief: [{ path: 'the instruction 1', text: 'old' }], references: [] },
        { essence: [], brief: [{ path: 'the instruction 1', text: 'new' }], references: [] },
    );
    // The new ones go in front of the old ones, the same way the files of the essence do.
    assert.deepEqual(merged.brief.map((item) => item.text), ['new', 'old']);
});

test('the structure of the project is rendered when the context is built', () => {
    // The place of the stock instruction is rendered with the stack that is known by then.
    const text = structureText({ place: 'structure' }, { stack: { style: 'less', script: 'javascript', framework: 'vanilla' } });
    assert.match(text, /styles\.less/);
    // A place the house does not know renders nothing.
    assert.equal(structureText({ place: 'nothing' }, {}), '');
});
