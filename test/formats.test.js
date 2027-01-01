/**
 * @file test/formats.test.js
 * @module test/formats
 * @purpose Tests of the universal parser of the house.
 *
 *   Дом говорит на шести форматах: JSON, JSON5, JSON6, JSOX, TOON и YAML. Разбор должен
 *   понимать их все — и **отличать данные от прозы**, потому что свободный формат
 *   разбирает любую фразу в строку.
 *
 * @depends node:test, node:assert, shared/formats, shared/model-format
 * @ai.tags test, formats, parse, encode
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    FORMATS,
    parseData,
    encodeData,
    bestFormat,
    detectFormat,
    formatOf,
    uniformity,
    isStructured,
    fieldsOf,
} from '@u2ai/shared/formats';
import { encodeForModel, parseFromModel, formatHint, outputFormatFor } from '@u2ai/shared/model-format';

const SAMPLES = {
    json: '{"a":1,"b":[1,2],"c":{"d":"e"}}',
    json5: "{a:1, b:'x', /* c */ d:[1,2,],}",
    json6: '{a:1, b:\'x\', hex: 0xDEAD_beef, dec: 123_456,}',
    jsox: '{a:1, b:"x", c:[1,2,],}',
    yaml: 'a: 1\nb:\n  - x\n  - y\n',
    toon: 'users[2]{id,name}:\n  1,Ada\n  2,Bob\n',
};

test('the house knows six formats', () => {
    assert.deepEqual(FORMATS.map((format) => format.name), ['json', 'json5', 'json6', 'jsox', 'toon', 'yaml']);
});

test('every format is parsed', () => {
    for (const [name, text] of Object.entries(SAMPLES)) {
        const parsed = parseData(text);
        assert.equal(parsed.ok, true, `the format ${name} was not parsed`);
        assert.ok(parsed.value !== null, `the format ${name} gave nothing`);
    }
});

test('the parser says which format it found', () => {
    // Строгий JSON разбирается первым: если он разобрал, то это точно JSON.
    assert.equal(parseData('{"a": 1}').format, 'json');
    assert.equal(parseData("{a: 1}").format, 'json5');
    // YAML узнаётся по форме: без него JSOX съел бы `a: 1` как строку.
    assert.equal(parseData('a: 1\nb: 2\n').format, 'yaml');
    assert.equal(parseData(SAMPLES.toon).format, 'toon');
    // Свободные форматы разбирают одно и то же, и различаются не по значению, а по
    // грамматике: JSON5 понимает шестнадцатеричные числа так же, как JSON6. Побеждает
    // тот, кто строже, — и это правильно: значение одно и то же.
    const hex = '{a:1, hex: 0xFF,}';
    assert.equal(parseData(hex).format, 'json5');
    assert.deepEqual(parseData(hex).value, { a: 1, hex: 255 });
});

test('prose is not data', () => {
    // Свободный формат разбирает фразу в строку, и роль решила бы, что получила
    // структуру. Строка без структуры — это текст.
    for (const phrase of ['no plan here', 'The file is written.', 'I could not do it']) {
        const parsed = parseData(phrase);
        assert.equal(parsed.ok, false, `the phrase "${phrase}" was taken for data`);
    }
    // А настоящие данные разбираются.
    assert.equal(parseData('42').value, 42);
    assert.equal(parseData('null').value, null);
    assert.equal(parseData('"a string"').value, 'a string');
});

test('the shape of the text tells the format', () => {
    assert.equal(detectFormat('users[2]{id,name}:'), 'toon');
    assert.equal(detectFormat('a: 1\nb: 2'), 'yaml');
    assert.equal(detectFormat('{"a": 1}'), null);
    assert.equal(formatOf('{"a": 1}'), 'json');
});

test('the structure of the text is told from the prose', () => {
    assert.equal(isStructured('{"a": 1}', '{"a": 1}'), true);
    assert.equal(isStructured('a: 1\nb: 2', 'a: 1\nb: 2'), true);
    assert.equal(isStructured('a string', 'a string'), false);
    assert.equal(isStructured('two words here', 'two words here'), false);
});

test('every format writes, and the round trip holds', () => {
    const data = { users: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Bob' }], nested: { a: { b: 1 } } };
    /**
     * The comparison is by the value, and not by the text: JSON6 и JSOX сортируют ключи,
     * и это не поломка, а их свойство.
     * @param {unknown} a the first value
     * @param {unknown} b the second value
     * @returns {boolean}
     */
    const same = (a, b) => {
        if (a === b) return true;
        if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
        const ak = Object.keys(a).sort();
        const bk = Object.keys(b).sort();
        if (ak.length !== bk.length) return false;
        return ak.every((key, at) => bk[at] === key && same(a[key], b[key]));
    };
    for (const format of ['json', 'json5', 'json6', 'jsox', 'yaml', 'toon']) {
        const encoded = encodeData(data, format);
        assert.equal(encoded.ok, true, `the format ${format} did not write`);
        const back = parseData(encoded.text);
        assert.equal(back.ok, true, `the format ${format} was not read back`);
        assert.equal(same(back.value, data), true, `the round trip of ${format} broke`);
    }
});

test('the most advantageous format is chosen by the shape of the data', () => {
    // Однородная таблица: TOON складывает поля в заголовок и стоит втрое дешевле.
    const uniform = { users: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Bob' }, { id: 3, name: 'Cy' }] };
    const best = bestFormat(uniform);
    assert.equal(best.format, 'toon');
    assert.ok(best.size.toon < best.size.json, 'TOON is not smaller');

    // Неоднородные данные: TOON не складывает их, и выигрывает JSON5.
    const mixed = { rows: [{ a: 1, b: 2 }, { a: 3, c: 4 }] };
    assert.equal(bestFormat(mixed).format, 'json5');

    // Глубокая вложенность: TOON раздувает строку, и выигрывает JSON5.
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    assert.equal(bestFormat(deep).format, 'json5');
});

test('the uniformity of the data is told by the shape, and not by the keys', () => {
    // Вложенный объект, одинаковый у всех: TOON складывает его в заголовок.
    const forecast = {
        forecast: [
            { day: 'Mon', temp: { min: -2, max: 4 } },
            { day: 'Tue', temp: { min: 1, max: 7 } },
        ],
    };
    assert.equal(uniformity(forecast), 1);
    // Разные **поля** — это уже не таблица: заголовок не сложится.
    const different = { rows: [{ a: 1, b: 2 }, { a: 3, c: 4 }] };
    assert.ok(uniformity(different) < 1);
    // А пустая клетка — это клетка: у одного элемента значение есть, у другого `null`,
    // и поля у них **одни и те же**. Таблица остаётся таблицей.
    const withEmpty = { rows: [{ a: 1, b: null }, { a: 2, b: 'text' }] };
    assert.equal(uniformity(withEmpty), 1);
    // The fields of a row are its names, and not the types of their values.
    assert.equal(fieldsOf({ b: null, a: 1 }), 'a,b');
});

test('the data goes to the model in the format that is most advantageous', () => {
    const uniform = { users: [{ id: 1, name: 'Ada' }, { id: 2, name: 'Bob' }] };
    const encoded = encodeForModel(uniform);
    assert.equal(encoded.format, 'toon');
    assert.match(encoded.text, /users\[2\]\{id,name\}:/);
    // The format can be named, and the reason is told.
    const named = encodeForModel(uniform, { format: 'json5' });
    assert.equal(named.format, 'json5');
    assert.match(named.text, /users:/);
});

test('the answer of the model is read, and the prose is not data', () => {
    assert.equal(parseFromModel('{"a": 1}').value.a, 1);
    assert.equal(parseFromModel('a: 1\nb: 2\n').value.b, 2);
    assert.equal(parseFromModel(SAMPLES.toon).value.users.length, 2);
    // A phrase is not an answer: модуль говорит об этом прямо.
    const phrase = parseFromModel('no plan here');
    assert.equal(phrase.ok, false);
    assert.match(phrase.error, /no data/i);
});

test('the hint of the format tells the model how to write it', () => {
    assert.match(formatHint('toon'), /\[3\]\{id,title\}/);
    assert.match(formatHint('toon'), /root array/);
    assert.match(formatHint('toon'), /items\[3\]\{id,title\}/);
    assert.match(formatHint('json5'), /single-quoted/);
    assert.match(formatHint('json'), /JSON/);
});

test('the format of the answer is chosen by the shape of the schema', () => {
    // Схема с таблицей: у элементов несколько простых полей — это TOON.
    const table = {
        type: 'object',
        properties: {
            summary: { type: 'string' },
            steps: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: { id: { type: 'string' }, title: { type: 'string' } },
                },
            },
        },
    };
    assert.equal(outputFormatFor(table, {}), 'toon');

    // Схема без таблицы: формат остаётся JSON.
    const plain = { type: 'object', properties: { summary: { type: 'string' } } };
    assert.equal(outputFormatFor(plain, {}), null);

    // Вложенный объект в строке — это не простая ячейка, и TOON заголовок не сложит.
    const nested = {
        type: 'object',
        properties: {
            steps: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: { id: { type: 'string' }, meta: { type: 'object' } },
                },
            },
        },
    };
    assert.equal(outputFormatFor(nested, {}), null);

    // Оператор может задать формат сам.
    assert.equal(outputFormatFor(table, { models: { outputFormat: 'json5' } }), 'json5');
    // `auto` — это «выбери сам», а не «формат с именем auto».
    assert.equal(outputFormatFor(table, { models: { outputFormat: 'auto' } }), 'toon');
    assert.equal(outputFormatFor(null, {}), null);
});

test('the answer of a role that answers with text may come in TOON', async () => {
    const { buildResponsesBody } = await import('@u2ai/shared/openai-responses');
    // Роль без схемы отвечает текстом — формат там можно выбрать.
    const body = buildResponsesBody({
        model: 'test',
        instructions: 'Do the work.',
        input: 'Do it.',
        outputFormat: 'toon',
    });
    assert.match(body.instructions, /The answer is in TOON/);
    assert.match(body.instructions, /\[3\]\{id,title\}/);
    // The format of the answer is in the instructions, and the body says the text is free.
    assert.equal(body.text?.format?.type, 'text');

    // Роль со схемой отвечает вызовом инструмента: там формат не ставится.
    const withSchema = buildResponsesBody({
        model: 'test',
        instructions: 'Do the work.',
        input: 'Do it.',
        outputFormat: 'toon',
        schema: { type: 'object', properties: { summary: { type: 'string' } } },
    });
    assert.doesNotMatch(withSchema.instructions ?? '', /The answer is in TOON/);
});
