/**
 * @file test/code-vfs.test.js
 * @module test/code-vfs
 * @purpose Tests of the virtual file system of the sandbox and of the launchers of the
 *          house that turn its flag on.
 * @depends node:test, node:assert, node:path, node:fs/promises, shared/code-mode
 * @ai.tags test, code-mode, vfs, filesystem, launchers
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

import { runCodeModeWorker } from '../src/shared/code-mode.js';

/**
 * The directory of the bin of this package.
 * @returns {string}
 */
function binDir() {
    const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    return path.resolve(here, '..', 'bin');
}

test('the program may use the virtual file system', async () => {
    const report = await runCodeModeWorker({
        spec: {
            vfs: true,
            code: `
                if (!vfs.available) return { skipped: vfs.reason };
                await vfs.mkdir('/data', { recursive: true });
                await vfs.writeText('/data/hello.txt', 'Hello VFS');
                const text = await vfs.readText('/data/hello.txt');
                const listing = await vfs.readdir('/data');
                return { text, listing };
            `,
            tools: [],
        },
        onCall: async () => 'ok',
    });
    assert.equal(report.ok, true, report.error ?? '');
    if (report.value.skipped) {
        // The Node.js of this machine does not know the VFS: the program says so.
        assert.match(report.value.skipped, /not available/i);
        return;
    }
    assert.equal(report.value.text, 'Hello VFS');
    assert.deepEqual(report.value.listing, ['hello.txt']);
});

test('the launchers of the house turn the flag of the VFS on', async () => {
    // The launchers ask the version of Node.js first: the flag is unknown to the older
    // Node.js, and there it is a fatal error — в `NODE_OPTIONS` тоже.
    for (const name of ['ai-webdev.sh', 'ai-webdev.cmd', 'ai-webdev.ps1']) {
        const text = await readFile(path.join(binDir(), name), 'utf8');
        assert.match(text, /--experimental-vfs/, `${name} does not turn the flag of the VFS on`);
        // The version is asked before the flag is put.
        assert.match(text, /process\.versions\.node/, `${name} does not ask the version of Node.js`);
    }
});

test('the switch of the VFS is in the tools of the config', async () => {
    const { defaults } = await import('../src/config/defaults.js');
    // The switch is a boolean, and the boolean lives in `tools`: `limits` takes only
    // положительные целые.
    assert.equal(typeof defaults.tools.code_mode_vfs, 'boolean');
    // The law of three attempts lives in `limits`: it is a number.
    assert.equal(defaults.limits.codeModeAttempts, 3);
});
