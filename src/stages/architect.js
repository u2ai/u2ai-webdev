/**
 * @file src/stages/architect.js
 * @module stages/architect
 * @purpose The structure of the project: the modules, their files, the tokens they share.
 *
 *   The architect reads the plan and the collected context and answers with the shape of the
 *   code. The answer is normalized against the enums of the config: a framework that the
 *   scaffold does not know is reported and replaced by the one of the config.
 *
 *   The result is written to the directory of the run and turned into the brief that the
 *   roles of the next stages read.
 *
 * @depends roles/index, inputs/index, stages/plan, stages/workspace, config/constants
 * @usedBy stages/index, stages/setup, stages/markup, stages/coding, stages/styling
 * @exports ARCHITECTURE_FILE, normalizeArchitecture, architectureText, writeArchitecture,
 *          readArchitecture, architectStage
 * @ai.tags stages, architecture, brief
 * @ai.hint io
 * @ai.hint legacy-0.2
 * @changed 2026-11-13 Ported from the monolith: the architecture is a file of the run.
 */

import { runRole, roleReason } from '../roles/index.js';
import { inputContext } from '../inputs/index.js';
import { readReferences } from '../inputs/references.js';
import { ENUMS } from '../config/constants.js';
import { planText } from './plan.js';
import { styleEntryOf } from './style-entry.js';
import { readScan, scanText } from './scan.js';
import { runId, runFile, writeJsonFile, readJsonFile } from './workspace.js';

/** The name of the file of the architecture inside the directory of the run. */
export const ARCHITECTURE_FILE = 'architecture.json';

/**
 * Pick the first of the values that the config allows.
 * @param {unknown} value
 * @param {string[]} allowed
 * @param {string} fallback
 * @param {string} where the name of the field, for the warning
 * @param {string[]} warnings
 * @returns {string}
 * @ai.hint pure
 */
function allowed(value, allowedValues, fallback, where, warnings) {
    const text = String(value ?? '').trim().toLowerCase();
    if (!text) return fallback;
    if (allowedValues.includes(text)) return text;
    // The scanner and the model may name a framework by its package (`@fest-lib/lure`)
    // or by its repository (`lur.e`); the alias is resolved before the fallback.
    const aliases = { 'lur.e': 'lure', 'lure.e': 'lure', '@fest-lib/lure': 'lure', 'fest-lib/lure': 'lure', 'lure.js': 'lure',
        'ssr.e': 'ssre', 'ssre.e': 'ssre', '@fest-lib/ssre': 'ssre', 'fest-lib/ssre': 'ssre', '@fest-lib/ssr.e': 'ssre' };
    if (aliases[text]) return aliases[text];
    warnings.push(`${where}: "${text}" не входит в список (${allowedValues.join(', ')}), взято "${fallback}".`);
    return fallback;
}

/**
 * Normalize the architecture of the model into the shape the stages read.
 * @param {object} data
 * @param {object} [config] the config, for the stack of the project
 * @param {object|null} [plan] the plan of the run: it names the stylesheet
 * @returns {{ summary: string, stack: object, modules: object[], tokens: object[], notes: string,
 *   warnings: string[] }}
 * @exports
 * @ai.hint pure
 */
export function normalizeArchitecture(data = {}, config = {}, plan = null) {
    const warnings = [];
    const stack = config?.stack ?? {};
    const source = data && typeof data === 'object' ? data : {};
    const rawStack = source.stack && typeof source.stack === 'object' ? source.stack : {};

    const normalizedStack = {
        framework: allowed(rawStack.framework, ENUMS.frontendFrameworks, stack.frontendFramework ?? 'vanilla', 'Стек: фреймворк', warnings),
        markup: allowed(rawStack.markup, ENUMS.markupLanguages, stack.markupLanguage ?? 'html', 'Стек: разметка', warnings),
        style: allowed(rawStack.style, ENUMS.styleLanguages, stack.styleLanguage ?? 'scss', 'Стек: стили', warnings),
        script: allowed(rawStack.script, ENUMS.scriptLanguages, stack.scriptLanguage ?? 'javascript', 'Стек: скрипты', warnings),
        iconSet: allowed(rawStack.iconSet, ENUMS.iconSets, stack.iconSet ?? 'auto', 'Стек: набор иконок', warnings),
    };

    const modules = (Array.isArray(source.modules) ? source.modules : []).map((module) => {
        const item = module && typeof module === 'object' ? module : {};
        const name = String(item.name ?? '').trim();
        const path = String(item.path ?? '').trim();
        if (!name) warnings.push('Модуль без имени пропущен.');
        if (!path) warnings.push(`Модуль ${name || 'без имени'}: нет пути к файлу.`);
        return {
            name: name || path || 'модуль',
            path,
            purpose: String(item.purpose ?? '').trim(),
            exports: Array.isArray(item.exports) ? item.exports.map((value) => String(value).trim()).filter(Boolean) : [],
            dependsOn: Array.isArray(item.dependsOn) ? item.dependsOn.map((value) => String(value).trim()).filter(Boolean) : [],
        };
    }).filter((module) => module.name);

    // The styles of the project: the plan names the file, and the language follows the file.
    // The architect does not rename what the plan named.
    const styles = styleEntryOf({ plan, architecture: { modules, stack: normalizedStack }, config });
    if (normalizedStack.style !== styles.language) {
        warnings.push(`Стек: стили: архитектура называет "${normalizedStack.style}", а стили пишут `
            + `${styles.source} — взято "${styles.language}".`);
        normalizedStack.style = styles.language;
    }

    const tokens = (Array.isArray(source.tokens) ? source.tokens : []).map((token) => {
        const item = token && typeof token === 'object' ? token : {};
        const name = String(item.name ?? '').trim().replace(/^--/, '');
        if (!name) warnings.push('Токен без имени пропущен.');
        return {
            name,
            value: String(item.value ?? '').trim(),
            kind: String(item.kind ?? 'color').trim().toLowerCase(),
        };
    }).filter((token) => token.name);

    // The states of the interface: the contract between the scripts and the styles. Без него
    // стили и скрипты узнают имена друг друга, читая файлы друг друга, — и ждут друг
    // друга, пока один из них не написан.
    const states = (Array.isArray(source.states) ? source.states : []).map((state) => {
        const item = state && typeof state === 'object' ? state : {};
        const name = String(item.name ?? '').trim();
        if (!name) warnings.push('Состояние без имени пропущен.');
        return {
            name,
            selector: String(item.selector ?? '').trim(),
            meaning: String(item.meaning ?? '').trim(),
        };
    }).filter((state) => state.name);

    // Имена частей разметки: классы и ID. Это контракт между разметкой, стилями и
    // скриптами: архитектор называет части, и остальные пишут по этим именам.
    const classes = (Array.isArray(source.classes) ? source.classes : []).map((item) => {
        const entry = item && typeof item === 'object' ? item : {};
        const name = String(entry.name ?? '').trim().replace(/^\./, '').replace(/^#/, '');
        if (!name) warnings.push('Имя части разметки без имени пропущено.');
        const kind = String(entry.kind ?? 'class').trim().toLowerCase() === 'id' ? 'id' : 'class';
        return {
            name,
            kind,
            purpose: String(entry.purpose ?? '').trim(),
        };
    }).filter((entry) => entry.name);

    return {
        summary: String(source.summary ?? '').trim(),
        stack: normalizedStack,
        modules,
        tokens,
        states,
        classes,
        notes: String(source.notes ?? '').trim(),
        styles,
        warnings,
    };
}

/**
 * The architecture as the brief the roles read.
 *
 * The brief names the stylesheet of the project: one file, one language. The roles that
 * touch the styles — the styler, the markup, the code — read the same name from here
 * instead of guessing one each.
 * @param {object} architecture
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function architectureText(architecture = {}) {
    const out = ['# The architecture of the project'];
    if (architecture.summary) out.push(architecture.summary, '');

    const stack = architecture.stack ?? {};
    out.push('## The stack');
    out.push(`- framework: ${stack.framework}`);
    out.push(`- markup: ${stack.markup}`);
    out.push(`- styles: ${stack.style}`);
    out.push(`- scripts: ${stack.script}`);
    out.push(`- icons: ${stack.iconSet}`);
    out.push('');

    const styles = architecture.styles ?? null;
    if (styles?.source) {
        out.push('## The styles of the project');
        out.push(`- the stylesheet of the project: \`${styles.source}\` (${styles.language}) — the file the styler writes`);
        if (styles.link && styles.link !== styles.source) {
            out.push(`- the compiled css of that stylesheet: \`${styles.link}\`. It is the artifact of the`
                + ' build, not a file of the project, and nobody writes it by hand');
        }
        out.push('- one stylesheet, one name: the roles that touch the styles use these paths, and'
            + ' nobody names another one');
        out.push('');
    }

    if (architecture.modules?.length) {
        out.push('## The modules');
        for (const module of architecture.modules) {
            out.push(`### ${module.name} — ${module.path}`);
            if (module.purpose) out.push(module.purpose);
            if (module.exports?.length) out.push(`- exports: ${module.exports.join(', ')}`);
            if (module.dependsOn?.length) out.push(`- needs: ${module.dependsOn.join(', ')}`);
            out.push('');
        }
    }

    if (architecture.tokens?.length) {
        out.push('## The tokens');
        for (const token of architecture.tokens) out.push(`- --${token.name}: ${token.value} (${token.kind})`);
        out.push('');
    }

    if (architecture.states?.length) {
        out.push('## The states of the interface');
        out.push('- These are the states of the interface: the scripts put them on the nodes, and the');
        out.push('  styles dress them. Both are written against this list, not against each other:');
        out.push('  the styles do not wait for the scripts, and the scripts do not wait for the styles.');
        for (const state of architecture.states) {
            const selector = state.selector ? ` (${state.selector})` : '';
            const meaning = state.meaning ? ` — ${state.meaning}` : '';
            out.push(`- ${state.name}${selector}${meaning}`);
        }
        out.push('');
    }

    if (architecture.classes?.length) {
        out.push('## The names of the parts of the markup');
        out.push('- These are the names of the parts of the page: the classes and the IDs.');
        out.push('  The markup writes them, the styles dress them, and the scripts put the');
        out.push('  states on them. All three are written against this list, not against each');
        out.push('  other — so a name that changes under the written code breaks the page.');
        for (const entry of architecture.classes) {
            const mark = entry.kind === 'id' ? `#${entry.name}` : `.${entry.name}`;
            const purpose = entry.purpose ? ` — ${entry.purpose}` : '';
            out.push(`- ${mark}${purpose}`);
        }
        out.push('');
    }

    if (architecture.notes) out.push('## The notes', architecture.notes, '');

    return out.join('\n').trim();
}

/**
 * The path of the architecture of a run.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function architecturePath(root, config = {}, id = null) {
    return runFile(root, config, id, ARCHITECTURE_FILE);
}

/**
 * Write the architecture of a run.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @param {object} architecture
 * @returns {Promise<string>}
 * @exports
 * @ai.hint io
 */
export async function writeArchitecture(root, config = {}, id = null, architecture = {}) {
    return await writeJsonFile(architecturePath(root, config, id), architecture);
}

/**
 * Read the architecture of a run. A missing file gives null.
 * @param {string} root
 * @param {object} config
 * @param {string} id
 * @returns {Promise<object|null>}
 * @exports
 * @ai.hint io
 */
export async function readArchitecture(root, config = {}, id = null) {
    return await readJsonFile(architecturePath(root, config, id));
}

/**
 * The stage of the architecture: the architect reads the plan and answers with the shape of
 * the code.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   inputs?: object|null, runId?: string|null, notify?: (event: object) => void, env?: object, input?: object|null }} request
 * @returns {Promise<{ stage: string, ok: boolean, architecture: object|null, brief: string,
 *   file: string|null, warnings: string[], turns: number, usage: object|null, runId: string }>}
 * @exports
 * @ai.hint io
 */
export async function architectStage({    client,
    config = {},
    root = process.cwd(),
    task = '',
    plan = null,
    inputs = null,
    runId: id = null,
    notify = () => {},
    env = process.env,
    runContext = null,
    input = null,
} = {}) {
    if (!client?.responses) throw new Error('Клиент API не передан.');

    const run = id ?? runId();
    const blocks = [];
    if (task) blocks.push(String(task).trim());
    const planBlock = plan ? planText(plan) : '';
    if (planBlock) blocks.push(planBlock);
    const inputBlock = inputs ? inputContext(inputs, { stack: config?.stack ?? null }) : '';
    if (inputBlock) blocks.push(inputBlock);
    // The survey of the project: the architect structures what is on the disk.
    const scan = await readScan(root, config, run);
    const survey = scan ? scanText(scan) : '';
    if (survey) blocks.push(survey);
    // The reference of the design: the architect sees the picture it has to structure.
    const reference = await readReferences(root, inputs?.references ?? []);

    const result = await runRole({
        client,
        config,
        role: 'architect',
        input: blocks.join('\n\n'),
        context: {
            task: String(task ?? ''),
            plan,
            stack: config?.stack ?? {},
            design: Boolean(inputBlock),
            survey,
            reference: reference.names,
            referenceSizes: reference.sizes,
        },
        root,
        env,
        maxTurns: config?.stages?.architect?.maxTurns ?? null,
        notify,
        parts: reference.parts,
        runContext,
        stage: 'architect',
        inputChannel: input,
    });

    if (!result.data) {
        return {
            stage: 'architect',
            ok: false,
            architecture: null,
            brief: '',
            file: null,
            // The stage says why the structure is not there: the reason of the role —
            // a refusal, a host that did not answer, or an answer without data — is the
            // only thing a reader of the progress can act on.
            warnings: [`Архитектор не вернул структуру проекта (${roleReason(result)}).`],
            turns: result.turns,
            usage: result.usage,
            runId: run,
        };
    }

    const architecture = normalizeArchitecture(result.data, config, plan);
    const file = await writeArchitecture(root, config, run, architecture);
    // The answer that does not fit the schema is kept, but it is reported.
    const schemaWarnings = (result.schemaProblems ?? []).map((problem) => `Структура не по схеме: ${problem}.`);
    return {
        stage: 'architect',
        ok: true,
        architecture,
        brief: architectureText(architecture),
        file,
        warnings: [...(architecture.warnings ?? []), ...schemaWarnings],
        turns: result.turns,
        usage: result.usage,
        runId: run,
    };
}
