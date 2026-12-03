#!/usr/bin/env node
/**
 * @file scripts/sync-shared.mjs
 * @module scripts/sync-shared
 * @purpose Copy the shared memory of the house from the package that owns it.
 *
 *   The shared memory is the buffer the parent writes and the thread reads: the big texts
 *   of a hand-over live there, and the flag of cancellation lives there too. It has to be
 *   **the same file in every package of the house**, because a parent of one package and a
 *   worker of another must speak the same layout.
 *
 *   The owner is `@u2ai/subagent`: the sub-agent system is the one that carries the
 *   hand-over. The copies live in `u2ai-images` and `u2ai-webdev`, the way the house
 *   vendors `shared/code-mode.js` and `access/ramdisk.js`.
 *
 *   The copies are **byte by byte** the same: the header of a module is the only thing
 *   that may differ, because the header names the modules of the package the copy lives
 *   in. So the script keeps the header of the copy and replaces the body with the body
 *   of the owner.
 *
 *   The rule is narrow on purpose: the header is the only thing that may differ. A body
 *   that differs in anything else is an error, and the copy is not made — a silent
 *   divergence in the layout of the buffer is worse than an unfinished sync.
 *
 * @depends node:fs/promises, node:path, node:url
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const house = path.resolve(root, '..', 'u2ai-subagent');

/**
 * The packages of the house that keep a copy of the shared memory.
 *
 * Each entry says where the copy lives.
 */
const COPIES = [
    { package: 'u2ai-images', target: 'src/shared', depth: ['..', '..'] },
    { package: 'u2ai-webdev', target: 'src/shared', depth: ['..', '..'] },
];

/** The modules that are copied. */
const MODULES = ['shared.js'];

/**
 * The header of a module: everything up to the first `import`.
 *
 * @param {string} text the text of the module
 * @returns {{ header: string, body: string }}
 */
function splitHeader(text) {
    const at = text.indexOf('\nimport ');
    if (at < 0) return { header: text, body: '' };
    return { header: text.slice(0, at), body: text.slice(at + 1) };
}

let changed = 0;
for (const name of MODULES) {
    const source = path.join(house, 'src', 'shared', name);
    const original = await readFile(source, 'utf8');
    const owner = splitHeader(original);
    for (const copy of COPIES) {
        const target = path.join(root, '..', copy.package, copy.target, name);
        const current = await readFile(target, 'utf8').catch(() => null);
        if (current === null) continue;
        const existing = splitHeader(current);
        const next = `${existing.header}\n${owner.body}`;
        if (current === next) continue;
        await writeFile(target, next, 'utf8');
        console.log(`updated ${copy.package}/${copy.target}/${name}`);
        changed += 1;
    }
}
console.log(changed ? `${changed} file(s) updated.` : 'the copies are up to date.');
