/**
 * @file src/stages/vector.js
 * @module stages/vector
 * @purpose The vector graphics of the project: the generation, the edit and the export.
 *
 *   The graphics are code: the stage runs the editor over the steps of the plan that belong
 *   to it, checks every SVG that appeared, tidies it and puts it back into the project.
 *
 *   A broken SVG is reported, not fixed silently: a picture that does not open is a fact the
 *   user has to know.
 *
/**
 * @depends roles/index, stages/architect, stages/step, vector/svg, agent/fs-tools
 * @usedBy stages/index, pipeline
 * @exports polishSvgFiles, preparedVectorPlan, splitVectorSteps, role, vectorStage
 * @ai.tags stages, vector, svg
 * @ai.hint io
 * @ai.hint legacy-0.2
 * @changed 2026-11-13 Ported from the monolith: вектор правится текстом.
 * @changed 2026-11-23 Один рисунок — один шаг: ход модели не держит три SVG сразу.
 */

import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { writeTextFile } from '../agent/fs-tools.js';
import { resolveInside } from '../agent/paths.js';
import { architectureText } from './architect.js';
import { runStepStage } from './step.js';
import { optimizeSvg, validateSvg } from '../vector/svg.js';
import { pictureSize } from '../agent/image-size.js';

/** Роль, чьи шаги исполняет эта стадия. */
export const role = 'artist';

/**
 * Шаги редактора — по одному рисунку на шаг.
 *
 * Три SVG в одном шаге — это один ход модели: она рисует все три разом, и такой ход
 * дольше бюджета стадии — прогон падает на картинках, которые уже на диске. По рисунку
 * на шаг — и ход, и бюджет делятся на части, а нарисованное остаётся, даже когда
 * бюджет кончился.
 *
 * @param {object|null} plan
 * @returns {object} план с шагами редактора, поделёнными по рисункам
 * @exports
 * @ai.hint pure
 */
export function splitVectorSteps(plan = null) {
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    if (!steps.length) return plan;
    const out = [];
    for (const step of steps) {
        const who = String(step?.role ?? '').trim().toLowerCase();
        if (who !== 'artist') {
            out.push(step);
            continue;
        }
        const files = Array.isArray(step?.files) ? step.files : [];
        const vectors = files.filter((file) => String(file ?? '').trim().toLowerCase().endsWith('.svg'));
        if (vectors.length < 2) {
            out.push(step);
            continue;
        }
        const rest = files.filter((file) => !vectors.includes(file));
        vectors.forEach((file, index) => {
            const name = path.posix.basename(String(file).replace(/\\/g, '/'));
            out.push({
                ...step,
                id: `${step.id}-${index + 1}`,
                title: `${step.title} — ${name}`,
                files: index === 0 ? [...rest, file] : [file],
            });
        });
    }
    return { ...plan, steps: out };
}

/**
 * Check and tidy the SVG files of a step.
 *
 * @param {{ root: string, files?: string[], overwrite?: boolean }} request
 * @returns {Promise<{ polished: { path: string, bytes: number }[], broken: { path: string,
 *   errors: string[] }[], warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function polishSvgFiles({ root, files = [], overwrite = true, sources = [] } = {}) {
    const polished = [];
    const broken = [];
    const warnings = [];

    // **Вектор должен быть того же размера, что и то, из чего он сделан.** В прогоне
    // `P3RE` вырезка `award-badge.png` была 220×220, а вектор из неё вышел 816×816 —
    // втрое больше. Страница размерит картинку по CSS, и объект разъехался: это и был
    // тот самый сломанный SVG.
    //
    // Причина — в мосте `ai-image`: он рисует вектор в своём собственном пространстве.
    // Дом сравнивает размеры и говорит об этом прямо, а не молча чинит.
    const byName = new Map();
    for (const source of Array.isArray(sources) ? sources : []) {
        const rel = String(source?.file ?? '').trim().replace(/\\/g, '/');
        if (!rel) continue;
        byName.set(path.posix.basename(rel).replace(/\.[^.]+$/, '').toLowerCase(), rel);
    }

    for (const rel of Array.isArray(files) ? files : []) {
        // Имя переменной — `file`, а не `path`: модуль `path` нужен рядом, и тень его
        // съедала.
        const file = String(rel ?? '').trim();
        if (!file || !/\.svg$/i.test(file)) continue;
        const text = await resolveInside(root, file)
            .then(({ abs }) => readFile(abs, 'utf8'))
            .catch(() => null);
        if (text === null) {
            warnings.push(`Файл ${file} не найден.`);
            continue;
        }
        const check = validateSvg(text);
        if (!check.ok) {
            broken.push({ path: file, errors: check.errors });
            continue;
        }
        warnings.push(...check.warnings.map((item) => `${file}: ${item}`));

        // The size of the vector against the size of the picture it was made of.
        const stem = path.posix.basename(file).replace(/\.[^.]+$/, '').toLowerCase();
        const source = byName.get(stem) ?? null;
        if (source) {
            const size = await pictureSize(root, file);
            const origin = await pictureSize(root, source);
            if (size.width && origin.width && Math.abs(size.width - origin.width) > 1) {
                const times = Math.round((size.width / origin.width) * 100) / 100;
                warnings.push(
                    `${file}: размер ${size.width}×${size.height}, а у ${source} — ${origin.width}×${origin.height}. `
                    + `Вектор должен быть того же размера, что и то, из чего он сделан `
                    + `(сейчас — в ${times} раза ${size.width > origin.width ? 'больше' : 'меньше'}).`,
                );
            }
        }

        const next = optimizeSvg(text);
        if (next !== text) {
            await writeTextFile({
                root,
                file,
                content: next,
                overwrite,
                backupSlot: 'vector',
            });
        }
        polished.push({ path: file, bytes: Buffer.byteLength(next, 'utf8') });
    }

    return { polished, broken, warnings };
}

/**
 * Подготовленные картинки: имя — и путь файла, который уже готов.
 * @param {object[]} pictures
 * @returns {Map<string, string>}
 * @ai.hint pure
 */
function preparedPictures(pictures = []) {
    const map = new Map();
    for (const picture of Array.isArray(pictures) ? pictures : []) {
        const file = String(picture?.file ?? '').trim();
        const name = String(picture?.name ?? '').trim();
        if (file) map.set(path.basename(file, path.extname(file)).toLowerCase(), file);
        if (name) map.set(name.toLowerCase(), file || name);
    }
    return map;
}

/**
 * План без SVG, которые повторяют уже подготовленную картинку.
 *
 * Вырезанный из референса объект — это и есть ассет. Нарисованный по памяти SVG того же
 * имени — не ассет, а его приближение: кольцо вместо кольца, но без монограммы. Шаг, который
 * рисует такой файл, не выполняется: настоящая картинка уже лежит на диске.
 *
 * @param {object|null} plan
 * @param {object[]} pictures
 * @returns {{ plan: object|null, skipped: { id: string, file: string, picture: string }[],
 *   pictures: Map<string, string> }}
 * @exports
 * @ai.hint pure
 */
export function preparedVectorPlan(plan = null, pictures = []) {
    const map = preparedPictures(pictures);
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    if (!map.size || !steps.length) return { plan, skipped: [], pictures: map };
    const skipped = [];
    const kept = [];
    for (const step of steps) {
        if (String(step?.role ?? '').trim().toLowerCase() !== 'artist') {
            kept.push(step);
            continue;
        }
        const files = Array.isArray(step?.files) ? step.files : [];
        if (!files.length) {
            kept.push(step);
            continue;
        }
        const rest = [];
        for (const file of files) {
            const rel = String(file ?? '').trim();
            const ext = path.extname(rel).toLowerCase();
            const base = path.basename(rel, ext).toLowerCase();
            if (ext === '.svg' && map.has(base)) {
                skipped.push({ id: step.id, file: rel, picture: map.get(base) });
                continue;
            }
            rest.push(file);
        }
        // Шаг, у которого не осталось файлов, — это и есть перерисовка готовой картинки.
        if (!rest.length) continue;
        kept.push({ ...step, files: rest });
    }
    return { plan: { ...plan, steps: kept }, skipped, pictures: map };
}

/**
 * The stage of the vector graphics.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   architecture?: object|null, inputs?: object|null, runId?: string|null, apply?: boolean,
 *   notify?: (event: object) => void, env?: object, signal?: AbortSignal|null, input?: object|null }} request
 * @returns {Promise<object>} the report of the stage
 * @exports
 * @ai.hint io
 */
export async function vectorStage({
    client,
    config = {},
    root = process.cwd(),
    task = '',
    plan = null,
    architecture = null,
    inputs = null,
    runId: id = null,
    apply = true,
    notify = () => {},
    env = process.env,
    signal = null,
    input = null,
} = {}) {
    const brief = architecture ? architectureText(architecture) : '';
    // Картинка, вырезанная из референса, — это и есть ассет: нарисованный по памяти SVG
    // того же имени не выполняется.
    const prepared = preparedVectorPlan(plan, inputs?.pictures ?? []);
    // Один рисунок — один шаг: ход модели не держит три SVG сразу.
    const work = splitVectorSteps(prepared.plan);
    const result = await runStepStage({
        client,
        config,
        root,
        task,
        role: 'artist',
        plan: work,
        brief,
        inputs,
        runId: id,
        apply,
        notify,
        env,
        signal,
        input,
        context: {
            stack: config?.stack ?? {},
            vectorOnly: true,
        },
    });

    for (const item of prepared.skipped) {
        result.warnings.push(`Шаг ${item.id}: ${item.file} не рисуется — картинка уже подготовлена: ${item.picture}.`);
    }

    // Every SVG that the step touched is checked and tidied.
    const written = [];
    for (const report of result.steps) {
        for (const file of report.files ?? []) {
            if (String(file?.path ?? '').toLowerCase().endsWith('.svg')) written.push(file.path);
        }
        for (const rel of report.applied?.written ?? []) {
            if (rel.toLowerCase().endsWith('.svg') && !written.includes(rel)) written.push(rel);
        }
    }

    // The SVG, which repeats a prepared picture, is named: the cut-out of the reference is
    // closer to the reference than a new drawing.
    for (const rel of written) {
        const base = path.basename(rel, path.extname(rel)).toLowerCase();
        const picture = prepared.pictures.get(base);
        if (picture) result.warnings.push(`${rel} повторяет подготовленную картинку ${picture}.`);
    }

    const svg = await polishSvgFiles({ root, files: written });
    result.warnings.push(...svg.warnings);
    result.svg = svg;
    result.ok = result.ok && !svg.broken.length;
    return result;
}
