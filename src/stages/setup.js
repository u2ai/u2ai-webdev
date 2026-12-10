/**
 * @file src/stages/setup.js
 * @module stages/setup
 * @purpose The environment of the project: the dependencies, the scripts and the proof that the
 *          project starts.
 *
 *   The stage asks the installer for the environment and then applies the deterministic part
 *   of the answer itself: the dependencies and the scripts go into `package.json`, the files
 *   that are named in the answer are written, and the readiness of the project is checked.
 *
 *   The check is honest: a project without the installed packages is not ready, and the stage
 *   says so instead of hiding it.
 *
 * @depends node:path, node:fs/promises, roles/index, stages/architect, stages/workspace,
 *          agent/fs-tools, agent/paths, cli/install
 * @usedBy stages/index, stages/markup, stages/coding, pipeline
 * @exports SETUP_FILE, detectPackageManager, ensureScaffold, hasEnvironment, applySetup,
 *          ensureStyleCompiler, installDependencies, setupReadiness, writeSetup, readSetup,
 *          setupStage, INSTALL_CORRECTION
 * @ai.tags stages, setup, dependencies
 * @ai.hint io
 * @ai.hint legacy-0.2
 * @changed 2026-11-13 Ported from the monolith: the setup is applied by the code, not only reported.
 */

import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { runRole } from '../roles/index.js';
import { writeTextFile } from '../agent/fs-tools.js';
import { saveDependency } from '../cli/install.js';
import { preparedScaffoldFiles, writePreparedScaffold, SCAFFOLD_VERSIONS } from '../generate/scaffold.js';
import { isWordPressKind } from '../generate/wordpress.js';
import { skeletonFiles } from '../generate/skeleton.js';
import { runProgram, BLOCKING_COMMANDS } from '../agent/programs.js';
import { architectureText } from './architect.js';
import { runId, runFile, writeJsonFile, readJsonFile } from './workspace.js';
import { writeFileAtomic } from '@u2ai/shared/house';

/** The name of the file of the setup inside the directory of the run. */
export const SETUP_FILE = 'setup.json';

/**
 * The correction of an installer that only described its work.
 *
 * The answer of the installer is the environment: the dependencies, the scripts and the files.
 * An answer with none of them is a plan, not an environment.
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const INSTALL_CORRECTION = 'Your answer names no dependency, no script and no file: that is a description of the work, not the work. Do it now — read the manifest of the project, add the dependencies and the scripts that the stack needs, and answer with them.';

/** The lock files that tell which package manager the project uses. */
const LOCK_FILES = Object.freeze([
    { file: 'pnpm-lock.yaml', manager: 'pnpm' },
    { file: 'yarn.lock', manager: 'yarn' },
    { file: 'bun.lockb', manager: 'bun' },
    { file: 'bun.lock', manager: 'bun' },
    { file: 'package-lock.json', manager: 'npm' },
    { file: 'npm-shrinkwrap.json', manager: 'npm' },
]);

/**
 * The package manager of the project, by its lock file.
 * @param {string} root
 * @returns {Promise<string>} the manager, or `none` when the project has no manifest
 * @exports
 * @ai.hint io
 */
export async function detectPackageManager(root) {
    for (const item of LOCK_FILES) {
        const found = await stat(path.join(root, item.file)).then((info) => info.isFile()).catch(() => false);
        if (found) return item.manager;
    }
    const manifest = await stat(path.join(root, 'package.json')).then((info) => info.isFile()).catch(() => false);
    return manifest ? 'npm' : 'none';
}

/**
 * Read the manifest of the project.
 * @param {string} root
 * @returns {Promise<{ manifest: object|null, text: string|null, exists: boolean }>}
 * @ai.hint io
 */
async function readManifest(root) {
    const file = path.join(root, 'package.json');
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) return { manifest: null, text: null, exists: false };
    try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return { manifest: null, text, exists: true };
        }
        return { manifest: parsed, text, exists: true };
    } catch {
        return { manifest: null, text, exists: true };
    }
}

/**
 * True when the answer of the installer holds an environment.
 *
 * The environment is the dependencies, the scripts and the files: an answer without them is a
 * description of the work.
 * @param {object} data
 * @returns {boolean}
 * @exports
 * @ai.hint pure
 */
export function hasEnvironment(data = {}) {
    const list = (value) => (Array.isArray(value) ? value.length : 0);
    return list(data.dependencies) + list(data.scripts) + list(data.files) > 0;
}

/**
 * The skeleton of the project: the manifest, the config of the bundler and the rules.
 *
 * A project without a manifest has no environment, and the environment is not a matter of
 * taste: the code writes the skeleton itself, with the stack of the architect, instead of
 * asking the model for it. A project that already has a manifest is left alone.
 *
 * **The skeleton of the source is written either way.** The manifest is the environment;
 * the source — the entry, the styles, the page — is the place the roles of the writing
 * extend. A project that has a manifest but no `src/main.js` still needs the skeleton of
 * the source: без него роль письма начинает каждый файл с нуля, и имена расходятся.
 *
 * @param {{ root: string, architecture?: object|null, kind?: string|null, tokens?: object[] }} request
 * @returns {Promise<{ written: string[], skipped: string[], scaffolded: boolean }>}
 * @exports
 * @ai.hint io
 */
export async function ensureScaffold({ root, architecture = null, kind = 'landing', tokens = [] } = {}) {
    const stack = architecture?.stack ?? {};

    // WordPress: the environment is WordPress itself, and the manifest of npm is not it.
    // The frame of the theme or of the plugin is written whether the project has a
    // `package.json` or not — the manifest of the block is the one of the editor of the
    // blocks, and the manifest of the theme is `composer.json`.
    if (isWordPressKind(kind)) {
        const files = preparedScaffoldFiles({
            kind,
            name: path.basename(root),
            framework: stack.framework ?? 'vanilla',
            scriptLanguage: stack.script ?? null,
            styleLanguage: stack.style ?? null,
            markup: stack.markup ?? null,
            tokens,
        });
        const result = await writePreparedScaffold(root, files);
        return { written: result.written, skipped: result.skipped, scaffolded: result.written.length > 0 };
    }

    const exists = await stat(path.join(root, 'package.json'))
        .then((info) => info.isFile())
        .catch(() => false);

    const scaffold = exists
        ? { written: [], skipped: ['package.json'], scaffolded: false }
        : { written: [], skipped: [], scaffolded: true };

    // The skeleton of the source: it is written whether the manifest is there or not.
    const source = skeletonFiles({
        kind,
        framework: stack.framework ?? 'vanilla',
        stack: { script: stack.script ?? null, style: stack.style ?? null, markup: stack.markup ?? null },
        tokens,
    });
    const written = await writePreparedScaffold(root, source);
    scaffold.written.push(...written.written);
    scaffold.skipped.push(...written.skipped);

    if (exists) return { ...scaffold, scaffolded: false };

    const files = preparedScaffoldFiles({
        kind,
        name: path.basename(root),
        framework: stack.framework ?? 'vanilla',
        scriptLanguage: stack.script ?? null,
        styleLanguage: stack.style ?? null,
        markup: stack.markup ?? null,
        tokens,
    });
    // The source of the skeleton is already written: the manifest and the bundler are what
    // is left of it.
    delete files['src/main.js'];
    delete files['src/main.ts'];
    delete files['src/main.jsx'];
    delete files['src/main.tsx'];
    delete files['src/styles.scss'];
    delete files['src/styles.css'];
    delete files['src/styles.less'];
    delete files['index.html'];
    const result = await writePreparedScaffold(root, files);
    return {
        written: [...scaffold.written, ...result.written],
        skipped: [...scaffold.skipped, ...result.skipped],
        scaffolded: true,
    };
}

/**
 * Apply the answer of the installer to the project.
 *
 * The dependencies and the scripts go into `package.json`; the files of the answer are written
 * when they are not there yet. Nothing is deleted, and a script that already exists is kept
 * unless `overwrite` says otherwise.
 *
 * @param {{ root: string, data: object, overwrite?: boolean, maxWriteBytes?: number }} request
 * @returns {Promise<{ manifest: object|null, manifestChanged: boolean, dependencies: string[],
 *   scripts: string[], files: string[], warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function applySetup({ root, data = {}, overwrite = false, maxWriteBytes = 4 * 1024 * 1024 } = {}) {
    const warnings = [];
    const dependencies = [];
    const scripts = [];
    const files = [];

    const { manifest, text, exists } = await readManifest(root);
    if (exists && !manifest) {
        warnings.push('package.json есть, но это не корректный JSON: зависимости не тронуты.');
    }
    const next = manifest ? { ...manifest } : (exists ? null : { name: 'app', version: '0.1.0', private: true });

    for (const item of Array.isArray(data.dependencies) ? data.dependencies : []) {
        const name = String(item?.name ?? '').trim();
        const version = String(item?.version ?? '').trim();
        if (!name || !version) {
            warnings.push('Зависимость без имени или версии пропущена.');
            continue;
        }
        if (!next) break;
        saveDependency({ manifest: next, name, specifier: version, dev: Boolean(item.dev) });
        dependencies.push(`${name}@${version}${item.dev ? ' (dev)' : ''}`);
    }

    for (const item of Array.isArray(data.scripts) ? data.scripts : []) {
        const name = String(item?.name ?? '').trim();
        const command = String(item?.command ?? '').trim();
        if (!name || !command) {
            warnings.push('Скрипт без имени или команды пропущен.');
            continue;
        }
        if (!next) break;
        next.scripts = next.scripts ?? {};
        if (next.scripts[name] && !overwrite) {
            warnings.push(`Скрипт "${name}" уже есть и не тронут.`);
            continue;
        }
        next.scripts[name] = command;
        scripts.push(`${name}: ${command}`);
    }

    for (const item of Array.isArray(data.files) ? data.files : []) {
        const rel = String(item?.path ?? '').trim();
        const content = typeof item?.content === 'string' ? item.content : null;
        if (!rel || content === null) {
            warnings.push('Файл без пути или содержимого пропущен.');
            continue;
        }
        if (path.basename(rel) === 'package.json') {
            files.push(rel);
            continue;
        }
        try {
            const written = await writeTextFile({
                root,
                file: rel,
                content,
                overwrite,
                maxBytes: maxWriteBytes,
                backupSlot: 'setup',
            });
            files.push(written.rel);
        } catch (error) {
            warnings.push(`Файл ${rel} не записан: ${error?.message ?? error}`);
        }
    }

    let manifestChanged = false;
    if (next && (dependencies.length || scripts.length)) {
        const before = text ?? '';
        const after = `${JSON.stringify(next, null, 2)}\n`;
        if (before !== after) {
            // The manifest is written whole: a run that dies in the middle leaves the old
            // manifest and not half of a new one.
            await writeFileAtomic(path.join(root, 'package.json'), after);
            manifestChanged = true;
        }
    }

    return { manifest: next, manifestChanged, dependencies, scripts, files, warnings };
}

/**
 * Ensure that the compiler of the styles is in the manifest of the project.
 *
 * The project that writes SCSS needs the `sass` of npm: without it the styles cannot be
 * compiled — neither by the build of the project nor by the stage of the build. The version
 * is the pinned one of the scaffold, and the package goes into the development
 * dependencies: the compiler is a tool of the project, not a part of it.
 * @param {{ root: string, styleLanguage?: string, version?: string }} request
 * @returns {Promise<{ added: string|null, manifest: object|null }>}
 * @exports
 * @ai.hint io
 */
export async function ensureStyleCompiler({ root, styleLanguage = '', version = SCAFFOLD_VERSIONS.sass } = {}) {
    const language = String(styleLanguage ?? '').trim().toLowerCase();
    if (language !== 'scss') return { added: null, manifest: null };
    const file = path.join(root, 'package.json');
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) return { added: null, manifest: null };
    let manifest = null;
    try {
        manifest = JSON.parse(text);
    } catch {
        return { added: null, manifest: null };
    }
    if (!manifest || typeof manifest !== 'object') return { added: null, manifest: null };
    const dev = manifest.devDependencies && typeof manifest.devDependencies === 'object' ? manifest.devDependencies : {};
    const prod = manifest.dependencies && typeof manifest.dependencies === 'object' ? manifest.dependencies : {};
    if (dev.sass || prod.sass) return { added: null, manifest };
    manifest.devDependencies = { ...dev, sass: version };
    await writeFileAtomic(file, `${JSON.stringify(manifest, null, 2)}\n`);
    return { added: `sass@${version} (dev)`, manifest };
}

/**
 * The packages of the manifest that are not on the disk.
 * @param {string} root
 * @param {object} manifest
 * @returns {Promise<string[]>}
 * @ai.hint io
 */
async function missingPackages(root, manifest) {
    const names = [
        ...Object.keys(manifest?.dependencies ?? {}),
        ...Object.keys(manifest?.devDependencies ?? {}),
    ];
    const missing = [];
    for (const name of names) {
        if (!name) continue;
        const found = await stat(path.join(root, 'node_modules', ...name.split('/')))
            .then((info) => info.isDirectory())
            .catch(() => false);
        if (!found) missing.push(name);
    }
    return missing;
}

/**
 * The package manager that installs: the one the project uses.
 *
 * Менеджер пакетов — это **факт о проекте**, а не мнение модели. Lock-файл говорит о нём
 * однозначно, и модель, ответившая `"none"`, не должна оставлять проект без
 * `node_modules`.
 *
 * Ответ модели учитывается только когда он называет **настоящего** менеджера: `none` и
 * пустая строка — это «не знаю», а не «менеджера нет».
 *
 * @param {unknown} said what the model said
 * @param {string} detected what the project says
 * @returns {string} the manager
 * @exports
 * @ai.hint pure
 */
export function managerOf(said, detected) {
    const names = ['npm', 'pnpm', 'yarn', 'bun'];
    const named = String(said ?? '').trim().toLowerCase();
    if (names.includes(named)) return named;
    const found = String(detected ?? '').trim().toLowerCase();
    return names.includes(found) ? found : 'npm';
}

/**
 * Install the dependencies of the project.
 *
 * The installation is not a matter of the model: the manifest says what the project needs,
 * and the package manager of the project puts it on the disk. The code runs it, so a
 * project without `node_modules` never leaves the setup stage.
 *
 * The `node_modules` of the project is checked against the manifest: a directory that is
 * there but does not hold every package of the manifest is not a reason to skip the
 * installation — the package that is missing is exactly what has to be installed.
 * @param {{ root: string, manager?: string, env?: object, timeoutMs?: number, force?: boolean }} request
 * @returns {Promise<{ ran: boolean, ok: boolean, manager: string, text: string, reason: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function installDependencies({ root, manager = 'npm', env = process.env, timeoutMs = 600_000, force = false } = {}) {
    const managerName = String(manager ?? '').trim() || 'npm';
    const modules = await stat(path.join(root, 'node_modules')).then((info) => info.isDirectory()).catch(() => false);
    if (modules && !force) {
        const { manifest } = await readManifest(root);
        const missing = await missingPackages(root, manifest);
        if (!missing.length) {
            return { ran: false, ok: true, manager: managerName, text: 'node_modules есть: установка не нужна.', reason: null };
        }
    }
    const commands = {
        npm: ['install', '--no-audit', '--no-fund'],
        pnpm: ['install'],
        yarn: ['install'],
        bun: ['install'],
    };
    const args = commands[managerName] ?? commands.npm;
    const result = await runProgram({ command: managerName, args, cwd: root, env, timeoutMs });
    return {
        ran: true,
        ok: result.ok,
        manager: managerName,
        text: result.text,
        reason: result.reason,
    };
}

/**
 * The commands of the installer that the house runs itself.
 *
 * Модель **объявляет** команды в ответе, и дом их **выполняет**. Это разделение труда:
 * модель знает, что нужно проекту (поставить пакет, собрать, проверить), а дом знает,
 * как это сделать безопасно — программа и её аргументы, без оболочки.
 *
 * Что дом **не** выполняет:
 *
 * - команды, которые ведут себя как сервер или наблюдатель: они не кончатся сами и
 *   держат прогон до таймаута;
 * - команды вне рабочего каталога: путь проверяется, как и у роли.
 *
 * @param {{ root: string, commands?: object[], env?: object, manager?: string,
 *   timeoutMs?: number }} request
 * @returns {Promise<Array<{ command: string, ok: boolean, text: string, reason: string|null }>>}
 * @exports
 * @ai.hint io
 */
export async function runSetupCommands({ root, commands = [], env = process.env, manager = 'npm', timeoutMs = 600_000 } = {}) {
    const out = [];
    for (const item of Array.isArray(commands) ? commands : []) {
        const command = String(item?.command ?? '').trim();
        const args = (Array.isArray(item?.args) ? item.args : []).map((value) => String(value));
        if (!command) continue;
        // Сервер и наблюдатель не кончатся сами: они держат прогон до таймаута.
        if (BLOCKING_COMMANDS.test([command, ...args].join(' '))) {
            out.push({ command, ok: false, text: '', reason: 'команда не заканчивается сама' });
            continue;
        }
        // Установка уже сделана кодом: повторный `npm install` только тратит время.
        if (isInstallCommand(command, args, manager)) continue;
        const result = await runProgram({ command, args, cwd: root, env, timeoutMs });
        out.push({
            command: [command, ...args].join(' '),
            ok: result.ok,
            text: result.text,
            reason: result.reason,
        });
    }
    return out;
}

/**
 * Is the command the installation of the dependencies?
 *
 * `npm install`, `npm i`, `pnpm install`, `yarn`, `bun install` — все они ставят
 * зависимости, и это делает код, а не объявленная команда.
 *
 * @param {string} command the program
 * @param {string[]} args the arguments
 * @param {string} manager the manager of the project
 * @returns {boolean}
 * @exports
 * @ai.hint pure
 */
export function isInstallCommand(command, args = [], manager = 'npm') {
    const name = String(command ?? '').trim().toLowerCase();
    const list = (Array.isArray(args) ? args : []).map((value) => String(value).trim().toLowerCase());
    const managers = ['npm', 'pnpm', 'yarn', 'bun'];
    if (!managers.includes(name)) return false;
    // `yarn` без аргументов — это установка, а `yarn build` — нет.
    if (name === 'yarn' && list.length === 0) return true;
    const first = list[0] ?? '';
    if (['install', 'i', 'add', 'ci'].includes(first)) return true;
    // `npm install -D vite` — это тоже установка, только с флагом.
    return first.startsWith('-') && list.some((item) => ['install', 'i'].includes(item));
}

/**
 * Check whether the project is ready to work.
 *
 * @param {string} root
 * @param {object} [config]
 * @returns {Promise<{ ok: boolean, checks: { id: string, ok: boolean, message: string }[] }>}
 * @exports
 * @ai.hint io
 */
export async function setupReadiness(root, config = {}) {
    const checks = [];
    /**
     * One check of the readiness.
     * @param {string} id
     * @param {boolean} ok
     * @param {string} message
     * @returns {void}
     * @ai.hint pure
     */
    const check = (id, ok, message) => checks.push({ id, ok, message });

    const { manifest, exists } = await readManifest(root);
    check('manifest', exists, exists ? 'package.json есть.' : 'package.json нет.');
    check('manifest-json', Boolean(manifest), manifest ? 'package.json корректен.' : 'package.json не прочитан.');

    const manager = await detectPackageManager(root);
    check('package-manager', manager !== 'none', `Менеджер пакетов: ${manager}.`);

    const modules = await stat(path.join(root, 'node_modules')).then((info) => info.isDirectory()).catch(() => false);
    check('node-modules', modules, modules ? 'node_modules есть.' : 'node_modules нет: зависимости не установлены.');

    const scripts = manifest?.scripts && typeof manifest.scripts === 'object' ? Object.keys(manifest.scripts) : [];
    check('scripts', scripts.length > 0, scripts.length ? `Скрипты: ${scripts.join(', ')}.` : 'Скриптов нет.');

    const entry = await stat(path.join(root, 'index.html')).then((info) => info.isFile()).catch(() => false);
    check('entry', entry, entry ? 'index.html есть.' : 'index.html нет.');

    const bridges = Object.entries(config?.bridges ?? {})
        .filter(([, value]) => value?.enabled !== false)
        .map(([name]) => name);
    check('bridges', true, bridges.length ? `Мосты включены: ${bridges.join(', ')}.` : 'Мосты выключены.');

    return { ok: checks.every((item) => item.ok), checks };
}

/**
 * The path of the setup of a run.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function setupPath(root, config = {}, id = null) {
    return runFile(root, config, id, SETUP_FILE);
}

/**
 * Write the setup of a run.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @param {object} setup
 * @returns {Promise<string>}
 * @exports
 * @ai.hint io
 */
export async function writeSetup(root, config = {}, id = null, setup = {}) {
    return await writeJsonFile(setupPath(root, config, id), setup);
}

/**
 * Read the setup of a run. A missing file gives null.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @returns {Promise<object|null>}
 * @exports
 * @ai.hint io
 */
export async function readSetup(root, config = {}, id = null) {
    return await readJsonFile(setupPath(root, config, id));
}

/**
 * The stage of the setup: the installer prepares the environment and the code applies it.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   architecture?: object|null, runId?: string|null, overwrite?: boolean,
 *   notify?: (event: object) => void, env?: object, runContext?: object|null, input?: object|null }} request
 * @returns {Promise<{ stage: string, ok: boolean, setup: object|null, applied: object|null,
 *   readiness: object, file: string|null, warnings: string[], turns: number, usage: object|null,
 *   runId: string }>}
 * @exports
 * @ai.hint io
 */
export async function setupStage({
    client,
    config = {},
    root = process.cwd(),
    task = '',
    plan = null,
    architecture = null,
    runId: id = null,
    overwrite = false,
    notify = () => {},
    env = process.env,
    runContext = null,
    input = null,
} = {}) {
    if (!client?.responses) throw new Error('Клиент API не передан.');

    const run = id ?? runId();
    const manager = await detectPackageManager(root);
    const brief = architecture ? architectureText(architecture) : '';
    const styleLanguage = String(
        architecture?.stack?.style ?? config?.stack?.styleLanguage ?? 'scss',
    ).trim().toLowerCase();

    // The skeleton of the project first: the manifest, the bundler and the rules.
    const scaffold = await ensureScaffold({ root, architecture });

    const blocks = [];
    if (task) blocks.push(String(task).trim());
    if (plan?.steps?.length) blocks.push(`The plan:\n${plan.steps.map((step) => `- ${step.id}: ${step.title}`).join('\n')}`);
    if (brief) blocks.push(brief);
    if (scaffold.scaffolded) {
        blocks.push(`The skeleton of the project is already written: ${scaffold.written.join(', ')}. Add what is missing: the dependencies, the scripts and the files that the stack needs.`);
    }

    // The files the project needs: the plan names them, and the environment has to be
    // ready for them. The installer does not do the steps of the plan — the roles of the
    // plan write the files, and the installer only prepares the ground for them.
    const wanted = [...new Set((Array.isArray(plan?.steps) ? plan.steps : []).flatMap((step) => step?.files ?? []))]
        .map((item) => String(item).trim())
        .filter(Boolean);
    if (wanted.length) {
        blocks.push(`The files of the plan: ${wanted.join(', ')}. The environment has to be ready for them: the compiler of the styles, the bundler and the scripts.`);
    }

    let result = await runRole({
        client,
        config,
        role: 'installer',
        input: blocks.join('\n\n'),
        context: {
            task: String(task ?? ''),
            step: null,
            brief,
            stack: config?.stack ?? {},
            packageManager: manager,
            project: root,
        },
        root,
        env,
        maxTurns: config?.stages?.setup?.maxTurns ?? null,
        notify,
        runContext,
        stage: 'setup',
        inputChannel: input,
    });

    // The installer that only described its work is asked to do it.
    if (result.data && !hasEnvironment(result.data)) {
        result = await runRole({
            client,
            config,
            role: 'installer',
            input: `${blocks.join('\n\n')}\n\n${INSTALL_CORRECTION}`,
            context: {
                task: String(task ?? ''),
                step: null,
                brief,
                stack: config?.stack ?? {},
                packageManager: manager,
                project: root,
            },
            root,
            env,
            maxTurns: config?.stages?.setup?.maxTurns ?? null,
            notify,
            runContext,
            stage: 'setup',
            inputChannel: input,
        });
    }

    if (!result.data) {
        // The skeleton is written even when the installer says nothing: the manifest and the
        // bundler are the environment of the project. The dependencies of that manifest are
        // installed by the code as well.
        const compiler = await ensureStyleCompiler({ root, styleLanguage });
        const install = await installDependencies({ root, manager, env });
        const readiness = await setupReadiness(root, config);
        const manifest = readiness.checks.find((item) => item.id === 'manifest')?.ok ?? false;
        const empty = {
            summary: '',
            packageManager: manager,
            dependencies: [],
            scripts: [],
            commands: [],
            notes: '',
            scaffold: { written: scaffold.written, skipped: scaffold.skipped },
            install: { ran: install.ran, ok: install.ok, manager: install.manager },
            applied: { dependencies: [], scripts: [], files: [], manifestChanged: false },
            readiness,
        };
        const file = await writeSetup(root, config, run, empty);
        const warnings = manifest
            ? ['Установщик не вернул окружение: остался только каркас проекта.']
            : ['Установщик не вернул окружение.'];
        if (compiler.added) warnings.push(`Компилятор стилей добавлен: ${compiler.added}.`);
        if (install.ran && !install.ok) {
            warnings.push(`Зависимости не установлены: ${install.reason ?? 'неизвестная причина'}.`);
        }
        return {
            stage: 'setup',
            ok: manifest,
            setup: empty,
            applied: null,
            readiness,
            file,
            warnings,
            turns: result.turns,
            usage: result.usage,
            runId: run,
        };
    }

    const data = result.data;
    const applied = await applySetup({ root, data, overwrite });

    // The compiler of the styles is a dependency of the project: the manifest names it, and
    // the package manager puts it on the disk.
    const compiler = await ensureStyleCompiler({ root, styleLanguage });
    if (compiler.added) {
        applied.dependencies.push(compiler.added);
        applied.warnings.push(`Компилятор стилей добавлен: ${compiler.added}.`);
    }

    // The dependencies go on the disk: the manifest says what the project needs, and the
    // package manager puts it there. The model does not install anything.
    //
    // **The package manager is not the model's decision.** It is a fact about the project:
    // the lock file tells it. The model answers `packageManager: "none"` when it is not
    // sure, and the house obeyed — and the project stayed without `node_modules`. The
    // answer of the model may only *confirm* the manager, and only when it names a real
    // one; otherwise the detected one wins.
    const install = await installDependencies({
        root,
        manager: managerOf(data.packageManager, manager),
        env,
    });
    if (install.ran && !install.ok) {
        applied.warnings.push(`Зависимости не установлены: ${install.reason ?? 'неизвестная причина'}.`);
    }

    // **Команды установщика — выполняются.** Модель описала `npm install` и `npm run build`
    // в ответе и не выполнила их: роль решила, что описать работу — значит сделать её.
    // Команда, которая объявлена и не выполнена, — это не команда, а обещание. Дом
    // выполняет их сам: программа и её аргументы названы точно, а оболочка не нужна.
    const commands = await runSetupCommands({
        root,
        commands: data.commands,
        env,
        manager: managerOf(data.packageManager, manager),
    });
    for (const item of commands) {
        if (!item.ok) applied.warnings.push(`Команда ${item.command} не прошла: ${item.reason ?? item.text}`);
    }

    const readiness = await setupReadiness(root, config);

    const setup = {
        summary: String(data.summary ?? '').trim(),
        packageManager: managerOf(data.packageManager, manager),
        dependencies: Array.isArray(data.dependencies) ? data.dependencies : [],
        scripts: Array.isArray(data.scripts) ? data.scripts : [],
        commands: Array.isArray(data.commands) ? data.commands : [],
        notes: String(data.notes ?? '').trim(),
        scaffold: { written: scaffold.written, skipped: scaffold.skipped },
        install: { ran: install.ran, ok: install.ok, manager: install.manager },
        applied: {
            dependencies: applied.dependencies,
            scripts: applied.scripts,
            files: applied.files,
            manifestChanged: applied.manifestChanged,
        },
        readiness,
    };

    const file = await writeSetup(root, config, run, setup);
    const warnings = [...applied.warnings];
    if (!readiness.ok) {
        const failed = readiness.checks.filter((item) => !item.ok).map((item) => item.message);
        warnings.push(...failed);
    }
    // The answer that does not fit the schema is kept, but it is reported.
    for (const problem of result.schemaProblems ?? []) warnings.push(`Ответ установщика не по схеме: ${problem}.`);

    return {
        stage: 'setup',
        ok: true,
        setup,
        applied,
        readiness,
        file,
        warnings,
        turns: result.turns,
        usage: result.usage,
        runId: run,
    };
}
