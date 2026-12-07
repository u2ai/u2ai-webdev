/**
 * @file src/stages/pictures.js
 * @module stages/pictures
 * @purpose Prepare the crops of the reference that are pictures.
 *
 *   The measurer cuts the reference into rectangles: the chess piece, the board, the badge.
 *   A crop is a piece of the screenshot — the page around it is still in the picture. The
 *   roles do not need that: they need the object.
 *
 *   The stage takes the crops the sheet names, keeps the ones whose kind says "this is a
 *   picture", and gives them to the sibling CLI `ai-image`: the background goes away, the
 *   object stays. The result lands in the project, and the roles get the path of it in the
 *   context of the run.
 *
 *   The stage stands after the vector: the editor draws first, and the stage cuts out of
 *   the reference what the editor did not draw. The stage of the assets stands after the
 *   markup and knows the whole set of the pictures.
 *
 *   The sheet is not the only source of the crops: the measurer cuts the fragments before it
 *   writes the sheet, and a run that died in the middle leaves the fragments on the disk.
 *   When the sheet names no crops, the fragments that are on the disk are taken — an asset
 *   that is already cut is prepared even when the sheet that would name it does not exist.
 *
 *   A picture that cannot be prepared is not a reason to stop the run: the stage says what
 *   happened and the crop stays as it was.
 *
 * @depends node:path, node:fs/promises, inputs/crops, inputs/candidates, inputs/measurements,
 *          inputs/measuredCrops, agent/bridges, agent/paths
 * @usedBy stages/index, pipeline
 * @exports picturesStage, pictureName, pictureCrops, pictureSubject, pictureKinds,
 *          PICTURES_FILE, picturesPath, writePictures, readPictures, pictureModels,
 *          pictureQuality, judgePicture, pickPicture, modelTag, DEFAULT_PICTURE_MODELS,
 *          DEFAULT_PICTURE_QUALITY
 * @ai.tags stages, pictures, images
 * @ai.hint io
 * @changed 2026-11-14 The crops of the reference are prepared with `ai-image`.
 * @changed 2026-11-15 The crops are looked for next to the sheet that was found.
 * @changed 2026-11-15 The crops of the measurer are taken from the disk when the sheet names
 *                       none: the fragments are cut before the sheet is written.
 * @changed 2026-11-15 The sheet is returned as `sheetFile`: the field `files` of the result of
 *                       a stage is the list of the written paths.
 * @changed 2026-11-24 Стадия стоит после вектора: редактор рисует первым, и вырезается то,
 *                     что редактор не нарисовал.
 */

import path from 'node:path';
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { resolveCropFile, cropRelative } from '../inputs/crops.js';
import { inputCandidates, findInput } from '../inputs/candidates.js';
import { parseMeasurements } from '../inputs/measurements.js';
import { measuredCrops } from '../inputs/measuredCrops.js';
import { runBridge, bridgeEnabled } from '../agent/bridges.js';
import { runFile, writeJsonFile, readJsonFile } from './workspace.js';
import { workRel } from '@u2ai/shared/house';

/** The file of the run that holds the prepared pictures. */
export const PICTURES_FILE = 'pictures.json';

/**
 * The models the pictures are prepared with, when the configuration names none.
 *
 * One model and one attempt is a lottery: the seedream of ByteDance draws the cut-out well
 * most of the time, and the sunburst of OpenAI draws it smoother the other times. The house
 * asks both and keeps the better cut-out — the one whose edge is tighter and whose
 * background is really gone.
 *
 * The list is short on purpose: every model on it is a paid call for every crop.
 */
export const DEFAULT_PICTURE_MODELS = Object.freeze([
    'bytedance-seed/seedream-5-5',
    'openai/gpt-image-2.6-sunburst',
]);

/**
 * The tier of the quality the models of OpenAI are asked for.
 *
 * The field of the tier is `quality` in the body of the request, and the models that take it
 * are the gpt-image family: `high` is the tier of the model itself, `xhigh` is the step above
 * it. The models that know no such field (seedream, riverflow) never see it.
 */
export const DEFAULT_PICTURE_QUALITY = 'high';

/**
 * The models the pictures are prepared with.
 *
 * The configuration names them (`pictures.models`); the single model of the old name
 * (`pictures.model`) goes first, and the list of the house follows. A model that is named
 * twice is asked once.
 * @param {object} settings the `pictures` section of the config
 * @returns {string[]}
 * @exports
 * @ai.hint pure
 */
export function pictureModels(settings = {}) {
    const named = Array.isArray(settings.models)
        ? settings.models.map((item) => String(item ?? '').trim()).filter(Boolean)
        : [];
    const first = String(settings.model ?? '').trim();
    const list = [...(first ? [first] : []), ...named];
    const out = [];
    for (const model of [...list, ...DEFAULT_PICTURE_MODELS]) {
        if (!model || out.includes(model)) continue;
        out.push(model);
    }
    return out;
}

/**
 * The tier of the quality the picture models are asked for.
 * @param {object} settings the `pictures` section of the config
 * @returns {string|null}
 * @exports
 * @ai.hint pure
 */
export function pictureQuality(settings = {}) {
    const asked = String(settings.quality ?? '').trim().toLowerCase();
    if (!asked || asked === 'auto') return DEFAULT_PICTURE_QUALITY;
    return asked;
}

/**
 * The name of a model in a file name: the slash and the colon of an id are not welcome there.
 * @param {string} model
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function modelTag(model) {
    return String(model ?? '').trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'model';
}

/**
 * The facts of a prepared picture: what the picture CLI says about it.
 *
 * The facts are the house's own measure of a cut-out: how much of the frame is cleared, how
 * much of it sits in the soft band of the edge and whether the alpha is a real one. The
 * picture CLI knows them — it measures them every time it cuts a picture out.
 * @param {{ root: string, config?: object, env?: object, file: string }} request
 * @returns {Promise<{ cleared: number|null, soft: number|null, real: boolean|null }>}
 * @exports
 * @ai.hint io
 */
export async function judgePicture({ root, config = {}, env = process.env, file }) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    try {
        const answer = await runBridge({
            name: 'ai-image',
            args: ['info', rel, '--json'],
            config,
            cwd: root,
            env,
        });
        const text = String(answer?.stdout ?? '');
        const start = text.indexOf('{');
        const parsed = start === -1 ? null : JSON.parse(text.slice(start));
        const alpha = parsed?.alpha ?? {};
        return {
            cleared: Number.isFinite(alpha.cleared) ? alpha.cleared : null,
            soft: Number.isFinite(alpha.soft) ? alpha.soft : null,
            real: typeof alpha.real === 'boolean' ? alpha.real : null,
        };
    } catch {
        return { cleared: null, soft: null, real: null };
    }
}

/**
 * The better cut-out of the candidates.
 *
 * The order of the house: a real cut-out first (a picture that is opaque or that has a halo
 * around the object is not a cut-out), then the tighter edge (the smaller the soft band, the
 * smoother the edge), then the background that is really gone (the bigger the cleared share).
 * The first candidate wins when the facts cannot be measured: the order of the models is the
 * order of the trust.
 * @param {Array<{ model: string, facts?: object|null }>} candidates
 * @returns {object} the winner
 * @exports
 * @ai.hint pure
 */
export function pickPicture(candidates = []) {
    const list = Array.isArray(candidates) ? candidates.filter(Boolean) : [];
    if (!list.length) return null;
    const score = (item) => {
        const facts = item.facts ?? {};
        const real = facts.real === false ? 1 : 0;
        const soft = Number.isFinite(facts.soft) ? facts.soft : 1;
        const cleared = Number.isFinite(facts.cleared) ? facts.cleared : 0;
        return [real, soft, -cleared];
    };
    const sorted = list.map((item, index) => ({ item, index, key: score(item) }));
    sorted.sort((left, right) => {
        for (let i = 0; i < left.key.length; i++) {
            if (left.key[i] !== right.key[i]) return left.key[i] - right.key[i];
        }
        return left.index - right.index;
    });
    return sorted[0].item;
}

/**
 * The file of the run that holds the prepared pictures.
 * @param {string} root
 * @param {object} config
 * @param {string} [id]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function picturesPath(root, config = {}, id = null) {
    return runFile(root, config, id, PICTURES_FILE);
}

/**
 * Write the prepared pictures into the directory of the run.
 *
 * A resumed run skips the stage of the pictures, so the list of them is read back from
 * here: the roles of the later stages have to know where the pictures are.
 *
 * @param {string} root
 * @param {object} config
 * @param {string} [id]
 * @param {object[]} pictures
 * @returns {Promise<string>} the path of the file
 * @exports
 * @ai.hint io
 */
export async function writePictures(root, config = {}, id = null, pictures = []) {
    return await writeJsonFile(picturesPath(root, config, id), { pictures });
}

/**
 * Read the prepared pictures of a run. A missing file gives an empty list.
 * @param {string} root
 * @param {object} config
 * @param {string} [id]
 * @returns {Promise<object[]>}
 * @exports
 * @ai.hint io
 */
export async function readPictures(root, config = {}, id = null) {
    const stored = await readJsonFile(picturesPath(root, config, id));
    return Array.isArray(stored?.pictures) ? stored.pictures : [];
}

/** The kinds of the crops that are pictures, when the config says nothing else. */
export const pictureKinds = Object.freeze(['image', 'illustration', 'artwork', 'photo', 'ornament']);

/** The prompt of the command `edit`, when the config says nothing else. */
const DEFAULT_PROMPT = 'Cut the object out of the picture: keep the object as it is, remove the '
    + 'background, make the background transparent, keep the edges of the object clean.';

/**
 * The name of a prepared picture: the name of the crop, cleaned up.
 *
 * `08-region-bishop-artwork.png` becomes `bishop-artwork`: the number and the kind of the
 * cut are the business of the measurer, not of the project.
 *
 * @param {string} crop the path of the crop
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function pictureName(crop) {
    const base = path.basename(String(crop ?? '').replace(/\\/g, '/')).replace(/\.[^.]+$/, '');
    return base
        .replace(/^\d+[-_]*/, '')
        .replace(/^(region|element|crop|asset|detail|none)[-_]*/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        || 'picture';
}

/**
 * The subject of the cut-out: what the model has to keep.
 *
 * A crop of a screenshot holds more than the object: the piece of the neighbour that fell
 * into the cut. The subject names the object, so the model knows what has to stay and what
 * has to go.
 *
 * @param {{ name?: string, kind?: string, use?: string }} crop the crop of the sheet
 * @param {object} [settings] the section `pictures` of the config
 * @returns {string} the subject, or an empty string when there is nothing to say
 * @exports
 * @ai.hint pure
 */
export function pictureSubject(crop = {}, settings = {}) {
    const template = String(settings.subjects?.[crop?.kind] ?? settings.subject ?? '').trim();
    if (!template) return '';
    // The words that name the kind of the cut describe the crop, not the object.
    const name = String(crop?.name ?? '')
        .replace(/\b(artwork|picture|image|photo|region|element|crop|reference|screenshot)s?\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return template
        .replace(/\{name\}/g, name)
        .replace(/\{use\}/g, String(crop?.use ?? ''))
        .replace(/\{kind\}/g, String(crop?.kind ?? ''))
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * The crops of the sheet that are pictures.
 *
 * The sheet names the same crop twice sometimes — once as an element, once as a region —
 * so the crops are taken by their path, and the first name wins.
 *
 * @param {object} sheet the result of `parseMeasurements`
 * @param {string[]} kinds the kinds that are pictures
 * @returns {Array<{ name: string, kind: string, crop: string, use: string }>}
 * @exports
 * @ai.hint pure
 */
export function pictureCrops(sheet, kinds = pictureKinds) {
    const list = Array.isArray(kinds) ? kinds.map((item) => String(item).toLowerCase()) : [...pictureKinds];
    const wanted = list.length ? new Set(list) : null;
    const out = [];
    const seen = new Set();
    const items = [
        ...(Array.isArray(sheet?.elements) ? sheet.elements : []),
        ...(Array.isArray(sheet?.regions) ? sheet.regions : []),
    ];
    for (const item of items) {
        const crop = String(item?.crop ?? '').trim();
        if (!crop || seen.has(crop)) continue;
        const kind = String(item?.kind ?? '').trim().toLowerCase();
        if (wanted && !wanted.has(kind)) continue;
        seen.add(crop);
        out.push({
            name: String(item?.name ?? '').trim() || pictureName(crop),
            kind,
            crop,
            use: String(item?.use ?? '').trim(),
        });
    }
    return out;
}

/**
 * The stage of the pictures: the crops are prepared with `ai-image`.
 *
 * @param {{ root?: string, config?: object, inputs?: object|null, env?: object,
 *   notify?: (event: object) => void, apply?: boolean, runId?: string|null }} request
 * @returns {Promise<{ stage: string, ok: boolean, skipped: boolean, pictures: object[],
 *   measurements?: object|null, sheetFile?: string|null, warnings: string[], text: string,
 *   file: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function picturesStage({
    root = process.cwd(),
    config = {},
    inputs = null,
    env = process.env,
    notify = () => {},
    apply = true,
    runId: id = null,
} = {}) {
    const settings = config?.pictures ?? {};
    const warnings = [];

    if (settings.enabled === false) {
        return skipped('Подготовка картинок выключена в конфиге.');
    }
    if (!bridgeEnabled(config, 'ai-image')) {
        return skipped('Мост ai-image выключен: обрезки остаются как есть.');
    }

    const kinds = Array.isArray(settings.kinds) && settings.kinds.length ? settings.kinds : pictureKinds;
    const workDir = workRel(config);
    // Кандидаты листа измерений: в корне проекта и в каталоге измерителя.
    const candidates = inputCandidates(config?.inputs?.measurements, 'measurements');

    // Лист измерений: собранный или тот, что появился после сбора — измеритель работает в
    // стадии плана, а план идёт после сбора.
    let sheetFile = String(inputs?.files?.measurements ?? '') || String(candidates[0] ?? 'measurements.json');
    let sheet = inputs?.measurements ?? null;
    if (!sheet?.present) {
        const found = await findInput(root, candidates);
        if (found) {
            sheet = parseMeasurements(found.text);
            sheetFile = found.path;
        }
    }

    // Обрезки: их называет лист. Когда лист не называет ни одного, берутся обрезки, которые
    // уже лежат на диске: измеритель режет фрагменты раньше, чем пишет лист.
    let crops = pictureCrops(sheet, kinds);
    let cropDir = path.dirname(sheetFile);
    let from = 'sheet';

    if (!crops.length) {
        // Каталоги доставки измерителя: тот, где нашли лист, и те, что назвала конфигурация.
        const dirs = [];
        for (const dir of [cropDir, ...candidates.map((item) => path.dirname(item))]) {
            const rel = String(dir ?? '').trim() || '.';
            if (!dirs.includes(rel)) dirs.push(rel);
        }
        const found = await measuredCrops(root, { dirs });
        if (found) {
            crops = pictureCrops({ elements: found.crops }, kinds);
            cropDir = found.dir;
            from = 'disk';
        }
    }

    if (!crops.length) {
        return skipped(
            sheet?.present
                ? 'В листе измерений нет обрезков-картинок.'
                : 'Лист измерений не найден и обрезков на диске нет: картинки не готовятся.',
            { measurements: sheet, sheetFile: sheet?.present ? sheetFile : null },
        );
    }

    const limit = Number.isSafeInteger(settings.max) && settings.max > 0 ? settings.max : 6;
    const target = apply ? String(settings.dir ?? 'assets/import') : path.join(workDir, 'pictures');

    const pictures = [];
    for (const crop of crops.slice(0, limit)) {
        const source = await resolveCropFile(root, crop.crop, { sheetDir: cropDir, workDir });
        if (!source) {
            warnings.push(`Обрезок не найден на диске: ${crop.crop}`);
            continue;
        }
        const name = pictureName(crop.crop);
        const out = path.join(target, `${name}.png`);
        await mkdir(path.join(root, target), { recursive: true });

        // The picture that is already there is not prepared again: the model is not asked
        // for the same cut twice.
        const ready = await stat(path.join(root, out)).catch(() => null);
        if (ready?.isFile() && ready.size > 0) {
            pictures.push({
                name: crop.name,
                kind: crop.kind,
                source: cropRelative(root, source),
                file: cropRelative(root, path.join(root, out)),
                bytes: ready.size,
                use: crop.use,
            });
            continue;
        }

        const command = String(settings.commands?.[crop.kind] ?? settings.command ?? 'background');
        // The subject tells the model what to keep: the fragments of the neighbours go away.
        const subject = pictureSubject(crop, settings);
        // Every candidate is a paid image request. Use one model by default; extra candidates
        // are opt-in through the configuration.
        const models = Array.isArray(settings.models) && settings.models.length
            ? pictureModels(settings)
            : [String(settings.model ?? '').trim() || DEFAULT_PICTURE_MODELS[0]];
        const quality = pictureQuality(settings);
        // If the project explicitly names extra models, compare their cut-outs and keep the best.
        const candidates = [];
        for (const model of models) {
            const args = [command, path.relative(root, source).split(path.sep).join('/')];
            if (command === 'edit') {
                let prompt = String(settings.prompts?.[crop.kind] ?? settings.prompts?.default ?? DEFAULT_PROMPT);
                if (subject) prompt += ` Keep only the ${subject}; every other object disappears.`;
                args.push(prompt);
            }
            const candidate = path.join(root, workDir, 'pictures', `${name}-${modelTag(model)}.png`);
            await mkdir(path.dirname(candidate), { recursive: true });
            args.push('--out', path.relative(root, candidate).split(path.sep).join('/'));
            if (command === 'background' || command === 'alpha') {
                args.push('--alpha-mode', String(settings.alphaMode ?? 'auto'));
                args.push('--attempts', '1');
                if (subject) args.push('--subject', subject);
            }
            // The model of the pictures and the tier of the quality: the field of the tier
            // goes into the body of the request of the models that take it.
            args.push('--image-model', model);
            if (quality) args.push('--quality', quality);

            const result = await runBridge({
                name: 'ai-image',
                args,
                config,
                cwd: root,
                env,
                // The log of `ai-image` comes live: the stage shows what the picture CLI does
                // while it works, and not only when the picture is ready.
                onLine: (event) => notify({ type: 'bridge.log', name: 'ai-image', stream: event.stream, line: event.line }),
            });
            if (result.skipped) {
                warnings.push('Мост ai-image выключен: обрезки остаются как есть.');
                break;
            }
            const written = await stat(candidate).catch(() => null);
            if (!result.ok || !written?.isFile()) {
                const detail = (result.stderr || result.stdout || result.reason || '').trim().split('\n')[0];
                warnings.push(`Обрезок не подготовлен (${crop.name}, ${model}): ${detail || 'неизвестная причина'}`);
                continue;
            }
            const facts = await judgePicture({ root, config, env, file: candidate });
            candidates.push({ model, file: candidate, bytes: written.size, facts });
            notify({ type: 'picture.attempt', name: crop.name, model, file: candidate, facts });
        }
        if (!candidates.length) {
            // Ни одна модель не справилась: обрезок остаётся как есть.
            continue;
        }
        // The better cut-out wins: a real cut-out first, then the tighter edge, then the
        // background that is really gone.
        const best = pickPicture(candidates);
        const file = cropRelative(root, path.join(root, out));
        await mkdir(path.dirname(path.join(root, out)), { recursive: true });
        await copyFile(best.file, path.join(root, out)).catch(() => {});
        const written = await stat(path.join(root, out)).catch(() => null);
        if (!written?.isFile()) {
            warnings.push(`Обрезок не сохранён (${crop.name}): ${best.model}`);
            continue;
        }
        pictures.push({
            name: crop.name,
            kind: crop.kind,
            source: cropRelative(root, source),
            file,
            bytes: written.size,
            use: crop.use,
            // The model that won and the ones that were asked: the report of the stage says
            // which cut-out is on the disk and why.
            model: best.model,
            models: candidates.map((item) => item.model),
            quality,
        });
        notify({ type: 'picture.ready', name: crop.name, kind: crop.kind, file, model: best.model });
    }

    const skippedRest = crops.length > limit ? [`Обрезков больше, чем лимит (${limit}).`] : [];
    const all = [...warnings, ...skippedRest];
    const note = from === 'disk' ? 'Обрезки взяты с диска: лист измерений их не назвал.' : '';
    const list = pictures.length
        ? pictures.map((item) => `- ${item.name} (${item.kind}) → ${item.file}`).join('\n')
        : 'Картинки не подготовлены.';
    const text = [note, list].filter(Boolean).join('\n');

    // The pictures go to the disk: a resumed run skips this stage and needs them.
    const file = await writePictures(root, config, id, pictures).catch((error) => {
        warnings.push(`Картинки не записаны: ${error?.message ?? error}`);
        return null;
    });

    return {
        stage: 'pictures',
        ok: true,
        skipped: pictures.length === 0,
        pictures,
        // The sheet of the measurements, as it is on the disk now: the measurer may have run
        // after the collection, and the stages after this one need the real numbers.
        measurements: sheet,
        // The path of the sheet: the stages after this one refresh their inputs with it.
        // The field is not called `files`: in the result of a stage `files` is the list of
        // the written paths, and the pipeline walks that list.
        sheetFile: sheet?.present ? sheetFile : null,
        warnings: all,
        text,
        file,
    };
}

/**
 * The answer of a stage that has nothing to do.
 * @param {string} reason
 * @param {object} [extra] the fields that are known anyway
 * @returns {{ stage: string, ok: boolean, skipped: boolean, pictures: object[], warnings: string[], text: string }}
 * @ai.hint pure
 */
function skipped(reason, extra = {}) {
    return {
        stage: 'pictures',
        ok: true,
        skipped: true,
        pictures: [],
        warnings: [reason],
        text: reason,
        ...extra,
    };
}
