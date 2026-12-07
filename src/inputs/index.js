/**
 * @file src/inputs/index.js
 * @module inputs/index
 * @purpose Collect the inputs of a run into one context the roles read.
 *
 *   The context is the sum of the parts: the task, the essence of the task, the design
 *   direction, the measurements, the palette, the tokens, the instructions of the project
 *   and the pictures. Every part says whether it was found, and the conflicts between the
 *   parts are reported rather than resolved silently — except the tokens of the stylesheet,
 *   which win over the document.
 *
 * @depends node:path, node:fs/promises, inputs/design-md, inputs/measurements, inputs/palette,
 *          inputs/tokens, inputs/assets, inputs/references, inputs/candidates, config/paths
 * @usedBy stages/collect, stages/index
 * @exports collectEssence, collectBrief, collectInputs, inputContext, inputSummary, mergeInputs
 * @ai.tags inputs, context
 * @ai.hint io
 * @changed 2026-11-15 The essence of the task: the files of `inputs.extra` (`--input`).
 * @changed 2026-11-15 The paths of the inputs are lists of candidates: the first file that
 *                       is there is the input, and the found path is kept.
 */

import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseDesignMd, designConflicts } from './design-md.js';
import { parseMeasurements, summarizeMeasurements } from './measurements.js';
import { parsePalette, paletteTokens } from './palette.js';
import { parseTokensCss, cssConflicts } from './tokens.js';
import { collectAssetFiles, readProjectInstructions } from './assets.js';
import { findReferences } from './references.js';
import { findInput, findContractInput, inputCandidates } from './candidates.js';
import { stockInstructions, structureText } from '../config/instructions.js';
import { encodeForModel } from '@u2ai/shared/model-format';

/**
 * A block of data for the model, in the format that is most advantageous.
 *
 * Список элементов — это **таблица**, и таблица читается дешевле в TOON: поля складываются
 * в строку заголовка, и повторяющиеся имена не пишутся в каждой строке. На реальных
 * измерениях это 3 271 символ против 4 214 — пятнадцать процентов экономии на одном
 * блоке, и блок этот едет в каждый ход каждой роли.
 *
 * Но таблица годится не всякая: у элементов должны быть **одни и те же поля**, иначе
 * TOON не сложит их в заголовок. Поэтому дом сравнивает формы и, если они разные,
 * оставляет обычный текст — он читается и всегда понятен.
 *
 * @param {object[]} rows the rows of the table
 * @param {string} title the title of the block
 * @param {string} [note] a line under the title
 * @returns {string} the block
 * @exports
 * @ai.hint pure
 */
export function tableBlock(rows, title, note = '') {
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return '';
    const head = [title, note].filter(Boolean).join('\n');
    // Форма у всех одна? Тогда это таблица, и TOON её сожмёт.
    const shapes = new Set(list.map((row) => Object.keys(row ?? {}).sort().join(',')));
    if (shapes.size === 1) {
        const encoded = encodeForModel({ rows: list });
        if (encoded.format === 'toon') {
            return `${head}\n${encoded.text}`;
        }
    }
    // Не таблица — обычные строки: так их читает модель без усилий.
    const lines = [head];
    for (const row of list) {
        const parts = Object.entries(row ?? {}).map(([key, value]) => (
            value === null || value === undefined || value === '' ? null : `${key}: ${value}`
        )).filter(Boolean);
        if (parts.length) lines.push(`- ${parts.join(' · ')}`);
    }
    return lines.join('\n');
}

/**
 * Read a file of the project, when it is there.
 * @param {string} root
 * @param {string} file
 * @returns {Promise<string|null>}
 */
async function readOptional(root, file) {
    if (!file) return null;
    return await readFile(path.resolve(root, file), 'utf8').catch(() => null);
}

/**
 * Read the files with the essence of the task.
 *
 * The files are the notes of the author of the task: they say what matters and what does
 * not. A missing file is not an error: the part is simply absent, and the report says so.
 *
 * A file may be a template: the placeholder `{{message}}` is replaced with the task of the run,
 * so the notes and the task live in one file.
 * @param {string} root
 * @param {string[]} files the paths, relative to the root
 * @param {string} [task] the task of the run
 * @returns {Promise<{ files: Array<{ path: string, text: string }>, warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function collectEssence(root, files = [], task = '') {
    const out = [];
    const warnings = [];
    const message = String(task ?? '').trim();
    for (const file of Array.isArray(files) ? files : []) {
        const rel = String(file ?? '').trim();
        if (!rel) continue;
        const text = await readOptional(root, rel);
        if (text === null) {
            warnings.push(`The file ${rel} was not found.`);
            continue;
        }
        out.push({
            path: rel,
            text: message ? text.replaceAll('{{message}}', message) : text,
        });
    }
    return { files: out, warnings };
}

/**
 * The instructions of the run, in text.
 *
 * The same essence of the task as the files of `--input`, but written right in the
 * command. The text may name the placeholder `{{message}}`: it is replaced with the task
 * of the run, so one instruction serves many tasks.
 *
 * @param {string[]} texts the instructions
 * @param {string} [task] the task of the run
 * @returns {Array<{ path: string, text: string }>}
 * @exports
 * @ai.hint pure
 */
export function collectBrief(texts = [], task = '') {
    const message = String(task ?? '').trim();
    const out = [];
    const list = Array.isArray(texts) ? texts : [];
    for (const item of list) {
        const text = String(item ?? '').trim();
        if (!text) continue;
        out.push({
            path: `the instruction ${out.length + 1}`,
            text: message ? text.replaceAll('{{message}}', message) : text,
        });
    }
    return out;
}

/**
 * The warning about an input that is not there: the candidates are named, so the user
 * knows where the file may live.
 * @param {string} name what the input is
 * @param {string[]} candidates the paths that were tried
 * @returns {string}
 * @ai.hint pure
 */
function missing(name, candidates) {
    return `The ${name} was not found (tried: ${candidates.join(', ')}).`;
}

/**
 * Collect the inputs of a run.
 *
 * The paths come from the config: `inputs.designMd`, `inputs.measurements`, `inputs.palette`,
 * `inputs.tokens` and `inputs.extra` — the files with the essence of the task. Every path
 * is a list of candidates, and the first file that is there is the input. A missing file is
 * not an error: the part is simply absent, and the report says so.
 * @param {{ root: string, config?: object, task?: string }} options
 * @returns {Promise<object>} the collected inputs
 * @exports
 * @ai.hint io
 */
export async function collectInputs({ root, config = {}, task = '' } = {}) {
    const inputs = config.inputs ?? {};
    const warnings = [];

    const designCandidates = inputCandidates(inputs.designMd, 'designMd');
    const designFile = await findContractInput(root, 'design', designCandidates);
    const design = parseDesignMd(designFile?.text ?? '');
    if (!designFile) warnings.push(missing('design document', designCandidates));

    const measurementCandidates = inputCandidates(inputs.measurements, 'measurements');
    const measurementFile = await findContractInput(root, 'measurements', measurementCandidates);
    const measurements = parseMeasurements(measurementFile?.text ?? '');
    if (!measurementFile) warnings.push(missing('sheet of the measurements', measurementCandidates));
    warnings.push(...measurements.warnings);

    const paletteCandidates = inputCandidates(inputs.palette, 'palette');
    const paletteFile = await findContractInput(root, 'palette', paletteCandidates);
    const palette = parsePalette(paletteFile?.text ?? '');
    if (!paletteFile) warnings.push(missing('palette', paletteCandidates));
    warnings.push(...palette.warnings);

    const tokensCandidates = inputCandidates(inputs.tokens, 'tokens');
    const tokensFile = await findContractInput(root, 'tokens', tokensCandidates);
    const tokens = parseTokensCss(tokensFile?.text ?? '');
    if (!tokensFile) warnings.push(missing('tokens of the stylesheet', tokensCandidates));
    warnings.push(...tokens.warnings);

    // The tokens of the stylesheet win; the other sources are compared with them.
    const conflicts = [];
    if (tokens.present) {
        conflicts.push(...cssConflicts(tokens.tokens, design.tokens));
        conflicts.push(...cssConflicts(tokens.tokens, paletteTokens(palette)));
    }
    if (design.present) conflicts.push(...designConflicts(design, tokens.tokens));

    const instructions = inputs.projectInstructions === false
        ? { files: [], text: '' }
        : await readProjectInstructions({ root });

    // The essence of the task: the notes of the author of the task.
    const essence = await collectEssence(root, inputs.extra ?? [], task);
    warnings.push(...essence.warnings);

    // The instruction of the operator: the same essence, written in the command.
    const brief = collectBrief(config?.instructions?.brief ?? [], task);

    // The stock instructions of the house. The empty list means «стоковые инструкции
    // дома» — the house's own texts, and not «никаких инструкций»: чтобы не было
    // инструкций вовсе, есть `false`.
    //
    // The texts are rendered **here**, and not at the load of the config: the structure of
    // the project follows the stack, and the stack is decided by the architect — after
    // this stage. A text that names `styles.scss` where the project has `styles.css` is a
    // lie that the roles would believe.
    const stock = config?.instructions?.default ?? [];
    const stockTexts = stock === false
        ? []
        : (Array.isArray(stock) && stock.length
            ? stock.map((item) => String(item ?? '')).filter(Boolean)
            : stockInstructions({
                stack: config?.stack ?? null,
                assetsDir: config?.output?.assets ?? 'assets',
            }));

    const assets = await collectAssetFiles({
        root,
        dirs: [
            ...(config.output?.dir ? [path.join(config.output.dir, 'refs')] : []),
            ...(config.output?.assets ? [config.output.assets] : []),
            ...(config.output?.dir ? [path.join(config.output.dir, 'assets')] : []),
            ...(config.output?.work ? [config.output.work] : []),
        ],
    });

    // The reference of the design: the screenshot the roles have to look at.
    const references = await findReferences({ root, config, task });

    return {
        task: String(task ?? ''),
        essence: essence.files,
        brief,
        stock: stockTexts,
        design,
        measurements,
        palette,
        tokens,
        conflicts,
        instructions,
        assets,
        references,
        files: {
            design: designFile?.path ?? null,
            measurements: measurementFile?.path ?? null,
            palette: paletteFile?.path ?? null,
            tokens: tokensFile?.path ?? null,
        },
        warnings,
    };
}

/**
 * Merge the inputs of this run into the inputs of the earlier run.
 *
 * A continued run reads the inputs back from the disk, but the flags of this run may name
 * something the earlier run did not know: the essence of the task (`--input`) and the
 * picture of the task (`--image`). The parts the earlier run collected are kept — they
 * describe the design as it was — and the new parts are put in front of them.
 * @param {object|null} stored the inputs of the earlier run
 * @param {object|null} fresh the inputs of this run
 * @returns {object|null}
 * @exports
 * @ai.hint pure
 */
export function mergeInputs(stored = null, fresh = null) {
    if (!stored) return fresh;
    if (!fresh) return stored;

    const essence = [];
    const seenEssence = new Set();
    for (const item of [...(fresh.essence ?? []), ...(stored.essence ?? [])]) {
        const key = String(item?.path ?? '');
        if (!key || seenEssence.has(key)) continue;
        seenEssence.add(key);
        essence.push(item);
    }

    // The instruction of the run in text: the new ones go in front of the old ones, the
    // same way the files of the essence do. An instruction is not a file, and two of them
    // may say the same thing: the order is the order of the operator.
    const brief = [];
    const seenBrief = new Set();
    for (const item of [...(fresh.brief ?? []), ...(stored.brief ?? [])]) {
        const key = String(item?.text ?? '');
        if (!key || seenBrief.has(key)) continue;
        seenBrief.add(key);
        brief.push(item);
    }

    // The stock instructions of the house: they are the same for every run, and a
    // continued run keeps the ones it had. A stock instruction that is not in the fresh
    // ones is not lost: it is the house's own text.
    const stock = [...(fresh.stock ?? []), ...(stored.stock ?? [])]
        .filter((item, at, all) => all.indexOf(item) === at);

    const references = [];
    const seenReferences = new Set();
    for (const item of [...(fresh.references ?? []), ...(stored.references ?? [])]) {
        const key = String(item?.path ?? '');
        if (!key || seenReferences.has(key)) continue;
        seenReferences.add(key);
        references.push(item);
    }

    return {
        ...stored,
        essence,
        brief,
        stock,
        references,
        files: { ...(stored.files ?? {}), ...(fresh.files ?? {}) },
        warnings: [...(fresh.warnings ?? []), ...(stored.warnings ?? [])],
    };
}

/**
 * The text of the context: what the roles read before they work.
 *
 * The parts that are absent are skipped: an empty section only costs tokens and teaches nothing.
 *
 * @param {object} collected the result of `collectInputs`
 * @param {{ stack?: object|null }} [options]
 *   `stack` is the stack of the project: the structure of the project follows it, and the
 *   architect decides it — so the text of the structure is rendered here, and not at the
 *   load of the config.
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function inputContext(collected = {}, { stack = null } = {}) {
    const blocks = [];

    if (collected.task) blocks.push(`# Task\n${collected.task}`);

    // The stock instructions of the house: what the house says about the work. They go
    // first: the instruction of the operator says what this work is, and the house says
    // how the work is done.
    const stock = Array.isArray(collected.stock) ? collected.stock : [];
    for (const item of stock) {
        // The stock instruction may be a text of the house, or a **place** of it: the
        // structure of the project follows the stack, and the stack is decided later.
        const text = typeof item === 'string' ? item : structureText(item, { stack });
        const body = String(text ?? '').trim();
        if (!body) continue;
        blocks.push(body);
    }

    const essence = Array.isArray(collected.essence) ? collected.essence : [];
    for (const item of essence) {
        const text = String(item?.text ?? '').trim();
        if (!text) continue;
        blocks.push([
            '# The essence of the task',
            `Source: ${item.path}`,
            'This file holds the essence of the task: what the result has to be and how it',
            'has to behave. Follow it. The other parts of the context describe the design and',
            'the project, they do not overrule it.',
            text,
        ].join('\n'));
    }

    // The instruction of the run in text: the same essence, written in the command. It
    // stands where the essence of the files stands — рядом, а не вместо: файлы сути и
    // текст сути говорят одно, и оба читаются.
    const brief = Array.isArray(collected.brief) ? collected.brief : [];
    for (const item of brief) {
        const text = String(item?.text ?? '').trim();
        if (!text) continue;
        blocks.push([
            '# The instruction of the run',
            `Source: ${item.path ?? 'the command line'}`,
            'This is the instruction of the operator, written in the command: what the result',
            'has to be and how it has to behave. Follow it. The other parts of the context',
            'describe the design and the project, they do not overrule it.',
            text,
        ].join('\n'));
    }

    const design = collected.design;
    if (design?.present) {
        const lines = ['# Design direction (DESIGN.md)'];
        lines.push('Use the complete source below as the style source of truth; extracted notes follow.');
        if (design.raw?.trim()) lines.push(design.raw.trim());
        const tokens = design.tokens ?? [];
        const typography = design.typography ?? [];
        const colors = design.colors ?? [];
        const spacing = design.spacing ?? [];
        const components = design.components ?? [];
        const layout = design.layout ?? [];
        if (tokens.length) {
            lines.push('Tokens:');
            for (const token of tokens) lines.push(`- ${token.name}: ${token.value}`);
        }
        if (typography.length) {
            lines.push('Typography:');
            for (const item of typography) lines.push(`- ${item.name}: ${item.value}`);
        }
        if (colors.length) {
            lines.push('Colors:');
            for (const item of colors) lines.push(`- ${item.name || item.token}: ${item.value}`);
        }
        if (spacing.length) {
            lines.push('Spacing:');
            for (const item of spacing) lines.push(`- ${item.name}: ${item.value}`);
        }
        if (components.length) {
            lines.push('Components:');
            for (const item of components) lines.push(`- ${item}`);
        }
        if (layout.length) {
            lines.push('Layout:');
            for (const item of layout) lines.push(`- ${item}`);
        }
        blocks.push(lines.join('\n'));
    }

    const sheet = collected.measurements;
    if (sheet?.present) {
        const summary = summarizeMeasurements(sheet);
        const lines = [
            '# Measurements',
            `Source: ${summary.source || 'unknown'} · unit: ${sheet.unit} · confidence: ${summary.confidence}`
            + (sheet.rootFontSize ? ` · root font size: ${sheet.rootFontSize}px` : ''),
        ];
        if (sheet.elements.length) {
            // Элементы — это таблица: у них одни и те же поля, и TOON складывает их в
            // строку заголовка. Размер блока падает процентов на пятнадцать.
            const rows = sheet.elements.slice(0, 60).map((item) => ({
                name: item.name || item.kind,
                kind: item.kind,
                box: item.box ? `${item.box.width}×${item.box.height} at ${item.box.x},${item.box.y}` : null,
                width: item.widthRem ? `${item.widthRem}rem` : null,
                crop: item.crop ?? null,
                text: item.text || null,
            }));
            lines.push('Elements:');
            lines.push(encodeForModel({ elements: rows }).text);
        }
        if (sheet.regions.length) {
            const rows = sheet.regions.slice(0, 40).map((item) => ({
                name: item.name || item.kind,
                kind: item.kind,
                crop: item.crop ?? null,
            }));
            lines.push('Regions:');
            lines.push(encodeForModel({ regions: rows }).text);
        }
        if (sheet.spacing.length) {
            lines.push('Spacing scale:');
            for (const item of sheet.spacing) lines.push(`- ${item.name}: ${item.value}${item.unit} (${item.rem ?? '?'}rem)`);
        }
        blocks.push(lines.join('\n'));
    }

    const references = Array.isArray(collected.references) ? collected.references : [];
    if (references.length) {
        const lines = [
            '# The reference of the design',
            'The screenshot of the reference is attached to the request. It is the picture the',
            'result has to look like: the regions, the proportions, the colours and the spaces.',
        ];
        for (const item of references) lines.push(`- ${item.path}`);
        blocks.push(lines.join('\n'));
    }

    const pictures = Array.isArray(collected.pictures) ? collected.pictures : [];
    if (pictures.length) {
        const lines = [
            '# The pictures prepared from the crops',
            'These are the objects of the reference, cut out of the screenshot. Use them as the',
            'assets of the result, not as the screenshots they came from.',
        ];
        for (const item of pictures) {
            const use = item.use ? ` — ${item.use}` : '';
            lines.push(`- ${item.name} [${item.kind}] → ${item.file}${use}`);
        }
        blocks.push(lines.join('\n'));
    }

    const assets = Array.isArray(collected.assets) ? collected.assets : [];
    if (assets.length) {
        const lines = [
            '# The assets of the project',
            'These are the pictures of the result, on their final places: the paths below are',
            'the ones the page links. Do not invent another path for them.',
        ];
        for (const item of assets) {
            const use = item.use ? ` — ${item.use}` : '';
            lines.push(`- ${item.name} [${item.kind ?? 'picture'}] → ${item.file}${use}`);
        }
        blocks.push(lines.join('\n'));
    }

    const palette = collected.palette;
    if (palette?.present) {
        const lines = ['# Palette'];
        for (const color of palette.colors) {
            const contrast = color.contrast ? `, contrast ${color.contrast}:1` : '';
            lines.push(`- ${color.token || color.name}: ${color.hex}${contrast} (${color.method || color.confidence})`);
        }
        blocks.push(lines.join('\n'));
    }

    const tokens = collected.tokens;
    if (tokens?.present && tokens.tokens.length) {
        const lines = ['# Tokens of the project (tokens.css)'];
        for (const token of tokens.tokens) lines.push(`- ${token.name}: ${token.value}`);
        blocks.push(lines.join('\n'));
    }

    if (collected.conflicts?.length) {
        const lines = ['# Conflicts between the inputs'];
        for (const conflict of collected.conflicts) {
            lines.push(`- ${conflict.name}: ${conflict.first} against ${conflict.second}`);
        }
        lines.push('The value of tokens.css wins; the other one is reported, not applied.');
        blocks.push(lines.join('\n'));
    }

    if (collected.instructions?.text) {
        blocks.push(`# Project instructions\n${collected.instructions.text}`);
    }

    return blocks.join('\n\n');
}

/**
 * A short report of the inputs: what was found and what was not.
 * @param {object} collected
 * @returns {{ design: boolean, measurements: boolean, palette: boolean, tokens: boolean,
 *   essence: number, assets: number, references: number, instructions: number,
 *   conflicts: number, warnings: string[] }}
 * @exports
 * @ai.hint pure
 */
export function inputSummary(collected = {}) {
    return {
        design: Boolean(collected.design?.present),
        measurements: Boolean(collected.measurements?.present),
        palette: Boolean(collected.palette?.present),
        tokens: Boolean(collected.tokens?.present),
        essence: Array.isArray(collected.essence) ? collected.essence.length : 0,
        brief: Array.isArray(collected.brief) ? collected.brief.length : 0,
        stock: Array.isArray(collected.stock) ? collected.stock.length : 0,
        assets: collected.assets?.length ?? 0,
        references: collected.references?.length ?? 0,
        instructions: collected.instructions?.files?.length ?? 0,
        conflicts: collected.conflicts?.length ?? 0,
        warnings: collected.warnings ?? [],
    };
}
