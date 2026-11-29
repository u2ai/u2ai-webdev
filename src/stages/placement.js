/**
 * @file src/stages/placement.js
 * @module stages/placement
 * @purpose Раскладка ассетов: дом сам решает, где лежит картинка, и кладёт её туда.
 *
 *   Проблема, которую этот модуль решает, выросла из прогона `P3RE`:
 *
 *   - вырезки референса лежат в `assets/import/` — это **склад**;
 *   - страница ссылается на `assets/images/` — это **место**;
 *   - роль `artist` получала в своём шаге файлы **склада** (`assets/import/award-badge.png`),
 *     и критерий шага говорил «положи на место под `assets/`».
 *
 *   Список файлов и критерий говорили разное, и роль выиграла списком: вектор лежал рядом
 *   с вырезкой, в `import/`, а разметка ссылалась на `import/` — потому что там было
 *   свежее.
 *
 *   **Вывод: раскладка не должна быть шагом роли.** Роль рисует; дом раскладывает. Дом
 *   знает, где склад и где место, и он же пересчитывает пути в манифесте ассетов, который
 *   читает разметка.
 *
 *   Модуль делает три вещи:
 *
 *   1. `placeOf(picture, settings)` — **место** картинки: `assets/images/<name>.<ext>`.
 *   2. `placeAssets(...)` — раскладывает: копирует из склада на место, и рисует рядом
 *      только то, чего на месте ещё нет.
 *   3. `rewriteMarkup(...)` — переписывает ссылки разметки с места на место, если роль
 *      оставила ссылку на склад.
 *
 * @depends node:path, node:fs/promises
 * @usedBy stages/graphics, stages/assets
 * @exports placeOf, placeAssets, rewriteMarkup, ASSET_SUBDIR
 * @ai.tags stages, assets, placement, paths
 * @ai.hint io
 * @changed 2026-11-29 Раскладка стала работой дома: место считается по правилам, а не
 *                       по списку файлов шага, и роль больше не путает склад с местом.
 */

import path from 'node:path';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';

/**
 * The subdirectory of the assets where the pictures of the page live.
 *
 * `assets/import/` — склад; `assets/images/` — место. Страница ссылается на место.
 */
export const ASSET_SUBDIR = 'images';

/**
 * The place of a picture: the path the page links.
 *
 * @param {object} picture the picture of the run
 * @param {{ assetsDir?: string, subdir?: string }} [settings]
 * @returns {string} the path of the place, relative to the project
 * @exports
 * @ai.hint pure
 */
export function placeOf(picture, settings = {}) {
    const assetsDir = String(settings.assetsDir ?? 'assets').replace(/\/+$/, '');
    const subdir = String(settings.subdir ?? ASSET_SUBDIR).replace(/^\/+|\/+$/g, '');
    const file = String(picture?.file ?? '').trim().replace(/\\/g, '/');
    const base = file ? file.slice(file.lastIndexOf('/') + 1) : '';
    const name = String(picture?.name ?? base.replace(/\.[^.]+$/, '')).trim();
    const ext = base.includes('.') ? base.slice(base.lastIndexOf('.')).toLowerCase() : '.png';
    if (!name) return '';
    return subdir ? `${assetsDir}/${subdir}/${name}${ext}` : `${assetsDir}/${name}${ext}`;
}

/**
 * Put the pictures of the run on their places.
 *
 * Файл **переносится**: вырезка из склада копируется на место, и источник остаётся —
 * потому что по нему и дальше видно, что было вырезано из референса.
 *
 * Картинка, которая на месте **уже есть**, не трогается: она готова, и второй раз её
 * класть — значит рисковать готовым.
 *
 * @param {{ root: string, pictures?: object[], settings?: object }} request
 * @returns {Promise<{ placed: object[], skipped: object[], warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function placeAssets({ root, pictures = [], settings = {} } = {}) {
    const warnings = [];
    const placed = [];
    const skipped = [];
    for (const picture of Array.isArray(pictures) ? pictures : []) {
        const from = String(picture?.file ?? '').trim().replace(/\\/g, '/');
        const to = placeOf(picture, settings);
        if (!from || !to) continue;
        const source = path.join(root, from);
        const target = path.join(root, to);
        const sourceThere = await stat(source).then((info) => info.isFile()).catch(() => false);
        const targetThere = await stat(target).then((info) => info.isFile()).catch(() => false);
        if (!sourceThere) {
            warnings.push(`Вырезка не на диске: ${from}.`);
            continue;
        }
        if (targetThere) {
            // Место занято: готовое не трогают.
            skipped.push({ ...picture, file: to, place: to, source: from });
            continue;
        }
        try {
            await mkdir(path.dirname(target), { recursive: true });
            await copyFile(source, target);
            const info = await stat(target);
            placed.push({ ...picture, file: to, place: to, source: from, bytes: info.size });
        } catch (error) {
            warnings.push(`Картинка не поставлена на место (${from} → ${to}): ${error?.message ?? error}`);
        }
    }
    return { placed, skipped, warnings };
}

/**
 * Rewrite the links of the markup that point at the stock, so they point at the place.
 *
 * Разметка иногда ссылается на `assets/import/award-badge.svg` — потому что там лежала
 * свежая версия. Место картинки — `assets/images/award-badge.svg`, и ссылка должна вести
 * туда: `import/` — склад, и он не должен попасть в сборку.
 *
 * @param {{ root: string, files?: string[], mapping?: { from: string, to: string }[] }} request
 * @returns {Promise<{ changed: string[], warnings: string[] }>}
 * @exports
 * @ai.hint io
 */
export async function rewriteMarkup({ root, files = [], mapping = [] } = {}) {
    const warnings = [];
    const changed = [];
    const pairs = (Array.isArray(mapping) ? mapping : [])
        .map((item) => ({
            from: String(item?.from ?? '').trim().replace(/\\/g, '/'),
            to: String(item?.to ?? '').trim().replace(/\\/g, '/'),
        }))
        .filter((item) => item.from && item.to && item.from !== item.to);
    if (!pairs.length) return { changed, warnings };
    for (const file of Array.isArray(files) ? files : []) {
        const rel = String(file ?? '').trim().replace(/\\/g, '/');
        if (!rel) continue;
        const target = path.join(root, rel);
        const text = await readFile(target, 'utf8').catch(() => null);
        if (text === null) continue;
        let after = text;
        for (const pair of pairs) {
            // Ссылка может быть `./assets/import/x.svg` или `assets/import/x.svg`.
            after = after.split(pair.from).join(pair.to);
        }
        if (after === text) continue;
        try {
            await writeFile(target, after, 'utf8');
            changed.push(rel);
        } catch (error) {
            warnings.push(`Ссылки не переписаны в ${rel}: ${error?.message ?? error}`);
        }
    }
    return { changed, warnings };
}
