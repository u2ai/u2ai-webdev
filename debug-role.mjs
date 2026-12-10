import { mockApi, schemaAnswer } from './test/helpers/role-api.js';
import { createClient } from './src/openai/client.js';
import { runRole } from './src/roles/index.js';
import { defaults } from './src/config/defaults.js';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-review-tools-'));
const home = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-review-home-'));
const client = await mockApi([schemaAnswer('review', {
    verdict: 'pass',
    scores: { fidelity: 100, completeness: 100, accessibility: 100, quality: 100 },
    issues: [],
    summary: 'The step is good.',
    recommendations: [],
})]);
const config = structuredClone(defaults);
config.backends = [{ baseURL: client.url, apiKey: 'test-key' }];
config.roles.reviewer.tools = ['run_command', 'mcp:browser'];
const apiClient = await createClient({ config, env: { HOME: home, USERPROFILE: home } });
await runRole({
    client: apiClient,
    config,
    role: 'reviewer',
    input: 'Review the step.',
    context: { step: { id: 'review-1', title: 'Review', files: [] } },
    root,
    env: { HOME: home, USERPROFILE: home },
    requireFiles: false,
});
console.log('requests:', client.requests.length);
for (const [index, request] of client.requests.entries()) {
    console.log(index, 'tools:', (request.tools ?? []).map((t) => t.name).join(','), '| text:', JSON.stringify(request.text?.format?.name ?? null));
}
await client.close();
