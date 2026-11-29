/**
 * @file test/image-size.test.js
 * @module test/image-size
 * @purpose Tests of the size of a picture: it is read from the bytes, and the eyes are not asked.
 *
 *   В прогоне `P3RE` роль тратила ход на `magick identify -format "%wx%h %[channels]"`:
 *   отдельный процесс, отдельная программа, отдельная зависимость. У дома уже был
 *   `imageSize(bytes, mime)` — но не было инструмента, и не было SVG.
 *
 * @depends node:test, node:assert, agent/image-size
 * @ai.tags test, images, size, svg
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';

import { pictureSize, pictureSizes, svgSize, formatSize } from '../src/agent/image-size.js';

const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M+AFzCOKhhVMKoAAI9EBvBjYuZAAAAAElFTkSuQmCC',
    'base64',
);

test('the size of a vector is its viewBox and its width', () => {
    const size = svgSize('<svg width="24" height="24" viewBox="0 0 24 24" xmlns="x"/>');
    assert.equal(size.width, 24);
    assert.equal(size.height, 24);
    assert.equal(size.viewBox, '0 0 24 24');
    assert.equal(size.ratio, 1);
});

test('the viewBox gives the size even when the width is not there', () => {
    const size = svgSize('<svg viewBox="0 0 816 816" xmlns="x"/>');
    assert.equal(size.width, 816);
    assert.equal(size.height, 816);
    assert.equal(size.viewBox, '0 0 816 816');
});

test('a percentage width is no size', () => {
    // Процент говорит «сколько дадут», а не «сколько есть».
    const size = svgSize('<svg width="100%" height="100%" viewBox="0 0 10 20" xmlns="x"/>');
    assert.equal(size.width, null);
    assert.equal(size.height, null);
    // The viewBox is still known: по нему рисуют.
    assert.equal(size.viewBox, '0 0 10 20');
});

test('the size of a picture is read from its bytes', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-size-'));
    try {
        await writeFile(path.join(root, 'pic.png'), PNG);
        const size = await pictureSize(root, 'pic.png');
        assert.equal(size.width, 10);
        assert.equal(size.height, 10);
        assert.equal(size.bytes, PNG.length);
        assert.equal(size.error, null);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the size of a vector is read from its file', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-size-'));
    try {
        await writeFile(path.join(root, 'badge.svg'), '<svg width="220" height="220" viewBox="0 0 220 220" xmlns="x"/>');
        const size = await pictureSize(root, 'badge.svg');
        assert.equal(size.width, 220);
        assert.equal(size.height, 220);
        assert.equal(size.viewBox, '0 0 220 220');
        assert.equal(size.mime, 'image/svg+xml');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('a missing picture is said, not thrown', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-size-'));
    try {
        const size = await pictureSize(root, 'nothing.png');
        assert.equal(size.width, null);
        assert.ok(size.error, 'the reason is said');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('several pictures are read at once', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-size-'));
    try {
        await writeFile(path.join(root, 'a.png'), PNG);
        await writeFile(path.join(root, 'b.svg'), '<svg viewBox="0 0 50 25" xmlns="x"/>');
        const sizes = await pictureSizes(root, ['a.png', 'b.svg']);
        assert.equal(sizes.length, 2);
        assert.equal(sizes[0].width, 10);
        assert.equal(sizes[1].width, 50);
        assert.equal(sizes[1].height, 25);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the size is said in one line', () => {
    const line = formatSize({ path: 'a.png', width: 100, height: 50, ratio: 2, bytes: 12 });
    assert.match(line, /a\.png/);
    assert.match(line, /100×50/);
    assert.match(line, /12 байт/);
});
