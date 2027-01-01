/**
 * @file src/stages/assets-inspect.js
 * @module stages/assets-inspect
 * @purpose The look before the drawing: does the project already have these graphics?
 *
 *   The stage of the graphics used to decide the model of the work **до** того, как роль
 *   посмотрела на проект. Это неверно по двум причинам.
 *
 *   Первая: работа зависит от того, что уже есть. Если ассет уже нарисован, шаг не
 *   делается вовсе; если вырезан из референса, рисовать его заново — значит сделать
 *   хуже, чем уже есть. Решение принимается **после** взгляда, а не до.
 *
 *   Вторая: старшая модель стоит дорого, и платить ей за осмотр — расточительство.
 *   Младшая модель смотрит и говорит, а старшая подключается только там, где рисунок
 *   действительно нужен.
 *
 *   Поэтому работа идёт в два такта:
 *
 *   1. **Взгляд** — младшая модель смотрит, что уже есть на диске, и отвечает: эти
 *      ассеты уже готовы, и вот эти — их надо нарисовать.
 *   2. **Рисунок** — старшая модель рисует только то, что взгляд назвал нужным.
 *
 *   Взгляд стоит одного хода и одного ответа: он ничего не пишет и ничего не меняет.
 *
 * @depends node:path, node:fs/promises
 * @usedBy stages/graphics
 * @exports inspectAssets, assetInspection, assetsToDraw, lookAtAssets
 * @ai.tags graphics, assets, model, decision
 * @ai.hint io
 * @changed 2026-11-29 Взгляд перед рисунком: младшая модель смотрит, и старшая
 *                       подключается только там, где рисунок действительно нужен.
 */

import path from 'node:path';
import { stat } from 'node:fs/promises';
import { assetTools } from '@u2ai/shared/assets-tools';

/**
 * The forms of a name of a graphic.
 *
 * Имя вырезки несёт номер кадра и слово `asset`: `16-asset-branding-tag.png` — это
 * `branding-tag`. Имя плана может быть любым из этих, и нарезка должна находиться по
 * любому из них: иначе роль рисует поверх того, что уже есть.
 *
 * @param {string} stem the name without the extension
 * @returns {string[]} the forms of the name
 */
function nameForms(stem) {
    const base = String(stem ?? '').trim().toLowerCase();
    if (!base) return [];
    const forms = new Set([base]);
    forms.add(base.replace(/^\d+-/, ''));
    forms.add(base.replace(/^\d+-asset-/, ''));
    forms.add(base.replace(/^asset-/, ''));
    forms.add(base.replace(/-\d+$/, ''));
    return [...forms].filter(Boolean);
}

/**
 * The graphics of the project that the plan asks for, and the state of each of them.
 *
 * The state is one of three:
 *
 * - `drawn` — the file is on the disk already: the step is not needed at all;
 * - `prepared` — a cut-out of the reference with the same name is there: the cut-out IS
 *   the asset, and drawing over it makes it worse;
 * - `missing` — nothing is there: the graphic has to be made.
 *
 * @param {string} root the working directory of the project
 * @param {object[]} pictures the prepared pictures of the run
 * @param {string[]} vectors the vector files of the plan
 * @returns {Promise<{ drawn: string[], prepared: string[], missing: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function inspectAssets(root, pictures = [], vectors = [], library = []) {
    const drawn = [];
    const prepared = [];
    const missing = [];

    // Ассеты библиотеки: то, что уже нарисовано в других системах дома. Под своим именем
    // они не лежат, но по словам — находятся.
    const fromLibrary = new Map();
    for (const asset of Array.isArray(library) ? library : []) {
        const name = String(asset?.name ?? '').trim().toLowerCase();
        if (name) fromLibrary.set(name, asset);
    }

    // The cut-outs of the reference: по имени файла. Вырезанный из референса объект —
    // это и есть ассет.
    //
    // Имя вырезки несёт номер кадра и слово `asset`: `16-asset-branding-tag.png` — это
    // `branding-tag`. Все эти формы запоминаются, чтобы нарезка находилась по имени.
    const cutouts = new Map();
    for (const picture of Array.isArray(pictures) ? pictures : []) {
        const file = String(picture?.file ?? '').trim();
        if (!file) continue;
        const base = path.posix.basename(file.replace(/\\/g, '/')).toLowerCase();
        const stem = base.replace(/\.[^.]+$/, '');
        for (const name of nameForms(stem)) cutouts.set(name, file);
    }

    for (const rel of Array.isArray(vectors) ? vectors : []) {
        const name = String(rel ?? '').trim().replace(/\\/g, '/');
        if (!name) continue;
        const there = await stat(path.join(root, name)).then((info) => info.isFile()).catch(() => false);
        if (there) {
            drawn.push(name);
            continue;
        }
        // Тот же объект, но вырезанный из референса: рисовать его — значит сделать хуже.
        const stem = path.posix.basename(name).replace(/\.[^.]+$/, '').toLowerCase();
        const cut = nameForms(stem).map((form) => cutouts.get(form)).find(Boolean);
        if (cut) {
            prepared.push(name);
            continue;
        }
        // Тот же объект, но уже нарисованный в другой системе дома: он лежит в библиотеке
        // ассетов, и рисовать его заново — значит сделать хуже, чем уже есть.
        const inLibrary = nameForms(stem).map((form) => fromLibrary.get(form)).find(Boolean);
        if (inLibrary) {
            prepared.push(name);
            continue;
        }
        missing.push(name);
    }
    return { drawn, prepared, missing };
}

/**
 * The files the step of the drawing is about.
 *
 * @param {{ drawn?: string[], prepared?: string[], missing?: string[] }} state
 * @returns {string[]} the files that have to be drawn
 * @exports
 * @ai.hint pure
 */
export function assetsToDraw(state = {}) {
    const missing = Array.isArray(state?.missing) ? state.missing : [];
    return missing.map((item) => String(item ?? '').trim()).filter(Boolean);
}

/**
 * The look of the **model**: младшая модель смотрит на диск и говорит, что она там
 * нашла.
 *
 * Код разбирает файлы сам, но он знает только имена. Модель смотрит **своими глазами**:
 * она видит картинку, которая лежит под другим именем, и вектор, который нарисован, но
 * называется иначе. Её ответ — основа решения, а разбор кода — проверка.
 *
 * Ответ модели может быть пустым (роль не ответила, или ответ не по схеме) — тогда
 * решение принимает разбор кода. Взгляд, который не состоялся, не должен ломать работу.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   pictures?: object[], vectors?: string[], runId?: string|null, notify?: Function,
 *   env?: object, signal?: AbortSignal|null, runContext?: object|null, input?: object|null }} request
 * @returns {Promise<{ toDraw: string[], state: object, text: string, warnings: string[],
 *   turns: number, model: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function lookAtAssets({
    client,
    config = {},
    root = process.cwd(),
    task = '',
    plan = null,
    pictures = [],
    vectors = [],
    runId = null,
    notify = () => {},
    env = process.env,
    signal = null,
    runContext = null,
    input = null,
} = {}) {
    const warnings = [];
    const empty = { toDraw: [], state: {}, text: '', warnings, turns: 0, model: null };
    if (!client?.responses) return empty;

    // Кандидаты: всё, что план просит нарисовать, **и всё, что уже нарисовано или
    // вырезано**.
    //
    // Раньше кандидатами были только `.svg` из плана. Но план лендинга не называет ни
    // одного SVG — картинки приходят из референса, и план про них молчит. Взгляд
    // поэтому не состоялся вовсе, и роль пошла рисовать заново то, что уже было
    // вырезано.
    //
    // Теперь кандидат — это **любая** картинка, о которой могут быть два мнения:
    // вырезка из референса и нарисованный вектор с тем же именем.
    const candidates = [];
    const add = (rel) => {
        const name = String(rel ?? '').trim().replace(/\\/g, '/');
        if (name && !candidates.includes(name)) candidates.push(name);
    };
    for (const step of Array.isArray(plan?.steps) ? plan.steps : []) {
        for (const file of Array.isArray(step?.files) ? step.files : []) {
            const rel = String(file ?? '').trim().replace(/\\/g, '/');
            if (rel && /\.(svg|png|jpe?g|webp|gif)$/i.test(rel)) add(rel);
        }
    }
    for (const picture of Array.isArray(pictures) ? pictures : []) {
        add(picture?.file);
    }
    for (const vector of Array.isArray(vectors) ? vectors : []) {
        add(vector);
    }
    if (!candidates.length) return empty;

    // A run with cut-outs of the reference has reference-derived graphics. The shared
    // library may hold old assets of other projects with the same words ("chess piece",
    // "badge"): they must not replace the cut-out of this reference.
    const library = pictures.length
        ? { found: [], warnings: [] }
        : await lookInLibrary({ config, root, vectors, pictures });
    warnings.push(...library.warnings);
    const inLibrary = library.found;

    try {
        const { runRole } = await import('../roles/index.js');
        const result = await runRole({
            client,
            config,
            role: 'inspector',
            input: [
                task ? String(task).trim() : '',
                '## The graphics to look at:',
                candidates.map((item) => `- ${item}`).join('\n'),
                inLibrary.length
                    ? '## The assets of the library of the house (already drawn, do not draw them again):\n'
                        + inLibrary.map((item) => `- ${item.name}: ${item.path}`).join('\n')
                    : '',
            ].filter(Boolean).join('\n\n'),
            context: {
                task: String(task ?? ''),
                step: { id: 'assets', title: 'Look at the graphics of the project', files: candidates },
                candidates,
                pictures,
                library: inLibrary,
            },
            root,
            env,
            maxTurns: config?.advisor?.maxTurns ?? 3,
            requireFiles: false,
            notify,
            runContext,
            stage: 'graphics',
            signal,
            inputChannel: input,
        });

        const data = result?.data ?? null;
        const list = Array.isArray(data?.graphics) ? data.graphics : [];
        if (!list.length) {
            warnings.push('Взгляд не ответил: решение принял разбор файлов.');
            return { ...empty, turns: result?.turns ?? 0, model: result?.model ?? null };
        }
        // Ответ модели: что надо нарисовать.
        const toDraw = list
            .filter((item) => String(item?.state ?? '').trim().toLowerCase() === 'missing')
            .map((item) => String(item?.path ?? '').trim().replace(/\\/g, '/'))
            .filter(Boolean);
        const state = {
            drawn: list.filter((i) => String(i?.state ?? '').toLowerCase() === 'drawn')
                .map((i) => String(i?.path ?? '').trim()).filter(Boolean),
            prepared: list.filter((i) => String(i?.state ?? '').toLowerCase() === 'prepared')
                .map((i) => String(i?.path ?? '').trim()).filter(Boolean),
            missing: toDraw,
        };
        return {
            toDraw,
            state,
            text: assetInspection(state),
            warnings,
            turns: result?.turns ?? 0,
            model: result?.model ?? null,
        };
    } catch (error) {
        warnings.push(`Взгляд не удался: ${error?.message ?? error}`);
        return empty;
    }
}

/**
 * The text of the look: what the role of the drawing has to know.
 *
 * The list is the **answer**: файлы, которые уже нарисованы, в рисунок не идут; вырезанные
 * из референса — тоже; рисовать надо только то, чего нет.
 *
 * @param {{ drawn?: string[], prepared?: string[], missing?: string[] }} state
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function assetInspection(state = {}) {
    const lines = ['## What the project already has'];
    const drawn = (state?.drawn ?? []).map((item) => String(item ?? '').trim()).filter(Boolean);
    const prepared = (state?.prepared ?? []).map((item) => String(item ?? '').trim()).filter(Boolean);
    const missing = (state?.missing ?? []).map((item) => String(item ?? '').trim()).filter(Boolean);

    lines.push(drawn.length
        ? `Already drawn, and they are not to be drawn again: ${drawn.join(', ')}.`
        : 'No graphic of this step is drawn yet.');
    lines.push(prepared.length
        ? `Cut out of the reference, and they ARE the asset: ${prepared.join(', ')}. Do not draw over them.`
        : 'No graphic of this step is cut out of the reference.');
    lines.push(missing.length
        ? `To draw: ${missing.join(', ')}.`
        : 'Nothing of this step has to be drawn.');
    return lines.join('\n');
}

/**
 * The assets of the library of the house, that the plan asks for.
 *
 *   Взгляд модели — платный осмотр: он стоит одного хода и одного ответа, и он нужен
 *   только тогда, когда **код** не может решить сам. Но код знает только имена файлов, а
 *   библиотека ассетов — это то, что уже нарисовано в других системах: там ассет лежит
 *   под другим именем, и по имени его не найти.
 *
 *   Поэтому порядок такой: сначала библиотека (бесплатно, по словам), потом — если
 *   ничего не нашлось — взгляд модели (платно, своими глазами).
 *
 * @param {{ config?: object, root?: string, vectors?: string[], pictures?: object[] }} request
 * @returns {Promise<{ found: Array<{ name: string, path: string, tags: string[] }>, warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function lookInLibrary({ config = {}, root = process.cwd(), vectors = [], pictures = [] } = {}) {
    const warnings = [];
    const found = [];
    if (config?.assets?.enabled === false) return { found, warnings };

    // Слова запроса: имена файлов плана и имена нарезок — без номера кадра и без слова
    // `asset`, как их видит `nameForms`.
    const words = new Set();
    const addWords = (rel) => {
        const stem = path.posix.basename(String(rel ?? '').trim().replace(/\\/g, '/')).replace(/\.[^.]+$/, '').toLowerCase();
        if (!stem) return;
        for (const form of stem.split('-')) {
            const word = form.replace(/^\d+$/, '').trim();
            if (word.length >= 3) words.add(word);
        }
    };
    for (const vector of Array.isArray(vectors) ? vectors : []) addWords(vector);
    for (const picture of Array.isArray(pictures) ? pictures : []) addWords(picture?.file ?? picture?.name ?? '');
    if (!words.size) return { found, warnings };

    const library = assetTools({ cwd: root, config });
    for (const word of [...words].slice(0, 8)) {
        try {
            const answer = await library.asset_search({ query: word, limit: 5 });
            for (const asset of answer?.assets ?? []) {
                if (found.some((item) => item.path === asset.path)) continue;
                found.push({ name: asset.name, path: asset.path, tags: asset.tags ?? [] });
            }
        } catch (error) {
            warnings.push(`The library of the assets did not answer: ${error?.message ?? error}`);
            break;
        }
    }
    return { found, warnings };
}
