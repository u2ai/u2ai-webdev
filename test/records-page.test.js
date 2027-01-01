/**
 * @file test/records-page.test.js
 * @module test/records-page
 * @purpose The recording of a page of the project: the tool in the catalogue and the recording
 *          flow without launching the browser.
 * @depends node:test, node:assert, stages/vision, agent/tool-specs
 * @ai.tags test, webdev, browser, recording, ego
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';

import { recordPage } from '../src/stages/vision.js';
import { TOOL_SPECS, configKeyFor, enabledToolNames } from '../src/agent/tool-specs.js';

test('record_page is in the catalogue of the roles and belongs to the browser switch', () => {
    const spec = TOOL_SPECS.record_page;
    assert.ok(spec);
    assert.equal(spec.configKey, 'browser');
    assert.equal(configKeyFor('record_page'), 'browser');
    assert.equal(enabledToolNames({ browser: false }, { role: 'animator' }).includes('record_page'), false);
    assert.equal(enabledToolNames({ browser: true }, { role: 'animator' }).includes('record_page'), true);
    assert.match(spec.description, /Ego browser/);
    assert.match(spec.description, /gpt-6\.3-astra/);
    assert.match(spec.description, /Gemini/);
    for (const key of ['path', 'url', 'output', 'duration_ms', 'width', 'height', 'review', 'model', 'question']) {
        assert.ok(key in spec.parameters.properties, `the argument ${key} is described`);
    }
});

test('the recording serves the project page and names the movie inside the working directory', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-record-'));
    try {
        await writeFile(path.join(root, 'index.html'), '<!doctype html><html><body><div>Page</div></body></html>', 'utf8');
        let seen = null;
        const recorded = await recordPage({
            root,
            config: { browser: { viewport: { width: 900, height: 500 } } },
            durationMs: 1000,
            record: async (request) => {
                seen = request;
                return {
                    path: request.output,
                    bytes: 321,
                    frames: 12,
                    duration: 1000,
                    width: request.width,
                    height: request.height,
                    format: 'webm',
                    engine: 'ego-browser',
                };
            },
        });
        assert.ok(seen);
        assert.match(seen.url, /^http:\/\/127\.0\.0\.1:\d+\/index\.html$/);
        assert.equal(seen.width, 900);
        assert.equal(seen.height, 500);
        assert.match(recorded.rel, /^\.ai\/shots\/page-[a-z0-9]+\.webm$/);
        assert.equal(recorded.abs, seen.output);
        assert.equal(recorded.frames, 12);
        assert.equal(recorded.engine, 'ego-browser');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('the recording accepts an explicit page and refuses a non-HTML file', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-record-'));
    try {
        await writeFile(path.join(root, 'scene.html'), '<!doctype html><html><body><canvas></canvas></body></html>', 'utf8');
        const recorded = await recordPage({
            root,
            page: 'scene.html',
            output: 'clips/scene.webm',
            record: async (request) => ({
                path: request.output,
                bytes: 10,
                frames: 2,
                duration: 300,
                width: 1280,
                height: 720,
                format: 'webm',
                engine: 'ego-browser',
            }),
        });
        assert.equal(recorded.rel, 'clips/scene.webm');
        await assert.rejects(
            () => recordPage({ root, page: 'styles.css', record: async () => ({}) }),
            /HTML-страницу/,
        );
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
