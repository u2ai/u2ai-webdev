#!/usr/bin/env node
/**
 * @file scripts/sync-code-mode.mjs
 * @module scripts/sync-code-mode
 * @purpose Copy the shared Code Mode modules of the house from the package that owns them.
 *
 *   The modules of Code Mode live in `@u2ai/subagent` and are vendored into the other
 *   packages, the way the house vendors `shared/worker.js` and `access/ramdisk.js`. The
 *   copies differ in three places, and each one is a line of this script:
 *
 *   - the import of the ramdisk — the server keeps it two levels up;
 *   - the name of the file of the sandbox in `bin/`;
 *   - the way from the module to the root of the package — the server is one level deeper.
 *
 *   The script copies the file and applies those three differences. It never invents a
 *   difference: a line that is not in the list below is an error, and the copy is not made.
 *
 * @depends node:fs/promises, node:path, node:url
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const house = path.resolve(root, '..', 'u2ai-subagent');

/**
 * The packages of the house that keep a copy of the modules of Code Mode.
 *
 * Each entry says where the copy lives and what has to be different in it.
 */
const COPIES = [
    {
        package: 'u2ai-webdev',
        target: 'src/shared',
        entryName: 'ai-webdev-code-mode-worker.js',
        ramdiskImport: '../access/ramdisk.js',
        agentImport: '../shared/code-mode.js',
        cacheImport: '../shared/code-cache.js',
        depth: ['..', '..'],
    },
    {
        package: 'u2ai-server',
        target: 'src/shared/house',
        entryName: 'ai-serve-code-mode-worker.js',
        ramdiskImport: '../../access/ramdisk.js',
        // **Путь к модулю песка у сервера свой.** Он держит общие модули дома в
        // `src/shared/house/`, и его копия агента ссылается именно туда.
        agentImport: '../shared/house/code-mode.js',
        // **Путь к модулю кеша у сервера свой** — он держит общие модули дома в
        // `src/shared/house/`, и копия агента ссылается именно туда.
        cacheImport: '../shared/house/code-cache.js',
        depth: ['..', '..', '..'],
    },
    {
        package: 'u2ai-images',
        target: 'src/shared',
        entryName: 'ai-image-code-mode-worker.js',
        ramdiskImport: '../access/ramdisk.js',
        agentImport: '../shared/code-mode.js',
        cacheImport: '../shared/code-cache.js',
        depth: ['..', '..'],
    },
    {
        package: 'u2ai-measurer',
        target: 'src/shared',
        entryName: 'ai-measure-code-mode-worker.js',
        ramdiskImport: '../access/ramdisk.js',
        agentImport: '../shared/code-mode.js',
        cacheImport: '../shared/code-cache.js',
        depth: ['..', '..'],
        // **Бюджет хода с программой у измерителя свой.** Ход чтения в измерителе
        // беднее: роль читает много мелочей, и уменьшенный бюджет дома (cap / 6.4)
        // обрезает его слишком рано.
        readBudgetFormula: [
            'if (!writing) return Math.max(4, Math.floor(cap / 6.4));',
            'if (!writing) return Math.max(4, Math.floor(cap / 8));',
        ],
    },
    {
        package: 'u2ai-decomposer',
        target: 'src/shared',
        entryName: 'ai-decompose-code-mode-worker.js',
        ramdiskImport: '../access/ramdisk.js',
        agentImport: '../shared/code-mode.js',
        cacheImport: '../shared/code-cache.js',
        depth: ['..', '..'],
        // **Бюджет хода с программой у декомпозера свой.** Формула дома (плавная
        // кривая к потолку) даёт декомпозеру вчетверо больше, чем нужно: у него
        // программа короткая, а потолок — общий. Своя формула — линейная, и ход
        // получает ровно в два раза больше потолка, не больше. Ход чтения — тоже
        // свой: cap / 8 вместо cap / 6.4.
        budgetFormula: [
            "const room = Math.round(Math.pow((Math.min(Math.floor(cap * mult), ceiling)) / ceiling, 1 / 1.5) * ceiling);",
            "const room = Math.min(Math.floor(cap * mult), ceiling);",
        ],
        readBudgetFormula: [
            'if (!writing) return Math.max(4, Math.floor(cap / 6.4));',
            'if (!writing) return Math.max(4, Math.floor(cap / 8));',
        ],
    },
];

/** The modules of Code Mode. */
const MODULES = ['code-mode.js', 'code-libraries.js', 'code-cache.js', 'code-math.js', 'code-pixels.js', 'code-colors.js', 'code-formats.js', 'code-vfs.js'];

/**
 * The modules of the formats: общий парсер дома.
 *
 * Они не относятся к Code Mode, но живут в том же `shared/` и так же расходятся по
 * пакетам: разница только в том, откуда пакет берёт свои зависимости.
 *
 * **Владелец — `u2ai-webdev`:** парсер родился вместе с формами ролей и с домом,
 * который читает его ответы. Модули Code Mode остаются у `u2ai-subagent`.
 */
const FORMAT_MODULES = ['formats.js', 'model-format.js'];

/** The package that owns the modules of the formats. */
const FORMAT_OWNER = 'u2ai-webdev';

/**
 * The agent module of Code Mode: the tool, the note and the runner.
 *
 * It is copied too, and the only difference is the path of the module of the sandbox.
 */
const AGENT_MODULE = 'code-mode.js';

/**
 * The agent modules of Code Mode: починка программы и кеш.
 *
 * `code-repair.js` — закон трёх попыток: программу чинит модель. `code-cache.js` лежит
 * в `shared/`, а не здесь: это общий кеш программ, и он нужен всем пакетам одинаково.
 */
const AGENT_MODULES = ['code-mode.js', 'code-repair.js'];

/**
 * The differences of one copy, as the pairs of the text that is found and the text that
 * takes its place.
 *
 * A pair that is not found is an error: the owner of the module changed, and the copy must
 * not be made blindly.
 *
 * @param {object} copy the description of the copy
 * @param {string} name the name of the module
 * @returns {Array<[string, string]>}
 */
function differences(copy, name) {
    // The module of the libraries does not know the sandbox and the ramdisk: it only
    // holds the bridge to them, and it is the same in every package.
    if (name !== 'code-mode.js') return [];
    return [
        [
            "import { createRamdiskFileSystem, createSharedByteCache, allocateMemory, RAMDISK_LIMITS } from '../access/ramdisk.js';",
            `import { createRamdiskFileSystem, createSharedByteCache, allocateMemory, RAMDISK_LIMITS } from '${copy.ramdiskImport}';`,
        ],
        [
            "const CODE_MODE_ENTRY_NAME = 'ai-code-mode-worker.js';",
            `const CODE_MODE_ENTRY_NAME = '${copy.entryName}';`,
        ],
        [
            "const CODE_MODE_ENTRY_DEPTH = ['..', '..'];",
            `const CODE_MODE_ENTRY_DEPTH = [${copy.depth.map((part) => `'${part}'`).join(', ')}];`,
        ],
    ];
}

/**
 * The differences of the agent module: the path of the module of the sandbox.
 *
 * У пакета может быть и своя разница — своя формула бюджета хода с программой.
 *
 * @param {object} copy the description of the copy
 * @param {string} [name] the name of the module: у модуля починки своего пути нет
 * @returns {Array<[string, string]>}
 */
function agentDifferences(copy, name = AGENT_MODULE) {
    // Путь к модулю песка в копии пакета: свой у сервера, общий у остальных.
    const houseImport = "import { CODE_MODE_LIMITS, runCodeModeWorker, createCodeModeSpec } from '../shared/code-mode.js';";
    const ownImport = `import { CODE_MODE_LIMITS, runCodeModeWorker, createCodeModeSpec } from '${copy.agentImport}';`;
    const list = [
        [
            houseImport,
            ownImport,
        ],
    ];
    // **Путь к модулю кеша.** Он лежит рядом с модулем песка, и у сервера он свой:
    // общие модули дома у него в `src/shared/house/`.
    if (name === AGENT_MODULE && copy.cacheImport) {
        list.push([
            "import { createCodeCache, codeCacheKey, codeCacheStats } from '../shared/code-cache.js';",
            `import { createCodeCache, codeCacheKey, codeCacheStats } from '${copy.cacheImport}';`,
        ]);
    }
    // Модуль починки программы не знает песка: он только спрашивает модель. У него
    // своих различий нет, и применять к нему путь песка нельзя.
    if (name !== AGENT_MODULE) return [];
    if (Array.isArray(copy.budgetFormula)) {
        // Разница в обе стороны: формула дома может ещё стоять в копии, а может уже
        // быть заменена — и тогда её надо найти, чтобы поставить формулу пакета.
        list.push([
            "const room = Math.round(Math.pow((Math.min(Math.floor(cap * mult), ceiling)) / ceiling, 1 / 1.5) * ceiling);",
            copy.budgetFormula[1],
        ]);
    }
    if (Array.isArray(copy.readBudgetFormula)) {
        // **Ход чтения.** Та же логика: формула дома может ещё стоять в копии, а может
        // уже быть заменена — и тогда её надо найти, чтобы поставить формулу пакета.
        list.push([
            copy.readBudgetFormula[0],
            copy.readBudgetFormula[1],
        ]);
    }
    return list;
}

let changed = 0;
for (const copy of COPIES) {
    for (const name of MODULES) {
        const source = path.join(house, 'src', 'shared', name);
        const target = path.join(root, '..', copy.package, copy.target, name);
        let text = await readFile(source, 'utf8');
        for (const [from, to] of differences(copy, name)) {
            if (!text.includes(from)) {
                console.error(`the copy of ${name} for ${copy.package} is out of date: the line is not there:`);
                console.error(`  ${from}`);
                process.exit(1);
            }
            text = text.replace(from, to);
        }
        const current = await readFile(target, 'utf8').catch(() => null);
        if (current === text) continue;
        await writeFile(target, text, 'utf8');
        console.log(`updated ${copy.package}/${copy.target}/${name}`);
        changed += 1;
    }
    // The agent modules of Code Mode: the tool, the note, the runner and the repair.
    for (const agentModule of AGENT_MODULES) {
        const agentSource = path.join(house, 'src', 'agent', agentModule);
        const agentTarget = path.join(root, '..', copy.package, 'src', 'agent', agentModule);
        let agentText = await readFile(agentSource, 'utf8');
        const currentAgent = await readFile(agentTarget, 'utf8').catch(() => null);
        // Разница пакета применяется к **исходнику**: он несёт форму дома, а копия
        // пакета — форму пакета. Разница, что уже стоит в копии, повторно не применяется:
        // иначе получилось бы «дом → пакет → дом», и копия мерцала бы между прогонами.
        for (const [from, to] of agentDifferences(copy, agentModule)) {
            // Разница применяется к исходнику: он несёт форму дома, а копия пакета — форму
            // пакета. Если нужная форма уже стоит в копии, исходник приводится к ней же:
            // иначе вышло бы «дом → пакет → дом», и копия мерцала бы между прогонами.
            const alreadyThere = currentAgent !== null && String(currentAgent).includes(to);
            if (alreadyThere) {
                if (agentText.includes(from)) agentText = agentText.replace(from, to);
                continue;
            }
            if (!agentText.includes(from)) {
                console.error(`the copy of the agent module ${agentModule} for ${copy.package} is out of date:`);
                console.error(`  ${from}`);
                process.exit(1);
            }
            agentText = agentText.replace(from, to);
        }
        if (currentAgent !== agentText) {
            await writeFile(agentTarget, agentText, 'utf8');
            console.log(`updated ${copy.package}/src/agent/${agentModule}`);
            changed += 1;
        }
    }
    // The parser of the formats: он одинаков во всех пакетах, и разница только в том,
    // откуда пакет берёт свои зависимости — а они у него свои.
    //
    // **Владелец модулей форматов — `u2ai-webdev`**, а не `u2ai-subagent`: парсер
    // родился здесь, вместе с формами ролей и с домом, который читает его ответы.
    // Модули Code Mode остаются у `u2ai-subagent` — их писали там.
    if (copy.package === FORMAT_OWNER) continue;
    for (const name of FORMAT_MODULES) {
        const formatSource = path.join(root, 'src', 'shared', name);
        const formatTarget = path.join(root, '..', copy.package, copy.target, name);
        const formatText = await readFile(formatSource, 'utf8');
        const currentFormat = await readFile(formatTarget, 'utf8').catch(() => null);
        if (currentFormat === formatText) continue;
        await writeFile(formatTarget, formatText, 'utf8');
        console.log(`updated ${copy.package}/${copy.target}/${name}`);
        changed += 1;
    }
}
// Владелец форматов — `u2ai-webdev`: его копия в `u2ai-subagent` обновляется отдельно,
// потому что у того пакета свой путь к `shared/`.
const ownerTarget = path.join(root, '..', 'u2ai-subagent', 'src', 'shared');
for (const name of FORMAT_MODULES) {
    const formatSource = path.join(root, 'src', 'shared', name);
    const formatTarget = path.join(ownerTarget, name);
    const formatText = await readFile(formatSource, 'utf8');
    const currentFormat = await readFile(formatTarget, 'utf8').catch(() => null);
    if (currentFormat === formatText) continue;
    await writeFile(formatTarget, formatText, 'utf8');
    console.log(`updated u2ai-subagent/src/shared/${name}`);
    changed += 1;
}
console.log(changed ? `${changed} file(s) updated.` : 'the copies are up to date.');
