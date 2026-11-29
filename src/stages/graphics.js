/**
 * @file src/stages/graphics.js
 * @module stages/graphics
 * @purpose Графика проекта: вырезки референса, векторные рисунки и их места.
 *
 *   Было три стадии: `pictures` (вырезки референса мостом `ai-image`), `vector` (векторные
 *   рисунки) и `assets` (раскладка картинок по местам). Три сущности для одной работы —
 *   зоопарк без нужды.
 *
 *   Теперь стадия одна, а роль в ней одна — `artist`. Она делает всё: готовит вырезку,
 *   рисует вектор и кладёт картинку на место, что подключает разметка.
 *
 *   Порядок внутри стадии задаёт план: шаг, что рисует, идёт раньше шага, что кладёт.
 *   Ни одна сторона не ждёт другую: картинка ложится на путь, который подключает
 *   разметка, а разметка не ждёт картинок — она знает их имена из контекста.
 *
 * @depends roles/index, stages/architect, stages/step, stages/pictures, stages/vector
 * @usedBy stages/index, pipeline
 * @exports role, graphicsStage, stepsOfGraphics
 * @ai.tags stages, graphics, pictures, vector
 * @ai.hint io
 * @changed 2026-11-25 Стадия графики вместо трёх: вырезки, вектор и раскладка.
 */

import path from 'node:path';
import { stat } from 'node:fs/promises';
import { architectureText } from './architect.js';
import { runStepStage } from './step.js';
import { picturesStage } from './pictures.js';
import { vectorStage, preparedVectorPlan, splitVectorSteps, polishSvgFiles } from './vector.js';
import { inspectAssets, assetsToDraw, assetInspection, lookAtAssets } from './assets-inspect.js';
import { placeAssets, placeOf, rewriteMarkup } from './placement.js';
import { placedAssets } from './assets.js';
import { readAssets, writeAssets } from './assets.js';
import { assetFiles } from './assets.js';

/** Роль, чьи шаги исполняет эта стадия. */
export const role = 'artist';

/**
 * Шаги графики: шаги плана, что делают графику.
 *
 * Рисунок — один шаг: ход модели не держит три SVG сразу. А шаг, что кладёт картинки на
 * места, идёт после тех, что их готовят.
 *
 * @param {object|null} plan
 * @returns {object|null}
 * @exports
 * @ai.hint pure
 */
export function stepsOfGraphics(plan = null) {
    return splitVectorSteps(plan)?.steps ?? plan?.steps ?? null;
}

/**
 * Стадия графики.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   architecture?: object|null, inputs?: object|null, runId?: string|null, apply?: boolean,
 *   notify?: (event: object) => void, env?: object, input?: object|null, runContext?: object|null,
 *   signal?: AbortSignal|null }} request
 * @returns {Promise<object>} отчёт стадии
 * @exports
 * @ai.hint io
 */
export async function graphicsStage({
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
    runContext = null,
} = {}) {
    const brief = architecture ? architectureText(architecture) : '';
    const settings = config?.pictures ?? {};
    const assetsDir = String(settings.assetsDir ?? 'assets').replace(/\/+$/, '');
    const warnings = [];

    // Первая половина: вырезки референса. Мост `ai-image` режет их сам и выбирает лучшую
    // из двух моделей — эта логика дорогая и не должна жить в промпте.
    const cuts = await picturesStage({
        root,
        config,
        inputs,
        env,
        notify,
        apply,
        runId: id,
    });
    const pictures = Array.isArray(cuts?.pictures) ? cuts.pictures : [];
    warnings.push(...(cuts?.warnings ?? []).map((item) => `Вырезки: ${item}`));

    // Вторая половина: рисунки и раскладка. Роль `artist` делает и то, и другое.
    const vectors = await assetFiles(root, plan);

    // **Взгляд перед рисунком.** Младшая модель смотрит, что уже есть на диске, и говорит,
    // что надо нарисовать. Старшая модель подключается только к тому, что взгляд назвал
    // нужным: платить ей за осмотр — расточительство, а решать до взгляда — ошибка.
    const inspection = await inspectAssets(root, pictures, vectors);
    const toDraw = assetsToDraw(inspection);

    // Взгляд **модели**, а не только кода: она смотрит на диск своими глазами и
    // говорит, что она там нашла. Её ответ — основа решения; код — только проверка.
    const looked = await lookAtAssets({
        client,
        config,
        root,
        task,
        plan,
        pictures,
        vectors,
        runId: id,
        notify,
        env,
        signal,
        runContext,
        input,
    });
    if (looked.warnings.length) warnings.push(...looked.warnings);
    // Ответ модели — источник истины: он может увидеть то, чего не знает код.
    const toDrawFromModel = looked.toDraw.length ? looked.toDraw : toDraw;
    if (looked.toDraw.length && looked.toDraw.length !== toDraw.length) {
        warnings.push(`Взгляд модели и разбор кода разошлись: код нашёл ${toDraw.length}, модель — ${looked.toDraw.length}.`);
    }

    const prepared = preparedVectorPlan(plan, pictures);
    // **Раскладка — тоже шаг художника.** Вырезки лежат в `assets/import/` и ждут, пока
    // их положат на места, что ссылается разметка. Раньше шага раскладки не было вовсе:
    // стадия брала у плана только шаги роли `artist`, а отдельная функция раскладки
    // осталась мёртвым кодом. Картинки лежали в `import/` и никто их не клал — а стадия
    // говорила «ассеты не перемещены».
    const placement = placementStep(pictures, vectors, assetsDir);
    // Шаги рисунка — только те, что взгляд назвал нужными: нарисованное и вырезанное
    // рисовать не надо.
    const drawing = splitVectorSteps(prepared.plan)?.steps ?? [];
    const drawingSteps = toDrawFromModel.length
        ? drawing.map((step) => ({
            ...step,
            files: (Array.isArray(step?.files) ? step.files : []).filter((file) => toDrawFromModel.includes(String(file ?? '').trim().replace(/\\/g, '/'))),
        })).filter((step) => step.files.length)
        : [];
    const work = {
        ...(prepared.plan ?? {}),
        steps: [...drawingSteps, ...(placement ? [placement] : [])],
    };
    if (!drawingSteps.length) {
        warnings.push('Графика шага уже на диске или вырезана из референса: рисовать нечего.');
    }

    const result = await runStepStage({
        client,
        config,
        root,
        task,
        role: 'artist',
        plan: work,
        brief,
        inputs: { ...(inputs ?? {}), pictures },
        runId: id,
        apply,
        notify,
        env,
        input,
        runContext,
        signal,
        context: {
            stack: config?.stack ?? {},
            pictures,
            vectors,
            assetsDir,
            // Взгляд: что уже есть и что надо нарисовать. Роль читает это, а не ищет.
            inspection: looked.text || assetInspection(inspection),
            toDraw: toDrawFromModel,
        },
        stage: 'graphics',
    });

    for (const item of prepared.skipped) {
        result.warnings.push(`Шаг ${item.id}: ${item.file} не рисуется — картинка уже подготовлена: ${item.picture}.`);
    }
    result.warnings.push(...warnings);

    // Каждый SVG, что появился, проверяется и приводится в порядок.
    const written = [];
    for (const report of result.steps ?? []) {
        for (const file of report.files ?? []) {
            if (String(file?.path ?? '').toLowerCase().endsWith('.svg')) written.push(file.path);
        }
        for (const rel of report.applied?.written ?? []) {
            if (rel.toLowerCase().endsWith('.svg') && !written.includes(rel)) written.push(rel);
        }
    }
    const svg = await polishSvgFiles({ root, files: written, sources: pictures });
    result.warnings.push(...svg.warnings);
    result.svg = svg;

    // **Раскладка — работа дома.** Роль рисует, дом раскладывает: он знает, где склад
    // (`assets/import/`) и где место (`assets/images/`), и он же пересчитывает пути в
    // манифесте, который читает разметка.
    //
    // Раньше манифест писал пути **склада**, и разметка пошла по ним: страница ссылалась
    // на `assets/import/`, потому что там лежала свежая версия. Теперь манифест пишет
    // пути **мест**, и страница ссылается на то, что действительно лежит в сборке.
    const laid = await placeAssets({
        root,
        pictures,
        settings: { assetsDir },
    });
    result.warnings.push(...laid.warnings);

    // Вектор, который роль нарисовала, лежит там, где она его написала. Если она
    // нарисовала его рядом с вырезкой (на складе), дом переносит его на место.
    const vectorsOnPlace = [];
    for (const vector of vectors) {
        const name = baseName(vector);
        const place = placeOf({ name, file: `${name}.svg` }, { assetsDir });
        const from = path.join(root, vector);
        const to = path.join(root, place);
        const there = await stat(to).then((info) => info.isFile()).catch(() => false);
        if (there) {
            vectorsOnPlace.push(place);
            continue;
        }
        // Вектор лежит на складе — переносим его на место.
        if (vector.includes('/import/')) {
            const copied = await placeAssets({
                root,
                pictures: [{ name, file: vector }],
                settings: { assetsDir },
            });
            if (copied.placed.length) vectorsOnPlace.push(place);
        }
    }

    // Проверка стадии: каждая готовая картинка должна лежать на своём месте, и одна
    // картинка не должна лежать дважды — вырезка референса и нарисованный вектор.
    const placed = placedAssets(result);
    const byName = new Map(placed.map((item) => [item.name, item]));
    const final = [];
    for (const picture of pictures) {
        const name = baseName(picture?.file ?? picture?.name ?? '');
        const place = placeOf(picture, { assetsDir });
        const asset = byName.get(name) ?? null;
        // Место — то, что читает разметка. Дом кладёт картинку туда сам.
        const there = await stat(path.join(root, place)).then((info) => info.isFile()).catch(() => false);
        if (!there && !asset) {
            result.warnings.push(`Картинка не поставлена на место: ${picture?.file ?? picture?.name ?? name}.`);
            continue;
        }
        final.push({
            name: picture?.name ?? name,
            kind: picture?.kind ?? 'picture',
            // **Путь места, а не путь склада.** Разметка читает этот манифест.
            file: place || asset?.path,
            source: picture?.source ?? null,
            bytes: asset?.bytes ?? null,
            use: picture?.use ?? '',
        });
    }
    for (const vector of vectors) {
        const name = baseName(vector);
        const cut = pictures.find((picture) => baseName(picture?.file ?? '') === name);
        if (!cut) continue;
        // Вектор и вырезка с тем же именем — это **не** дубль: это один и тот же объект,
        // который художник перевёл в вектор. Страница показывает его один раз — по
        // ссылке разметки. Дубль был бы, если б и вырезка, и вектор стояли на месте
        // одновременно.
        const place = placeOf({ name, file: `${name}.svg` }, { assetsDir });
        const vectorOnDisk = await stat(path.join(root, place)).then((info) => info.isFile()).catch(() => false);
        const cutOnDisk = await stat(path.join(root, cut.file ?? '')).then((info) => info.isFile()).catch(() => false);
        if (vectorOnDisk && cutOnDisk) {
            result.warnings.push(`${place} и ${cut.file} — два файла одного объекта: `
                + 'оставьте на месте только тот, на который ссылается разметка.');
        }
    }

    // **Ссылки разметки, оставшиеся на складе, ведут на место.** Роль могла взять путь
    // оттуда, где лежала свежая версия. Склад в сборку не попадает, и ссылка на него —
    // это битая картинка.
    const mapping = [];
    for (const picture of pictures) {
        const from = String(picture?.file ?? '').trim().replace(/\\/g, '/');
        const to = placeOf(picture, { assetsDir });
        if (from && to && from !== to) mapping.push({ from, to });
    }
    const markupFiles = (Array.isArray(plan?.steps) ? plan.steps : [])
        .flatMap((step) => (Array.isArray(step?.files) ? step.files : []))
        .filter((file) => /\.(html?|jsx?|tsx?|vue|svelte|astro|md)$/i.test(String(file ?? '')));
    const rewritten = await rewriteMarkup({ root, files: markupFiles, mapping });
    result.warnings.push(...rewritten.warnings);
    if (rewritten.changed.length) {
        result.rewritten = rewritten.changed;
    }

    result.assets = final;
    result.pictures = pictures;
    // Ассеты ложатся на диск: продолжённый прогон пропускает стадию и должен знать,
    // где что лежит.
    await writeAssets(root, config, id, final).catch(() => {});
    result.text = final.length
        ? final.map((item) => `- ${item.name} → ${item.file}`).join('\n')
        : 'Ассеты не перемещены.';
    result.ok = result.ok && !svg.broken.length;
    return result;
}

/**
 * Имя файла без пути и без расширения.
 * @param {string} file
 * @returns {string}
 */
function baseName(file) {
    const rel = String(file ?? '').trim().replace(/\\/g, '/');
    if (!rel) return '';
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

/**
 * The step that puts the prepared pictures on their places.
 *
 * The cut-outs of the reference lie in the import directory and wait for their places —
 * the paths the markup links. The artist is the one who knows both: it drew the vector and
 * it cut the picture out. So the placement is its step, and the stage adds it when the
 * plan does not name it.
 *
 * The step is empty when there is nothing to place: no prepared picture and no vector.
 *
 * @param {object[]} pictures the prepared pictures
 * @param {string[]} vectors the vector files that are on the disk
 * @param {string} assetsDir the directory of the assets of the project
 * @returns {object|null} the step of the placement, or null
 * @exports
 * @ai.hint pure
 */
export function placementStep(pictures = [], vectors = [], assetsDir = 'assets') {
    const list = Array.isArray(pictures) ? pictures : [];
    const drawn = Array.isArray(vectors) ? vectors : [];
    if (!list.length && !drawn.length) return null;
    const dir = String(assetsDir ?? 'assets').replace(/\/+$/, '');
    // **Файлы шага — это МЕСТА, а не склад.** Раньше здесь стояли пути вырезок
    // (`assets/import/award-badge.png`), и роль писала по ним: вектор лёг рядом с
    // вырезкой, а разметка ссылалась на склад. Теперь шаг называет то, что должно
    // лежать под `assets/`, и дом кладёт это туда сам.
    const files = list
        .map((picture) => placeOf(picture, { assetsDir: dir }))
        .filter(Boolean);
    return {
        id: 'assets',
        title: 'Put the pictures of the project on their places',
        role: 'artist',
        files,
        criteria: [
            `Every prepared picture is on its place under the ${dir}/ directory, under the name the markup links.`,
            'No picture is on the disk twice: the cut-out and the drawn vector are one object.',
            'A picture that is a shape is a vector: vectorize it and change the markup to link the vector.',
        ],
    };
}

export { readAssets, vectorStage };
