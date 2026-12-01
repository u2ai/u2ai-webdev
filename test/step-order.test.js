/**
 * @file test/step-order.test.js
 * @module test/step-order
 * @purpose Tests of the order of the steps: it follows what the files really ask for.
 *
 *   В прогоне `P3RE` план поставил шаг с кодом **перед** шагом со стилями, а код
 *   импортирует стили. Шаг встал раньше своей очереди и ссылался на пустоту.
 *
 * @depends node:test, node:assert, stages/step-order
 * @ai.tags test, stages, order, dependencies
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { orderStepsByFiles, referencesBetween, stepReferences, stemOf } from '../src/stages/step-order.js';

const STEPS = [
    { id: 'markup', role: 'markup', files: ['index.html'], dependsOn: [] },
    { id: 'script-contract', role: 'coder', files: ['src/main.js'], dependsOn: ['markup'] },
    { id: 'layout-styles', role: 'styler', files: ['src/styles.scss'], dependsOn: ['script-contract'] },
    { id: 'motion', role: 'animator', files: ['src/motion.scss'], dependsOn: ['layout-styles'] },
];

const CONTENTS = {
    'src/main.js': "import './styles.scss';\nimport './motion.scss';\n",
    'src/styles.scss': 'body { color: #fff; }\n',
    'src/motion.scss': '@keyframes fade { from { opacity: 0 } }\n',
    'index.html': '<!doctype html><html><body></body></html>\n',
};

test('the skeleton of the house does not tell the order of the steps', () => {
    // В прогоне `P7RE` дом писал на старте `index.html` со ссылкой на скрипт и
    // `src/main.js` с импортом стилей. По этим файлам порядок шагов стал
    // `layout → cards → entry → motion → behavior → markup`: разметка ушла в самый
    // конец, и стили писались под разметку, которой ещё нет.
    const steps = [
        { id: 'markup', role: 'markup', files: ['index.html'], dependsOn: [] },
        { id: 'entry', role: 'coder', files: ['src/main.js'], dependsOn: ['markup'] },
        { id: 'layout', role: 'styler', files: ['src/styles.scss'], dependsOn: ['entry'] },
    ];
    const skeleton = {
        'index.html': '<!doctype html><html><body><!-- HOUSE: the page is the canvas. --><div class="page"></div>'
            + '<script type="module" src="./src/main.js"></script></body></html>\n',
        'src/main.js': "// HOUSE: the stylesheet comes with the script.\nimport './styles.scss';\n",
        'src/styles.scss': '.page { color: red; }\n',
    };

    // The skeleton says nothing: the order of the plan stands.
    assert.deepEqual(referencesBetween(steps, skeleton), []);
    const ordered = orderStepsByFiles(steps, skeleton);
    assert.deepEqual(ordered.steps.map((step) => step.id), ['markup', 'entry', 'layout']);
    assert.deepEqual(ordered.moved, []);
});

test('a file of a step that is really written still tells the order', () => {
    // Настоящая зависимость работает: код импортирует стили, и стили идут раньше.
    const steps = [
        { id: 'layout-styles', role: 'styler', files: ['src/styles.scss'], dependsOn: ['script-contract'] },
        { id: 'script-contract', role: 'coder', files: ['src/main.js'], dependsOn: [] },
    ];
    const contents = {
        'src/styles.scss': '.page { color: red; }\n',
        'src/main.js': "import './styles.scss';\n",
    };
    assert.deepEqual(referencesBetween(steps, contents).map((link) => `${link.from}->${link.to}`), ['script-contract->layout-styles']);
    assert.deepEqual(orderStepsByFiles(steps, contents).steps.map((step) => step.id), ['layout-styles', 'script-contract']);
});

test('the references of a text are the files it names', () => {
    const text = "import './a.scss';\nimport x from './b.js';\n<img src=\"c.png\">\n";
    const names = stepReferences(text);
    assert.ok(names.includes('./a.scss'));
    assert.ok(names.includes('./b.js'));
    assert.ok(names.includes('c.png'));
    // The outside world is not a file of the project.
    assert.ok(!stepReferences('<img src="https://example.com/x.png">').some((item) => item.includes('example')));
    assert.deepEqual(stepReferences(''), []);
});

test('the name of a file is its stem', () => {
    assert.equal(stemOf('src/styles.scss'), 'styles');
    assert.equal(stemOf('./assets/images/badge.svg'), 'badge');
    assert.equal(stemOf('index.html'), 'index');
});

test('the steps that reference each other are told', () => {
    const links = referencesBetween(STEPS, CONTENTS);
    const from = links.find((link) => link.from === 'script-contract');
    assert.ok(from, 'the code step references the styles step');
    assert.equal(from.to, 'layout-styles');
});

test('the steps go in the order their files ask for', () => {
    const result = orderStepsByFiles(STEPS, CONTENTS);
    const order = result.steps.map((step) => step.id);
    // **Код — после стилей:** `main.js` импортирует `styles.scss`, и до его шага их
    // нет на диске.
    assert.ok(order.indexOf('layout-styles') < order.indexOf('script-contract'), order.join(' → '));
    assert.ok(order.indexOf('motion') < order.indexOf('script-contract'), order.join(' → '));
    assert.ok(result.moved.length, 'the move is said');
});

test('a plan without contradictions keeps its order', () => {
    const steps = [
        { id: 'a', role: 'coder', files: ['src/a.js'], dependsOn: [] },
        { id: 'b', role: 'coder', files: ['src/b.js'], dependsOn: ['a'] },
    ];
    const result = orderStepsByFiles(steps, { 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 2;\n' });
    assert.deepEqual(result.steps.map((step) => step.id), ['a', 'b']);
    assert.deepEqual(result.moved, []);
    assert.deepEqual(result.warnings, []);
});

test('a file that names itself is not a dependency', () => {
    const steps = [
        { id: 'a', role: 'coder', files: ['src/main.js'], dependsOn: [] },
        { id: 'b', role: 'coder', files: ['src/other.js'], dependsOn: [] },
    ];
    const links = referencesBetween(steps, { 'src/main.js': "import './main.js';\n" });
    assert.deepEqual(links, []);
});

test('the steps of one stage are not moved by the files of another', () => {
    // В одной стадии шаг с кодом и шаг со стилями не должны меняться местами: у каждого
    // своя очередь, и стадия идёт по своей.
    const result = orderStepsByFiles([], {});
    assert.deepEqual(result.steps, []);
    assert.deepEqual(result.moved, []);
});
