/**
 * @file src/stages/polish.js
 * @module stages/polish
 * @purpose Полировка написанного: страница собирается, снимается, и младшая модель
 *          смотрит на неё и правит то, что старшая написала.
 *
 *   Стадия `sight` делала это отдельным шагом прогона — и она **не доезжала**. В прогоне
 *   `P9RE` стадия письма упала на скрипте, `sight` осталась `pending`, и страница с
 *   сломанной вёрсткой осталась неполированной: модель, что видела бы снимок, до неё не
 *   дошла.
 *
 *   Полировка — часть работы, а не отдельный заход. Поэтому она живёт здесь и зовётся
 *   **изнутри** стадии письма: страница собрана и снята сразу после того, как стили
 *   написаны, и младшая модель правит их, имея при себе снимок, референс, имена
 *   разметки и числа сверки.
 *
 *   Кто полирует: **младшая модель семейства**. Старшая написала — старшая и не должна
 *   переписывать: работа сильной модели уходит в замену, и прогон отдаёт деньги за
 *   текст, который никто не проверял.
 *
 * @depends stages/sight, stages/vision, stages/dev-server, stages/step, roles/index
 * @usedBy stages/write
 * @exports polishStyles
 * @ai.tags stages, styles, polish, vision
 * @ai.hint io
 * @changed 2026-12-01 Полировка переехала внутрь стадии письма: отдельная стадия не
 *                       доезжала, когда письмо падало.
 */

import { runRole } from '../roles/index.js';
import { readReferences } from '../inputs/references.js';
import { applyStyles, stylesOnly } from './sight.js';
import { picturePart, shootPage, comparePictures, designWidth } from './vision.js';
import { buildProject, ensurePage } from './dev-server.js';
import { applyFiles, filesBlock, visibleFiles } from './step.js';
import { stylesOf } from './style-entry.js';
import { projectFiles } from './project-files.js';
import { markupNamesOf } from '../agent/markup-styles.js';
import { markupNamesBlock } from './markup-names.js';

/**
 * Полировка стилей по снимку страницы.
 *
 * Страница собирается, снимается и сверяется с референсом; младшая модель получает и
 * снимок, и референс, и имена разметки, и числа сверки — и правит таблицу стилей.
 *
 * @param {{ client: object, config?: object, root?: string, task?: string, plan?: object|null,
 *   architecture?: object|null, inputs?: object|null, env?: object, notify?: Function,
 *   runContext?: object|null, input?: object|null, signal?: AbortSignal|null }} request
 * @returns {Promise<{ ok: boolean, shots: string[], written: string[], replaced: string[],
 *   comparisons: object[], warnings: string[], skipped: boolean }>}
 * @exports
 * @ai.hint io
 */
export async function polishStyles({
    client,
    config = {},
    root = process.cwd(),
    task = '',
    plan = null,
    architecture = null,
    inputs = null,
    env = process.env,
    notify = () => {},
    runContext = null,
    input = null,
    signal = null,
} = {}) {
    const warnings = [];
    const shots = [];
    const written = [];
    const replaced = [];
    const comparisons = [];

    const reference = await readReferences(root, inputs?.references ?? []);
    warnings.push(...reference.warnings);
    // Без картинки макета полировка не знает, к чему идти: сверять не с чем.
    if (!reference.names.length) {
        return { ok: true, shots, written, replaced, comparisons, warnings, skipped: true };
    }

    const settings = config?.browser ?? {};
    const viewport = settings.viewport ?? {};
    const width = Number.isSafeInteger(viewport.width) ? viewport.width : 1440;
    const height = Number.isSafeInteger(viewport.height) ? viewport.height : 900;
    const timeoutMs = Number.isSafeInteger(settings.timeoutMs) ? settings.timeoutMs : 45_000;
    const compareOn = String(settings.compare ?? 'auto') === 'always'
        || (String(settings.compare ?? 'auto') === 'auto' && reference.names.length > 0);
    const dprs = Array.isArray(settings.compareDprs) ? settings.compareDprs : undefined;
    const design = compareOn ? designWidth({ reference: reference.sizes[0], targetWidth: width, dprs }) : null;
    const atDesignSize = settings.compareAtDesignWidth !== false;
    const shotWidth = design?.width && atDesignSize ? design.width : width;
    const shotHeight = design?.height && atDesignSize ? design.height : height;

    // Страница должна быть собрана: иначе снимать нечего.
    const built = await buildProject({ root, env });
    if (built.ran && !built.ok) {
        warnings.push(`Сборка проекта не удалась: ${built.reason ?? 'причина неизвестна'}.`);
        return { ok: true, shots, written, replaced, comparisons, warnings, skipped: true };
    }
    let live = { url: null, live: false, stop: async () => {}, reason: null };
    try {
        live = await ensurePage({
            root,
            config,
            env,
            timeoutMs: Number.isSafeInteger(settings.devTimeoutMs) ? settings.devTimeoutMs : 60_000,
        });
        if (live.reason) warnings.push(`Живая страница недоступна: ${live.reason}`);
    } catch (error) {
        warnings.push(`Живая страница недоступна: ${error?.message ?? error}`);
    }

    try {
        const shot = await shootPage({
            root, config, env, width: shotWidth, height: shotHeight, timeoutMs, url: live.url,
        });
        shots.push(shot.rel);
        notify({
            type: 'stage.shot',
            stage: 'write',
            path: shot.rel,
            bytes: shot.bytes,
            engine: shot.engine,
            width: shotWidth,
            height: shotHeight,
        });

        let comparison = null;
        if (compareOn && reference.names.length) {
            try {
                comparison = await comparePictures({
                    root,
                    reference: reference.names[0],
                    result: shot.rel,
                    config,
                    env,
                    targetWidth: shotWidth,
                });
                if (!comparison.ok) {
                    warnings.push(`Сверка с референсом не выполнена: ${comparison.reason ?? 'причина неизвестна'}`);
                }
            } catch (error) {
                warnings.push(`Сверка с референсом не выполнена: ${error?.message ?? error}`);
            }
        }
        if (comparison?.ok) {
            notify({
                type: 'stage.compare',
                stage: 'write',
                reference: comparison.reference?.path ?? reference.names[0],
                dpr: comparison.design?.dpr ?? null,
                designWidth: comparison.design?.width ?? null,
                designHeight: comparison.design?.height ?? null,
                similarity: comparison.similarity ?? null,
                rmse: comparison.metrics?.rmse?.toFixed?.(3) ?? null,
                ssim: comparison.metrics?.ssim ?? null,
                difference: comparison.difference?.rel ?? null,
                shot: shot.rel,
            });
            comparisons.push({
                shot: shot.rel,
                reference: comparison.reference?.path ?? null,
                dpr: comparison.design?.dpr ?? null,
                designWidth: comparison.design?.width ?? null,
                designHeight: comparison.design?.height ?? null,
                similarity: comparison.similarity ?? null,
                rmse: comparison.metrics?.rmse ?? null,
                ssim: comparison.metrics?.ssim ?? null,
                difference: comparison.difference?.rel ?? null,
            });
        }

        // Таблицы стилей проекта — единственное, что полировка имеет право править.
        const { styles: styleFiles } = await projectFiles(root, plan);
        if (!styleFiles.length) {
            return { ok: true, shots, written, replaced, comparisons, warnings, skipped: true };
        }
        const current = filesBlock(await visibleFiles(root, { files: styleFiles }, plan));
        // Имена разметки: полировка отвечает на те же имена, что и писатель.
        const names = markupNamesBlock(await markupNamesOf({
            root,
            markup: (await projectFiles(root, plan)).markup,
        }));
        const parts = [await picturePart(root, shot.rel), ...reference.parts].filter(Boolean);
        if (comparison?.difference?.rel) {
            const difference = await picturePart(root, comparison.difference.rel);
            if (difference) parts.push(difference);
        }

        const result = await runRole({
            client,
            config,
            role: 'styler',
            input: [
                current,
                names,
                polishPrompt({ reference: reference.names, shot: shot.rel, comparison, log: shot.log }),
            ].filter(Boolean).join('\n\n'),
            context: {
                task: String(task ?? ''),
                brief: '',
                reference: reference.names,
                referenceSizes: reference.sizes,
                design: Boolean(inputs),
                styles: await stylesOf({ plan, architecture, config, root }),
            },
            root,
            env,
            maxTurns: config?.stages?.styler?.maxTurns ?? null,
            parts,
            notify,
            runContext,
            stage: 'write',
            // Полировка — работа хвоста лестницы: младшая модель смотрит на страницу и
            // правит то, что старшая написала.
            phase: 'polish',
            inputChannel: input,
            requireFiles: true,
            signal,
        });

        const files = Array.isArray(result?.data?.files) ? result.data.files : [];
        if (!files.length) {
            return { ok: true, shots, written, replaced, comparisons, warnings, skipped: false };
        }
        const only = stylesOnly(styleFiles, files);
        if (only.skipped.length) {
            warnings.push(`Файлы не стилей не тронуты: ${only.skipped.join(', ')}.`);
        }
        if (!only.files.length) {
            return { ok: true, shots, written, replaced, comparisons, warnings, skipped: false };
        }
        const applied = await applyStyles({ root, files: only.files });
        warnings.push(...applied.warnings);
        written.push(...applied.written);
        replaced.push(...applied.replaced);
        for (const rel of [...applied.written, ...applied.replaced]) {
            await runContext?.file?.(rel);
        }
        const notes = String(result?.data?.notes ?? '').trim();
        if (notes) await runContext?.set?.('the page', notes);
        return { ok: true, shots, written, replaced, comparisons, warnings, skipped: false };
    } catch (error) {
        // Полировка не должна ронять прогон: страница написана, и ревью скажет, чего не
        // хватает.
        warnings.push(`Полировка не выполнена: ${error?.message ?? error}`);
        return { ok: true, shots, written, replaced, comparisons, warnings, skipped: true };
    } finally {
        await live.stop?.();
    }
}

/**
 * Задание полировки: что модель видит и что должна сделать.
 * @param {{ reference?: string[], shot?: string, comparison?: object|null, log?: string }} request
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function polishPrompt({ reference = [], shot = '', comparison = null, log = '' } = {}) {
    const lines = [
        '## The page as it is now',
        `The screenshot of the page is attached to this request: ${shot}.`,
        `The reference of the design is attached too: ${reference.join(', ')}.`,
        'Compare them and fix the styles where the page differs from the design.',
    ];
    if (comparison?.ok) {
        lines.push(
            '',
            `The similarity is ${comparison.similarity ?? '?'}%, the difference (RMSE) is `
                + `${comparison.metrics?.rmse?.toFixed?.(3) ?? '?'}.`,
            comparison.difference?.rel ? `The picture of the difference: ${comparison.difference.rel}.` : '',
        );
    }
    if (String(log ?? '').trim()) {
        lines.push('', 'The log of the page:', String(log).trim().slice(0, 2000));
    }
    lines.push(
        '',
        'Fix the styles only: the markup is written, and the names are not yours to change.',
        'If the page already matches the design, say so and change nothing.',
    );
    return lines.filter(Boolean).join('\n');
}
