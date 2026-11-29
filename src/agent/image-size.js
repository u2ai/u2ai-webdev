/**
 * @file src/agent/image-size.js
 * @module agent/image-size
 * @purpose The size of a picture, read from its own bytes — and never from the eyes of the model.
 *
 *   Модели, которая рисует, нужен размер картинки: чтобы знать, во сколько пикселей её
 *   рисовать, и чтобы не гадать. В прогоне `P3RE` роль тратила ход на
 *   `magick identify -format "%wx%h %[channels]"` — а это отдельный процесс, отдельная
 *   программа и отдельная зависимость от ImageMagick.
 *
 *   У дома уже есть `imageSize(bytes, mime)` в `inputs/assets.js`: он читает PNG, JPEG,
 *   GIF и WebP прямо из заголовка, без процесса и без платы за глаза. Чего не хватало:
 *
 *   - **SVG.** У вектора нет фиксированного размера, но есть `viewBox`, `width` и
 *     `height` — их читать надо, и они важнее: по `viewBox` рисуют.
 *   - **инструмента.** Модель должна спросить размер **одним вызовом**, а не гонять
 *     ImageMagick.
 *
 *   Модуль делает и то и другое: `pictureSize(root, file)` читает размер любой картинки
 *   проекта, а `pictureSizes(root, files)` — сразу нескольких.
 *
 * @depends node:path, node:fs/promises, inputs/assets
 * @usedBy agent/tools, stages/graphics
 * @exports pictureSize, pictureSizes, svgSize, formatSize
 * @ai.tags images, size, svg
 * @ai.hint io
 * @changed 2026-11-29 Размер картинки читается из её байтов: SVG добавлен, и модель
 *                       спрашивает размер одним вызовом, а не через ImageMagick.
 */

import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { detectImageMime, imageSize } from '../inputs/assets.js';

/**
 * The size of a vector graphic: its `viewBox` and its `width`/`height`.
 *
 * У SVG нет фиксированного размера: он тянется. Но у него есть **два** числа, которые
 * важны:
 *
 * - `viewBox` — координатное пространство, в котором нарисован вектор. По нему рисуют:
 *   это «размер в единицах рисунка».
 * - `width`/`height` — размер, который вектор **просит**. Он в единицах CSS, и часто
 *   процентный.
 *
 * @param {string} text the text of the file
 * @returns {{ width: number|null, height: number|null, viewBox: string|null,
 *   unit: string, ratio: number|null }}
 * @exports
 * @ai.hint pure
 */
export function svgSize(text) {
    const source = String(text ?? '');
    const empty = { width: null, height: null, viewBox: null, unit: 'px', ratio: null };
    if (!source.trim()) return empty;
    // `viewBox="0 0 100 100"` — четыре числа, и первые два это начало координат.
    const box = /viewBox\s*=\s*["']([^"']+)["']/i.exec(source);
    let width = null;
    let height = null;
    let viewBox = null;
    let unit = 'px';
    if (box) {
        viewBox = box[1].trim();
        const parts = viewBox.split(/[\s,]+/).map(Number).filter((item) => Number.isFinite(item));
        if (parts.length === 4) {
            width = parts[2];
            height = parts[3];
        }
    }
    // `width="24"` и `height="24"`, и единица рядом: `24px`, `24em`, `100%`.
    const w = /\bwidth\s*=\s*["']([^"']+)["']/i.exec(source);
    const h = /\bheight\s*=\s*["']([^"']+)["']/i.exec(source);
    const number = (value) => {
        const parsed = /^(-?[\d.]+)\s*([a-z%]*)$/i.exec(String(value ?? '').trim());
        if (!parsed) return null;
        const size = Number(parsed[1]);
        if (!Number.isFinite(size)) return null;
        if (parsed[2]) unit = parsed[2];
        return size;
    };
    if (w) width = number(w[1]) ?? width;
    if (h) height = number(h[1]) ?? height;
    // Процент не даёт размера: он говорит «сколько дадут», а не «сколько есть».
    if (unit === '%') {
        width = null;
        height = null;
    }
    const ratio = width && height ? Math.round((width / height) * 1000) / 1000 : null;
    return { width, height, viewBox, unit, ratio };
}

/**
 * The size of a picture of the project.
 *
 * @param {string} root the working directory of the project
 * @param {string} file the path of the picture, relative to the project
 * @returns {Promise<{ path: string, mime: string|null, width: number|null, height: number|null,
 *   viewBox: string|null, ratio: number|null, bytes: number|null, error: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function pictureSize(root, file) {
    const rel = String(file ?? '').trim().replace(/\\/g, '/');
    if (!rel) {
        return { path: '', mime: null, width: null, height: null, viewBox: null, ratio: null, bytes: null, error: 'The path is empty.' };
    }
    const full = path.resolve(root, rel);
    let bytes;
    try {
        bytes = await readFile(full);
    } catch (error) {
        return { path: rel, mime: null, width: null, height: null, viewBox: null, ratio: null, bytes: null, error: `The file is not readable: ${error?.message ?? error}` };
    }
    const mime = detectImageMime(full, bytes);
    if (mime === 'image/svg+xml' || /\.svg$/i.test(rel)) {
        const size = svgSize(bytes.toString('utf8'));
        return {
            path: rel,
            mime: 'image/svg+xml',
            width: size.width,
            height: size.height,
            viewBox: size.viewBox,
            ratio: size.ratio,
            bytes: bytes.length,
            error: null,
        };
    }
    const size = imageSize(bytes, mime);
    const known = size.width !== null && size.height !== null;
    return {
        path: rel,
        mime,
        width: size.width,
        height: size.height,
        viewBox: null,
        ratio: size.width && size.height ? Math.round((size.width / size.height) * 1000) / 1000 : null,
        bytes: bytes.length,
        error: known ? null : 'The size of this format is not read.',
    };
}

/**
 * The sizes of several pictures of the project.
 *
 * @param {string} root the working directory of the project
 * @param {string[]} files the paths, relative to the project
 * @returns {Promise<Array<object>>}
 * @exports
 * @ai.hint io
 */
export async function pictureSizes(root, files = []) {
    const out = [];
    for (const file of Array.isArray(files) ? files : []) {
        out.push(await pictureSize(root, file));
    }
    return out;
}

/**
 * The size of a picture, in one line.
 *
 * @param {object} size the size
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function formatSize(size) {
    if (!size) return '';
    if (size.error && size.width === null) return `${size.path}: ${size.error}`;
    const parts = [];
    if (size.width !== null && size.height !== null) parts.push(`${size.width}×${size.height}`);
    if (size.viewBox) parts.push(`viewBox ${size.viewBox}`);
    if (size.ratio !== null && size.ratio !== undefined) parts.push(`the ratio ${size.ratio}`);
    if (size.bytes !== null && size.bytes !== undefined) parts.push(`${size.bytes} байт`);
    return parts.length ? `${size.path}: ${parts.join(', ')}` : `${size.path}: размер неизвестен`;
}
