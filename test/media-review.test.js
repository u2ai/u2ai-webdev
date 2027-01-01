/**
 * @file test/media-review.test.js
 * @module test/media-review
 * @purpose The exceptional media review tool of the webdev: the frames of a media file go
 *          to openai/gpt-6.3-astra and the report comes back to the role.
 * @depends node:test, node:assert, agent/tools, agent/tool-specs
 * @ai.tags test, webdev, media, review, astra
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

import { createToolset } from '../src/agent/tools.js';
import { TOOL_SPECS, toolSpecs } from '../src/agent/tool-specs.js';
import { defaults } from '../src/config.js';
import { resolveRole } from '../src/roles/index.js';

test('review_media is in the catalog and belongs to the roles that look', () => {
    assert.ok(TOOL_SPECS.review_media);
    assert.equal(TOOL_SPECS.review_media.configKey, 'review_media');
    assert.equal(defaults.tools.review_media, true);
    const specs = toolSpecs(defaults.tools, { names: ['review_media'], role: 'builder' });
    assert.equal(specs.length, 1);
    assert.equal(specs[0].name, 'review_media');
    assert.deepEqual(specs[0].parameters.required, ['path']);
    assert.equal(toolSpecs({ review_media: false }, { names: ['review_media'] }).length, 0);
    assert.ok(resolveRole('builder', defaults).tools.includes('review_media'));
    assert.ok(resolveRole('reviewer', defaults).tools.includes('review_media'));
});

test('the webdev tool sends the frames to gpt-6.3-astra and returns the report', async () => {
    const solid = async (value) => await sharp(Buffer.alloc(8 * 8 * 4, value), {
        raw: { width: 8, height: 8, channels: 4 },
    }).png().toBuffer();
    const first = await solid(200);
    const second = await solid(100);
    const gif = await sharp([first, second], { join: { across: 1, animated: true } })
        .gif({ loop: 0, delay: [120, 80] })
        .toBuffer();
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-review-'));
    const seen = [];
    const client = {
        responses: {
            async create(body) {
                seen.push(body);
                return {
                    id: 'resp_review',
                    status: 'completed',
                    model: body.model,
                    output: [{
                        type: 'message',
                        content: [{
                            type: 'output_text',
                            text: JSON.stringify({
                                summary: 'The card flashes between two frames.',
                                problems: [{
                                    where: 'frame 1',
                                    what: 'The card loses its shadow.',
                                    why: 'The transition looks broken.',
                                    fix: 'Keep the shadow on the same layer.',
                                }],
                                tasks: [{
                                    title: 'Keep the shadow',
                                    detail: 'Check the transition of the card.',
                                    files: ['src/styles.scss'],
                                }],
                            }),
                        }],
                    }],
                    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
                };
            },
        },
    };
    try {
        await writeFile(path.join(root, 'clip.gif'), gif);
        const tools = createToolset({
            root,
            config: defaults,
            role: 'builder',
            seniorClient: client,
            seniorModel: 'openai/gpt-6.3-astra',
        });
        const out = await tools.execute('review_media', {
            path: 'clip.gif',
            question: 'Does the card flash?',
            frames: 2,
        });
        assert.equal(seen.length, 1);
        assert.equal(seen[0].model, 'openai/gpt-6.3-astra');
        assert.equal(seen[0].schemaName, 'media_review');
        const content = seen[0].input[0].content;
        const images = content.filter((part) => part.type === 'input_image');
        assert.equal(images.length, 2);
        assert.match(images[0].image_url, /^data:image\/png;base64,/);
        assert.match(out, /openai\/gpt-6\.3-astra/);
        assert.match(out, /card flashes between two frames/);
        assert.match(out, /Keep the shadow/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
