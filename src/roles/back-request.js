/**
 * @file src/roles/back-request.js
 * @module roles/back-request
 * @purpose Обратный запрос: роль просит — дом пишет.
 *
 *   Ворота записи (`write_ready`) умеют теперь не только открыться, но и **сделать
 *   запись**: роль называет файл и то, что в нём должно быть, — а дом спрашивает
 *   модель узким запросом и получает готовый текст файла.
 *
 *   Зачем так. Запись — самая дорогая часть работы, и она стоит столько, сколько
 *   занял весь ход: история чтения, отчёты о прочитанном, всё это лежит в запросе
 *   записи. Узкий запрос про один файл стоит в разы меньше, и **текст файла не
 *   проходит через контекст роли** — он идёт от модели к диску напрямую. Экономнее
 *   и быстрее: роль не тратит ход на то, чтобы пересказать содержимое файла в
 *   аргументы вызова.
 *
 *   Что меняется у роли. Вместо «вызови `write_file` с содержимым» она говорит
 *   «вот файл, вот что в нём должно быть». Содержимое приходит уже готовым.
 *   Явный `write_file` остаётся — но его приоритет ниже: он нужен там, где
 *   обратный запрос не годится (правка существующего места, двоичный файл).
 *
 *   Смещение тут от **явного** к **частично неявному**: роль не пишет файл, она
 *   просит о записи, и запись происходит по её слову.
 *
 * @depends openai/responses, roles/chunks, roles/purpose, agent/paths
 * @usedBy roles/index
 * @exports BACK_REQUEST_FIELDS, backRequestOf, backRequestInstructions, backRequestInput,
 *          contentOf, runBackRequest, backRequestAnswer
 * @ai.tags roles, purpose, budget, tokens
 * @ai.hint io
 * @changed 2026-11-30 Обратный запрос: ворота записи пишут файл сами, по словам роли.
 */

import { readFile } from 'node:fs/promises';
import { parseResponse, textPart } from '../openai/responses.js';
import { resolveInside } from '../agent/paths.js';
import { chunkText, chunksFor, kindOf, PHASES } from './chunks.js';
import { guidesForPurpose } from './purpose.js';

/**
 * Поля обратного запроса, что ворота записи знают.
 *
 * @type {ReadonlyArray<string>}
 * @exports
 * @ai.hint pure
 */
export const BACK_REQUEST_FIELDS = Object.freeze(['prompt', 'path', 'purpose', 'outputTokens']);

/**
 * Сколько знаков старого файла уходят в узкий запрос.
 *
 * Старый текст нужен, чтобы править, а не выдумывать, но файл в десять тысяч
 * строк не влезает в узкий запрос: он режет его и говорит об этом.
 */
const EXISTING_LIMIT = 32 * 1024;

/**
 * Что модель сказала у ворот записи.
 *
 * Обратный запрос — это просьба: «вот файл, вот что в нём должно быть». Без пути
 * или без промпта просьбы нет, и ворота работают как раньше: они открываются и
 * ждут обычной записи.
 *
 * @param {object} [arguments_] аргументы вызова
 * @returns {{ prompt: string, path: string, purpose: string, estimate: number|null,
 *   wanted: boolean }}
 * @exports
 * @ai.hint pure
 */
export function backRequestOf(arguments_ = null) {
    const args = arguments_ && typeof arguments_ === 'object' ? arguments_ : {};
    const prompt = String(args?.prompt ?? '').trim();
    const path = String(args?.path ?? '').trim();
    const purpose = String(args?.purpose ?? '').trim();
    const raw = Number(args?.outputTokens);
    const estimate = Number.isFinite(raw) && raw > 0 ? raw : null;
    return { prompt, path, purpose, estimate, wanted: Boolean(prompt && path) };
}

/**
 * Язык файла по его расширению: ответ роли знает язык, и отчёт читает его.
 *
 * @param {string} rel путь файла
 * @returns {string}
 * @ai.hint pure
 */
export function languageOf(rel = '') {
    const name = String(rel ?? '').trim().toLowerCase();
    const ext = name.slice(name.lastIndexOf('.') + 1);
    const known = {
        html: 'html', htm: 'html', css: 'css', scss: 'scss', sass: 'sass', less: 'less',
        js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', json: 'json',
        md: 'md', svg: 'svg', vue: 'vue', svelte: 'svelte', yaml: 'yaml', yml: 'yaml',
    };
    return known[ext] ?? ext ?? '';
}

/**
 * Текст файла из ответа модели.
 *
 * Ответ не обязан быть JSON: дом сам решает, что пришло. Три случая:
 *
 *   - объект с полем `content` (или `file`, или `text`) — берётся это поле;
 *   - текст в тройных кавычках — берётся то, что между ними;
 *   - обычный текст — берётся он сам.
 *
 * @param {object} answer разобранный ответ модели
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function contentOf(answer = null) {
    const raw = String(answer?.text ?? '');
    const trimmed = raw.trim();
    if (!trimmed) return '';
    // JSON с полем содержимого: ответ модели в формате, который дом понимает.
    if (trimmed.startsWith('{')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                for (const key of ['content', 'file', 'text', 'code']) {
                    const value = parsed[key];
                    if (typeof value === 'string' && value.trim()) return value;
                }
            }
        } catch {
            // Это не JSON: ответ идёт как текст, и разбирать его нечего.
        }
    }
    // Текст в тройных кавычках: дом срезает ограждение, а прозу вокруг — нет.
    const fence = /```[a-z0-9+#-]*\s*\n([\s\S]*?)```/i.exec(trimmed);
    if (fence) return fence[1].replace(/\n+$/, '');
    return raw;
}

/**
 * Инструкции узкого запроса: пиши один файл и отвечай его текстом.
 *
 * **Окно записи едет сюда.** Ремесло файла и границы шага нужны тому, кто пишет текст,
 * — а текст пишет модель в этом запросе. Раньше окно приходило в контекст роли
 * следующим ходом, уже после записи: правила приходили слишком поздно, и файл был
 * написан без них.
 *
 * Правил инструментов здесь нет: инструментов в узком запросе нет, и упоминать
 * `patch_file` — упоминать то, чего нет.
 *
 * @param {{ role?: string, path?: string, kind?: string|null, craft?: string, guides?: string }} request
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function backRequestInstructions({ role = '', path = '', kind = null, craft = '', guides = '' } = {}) {
    const lines = [
        'You write one file of a web project and answer with its whole text.',
        '',
        '- The answer **is** the text of the file: no preamble, no explanation, no markdown',
        '  fence around it, no note about what you did. The host writes the answer on the disk',
        '  under the exact path it gave you.',
    ];
    if (path) lines.push('', `- The file is \`${path}\`${kind ? ` (${kind})` : ''}.`);
    if (craft) lines.push('', craft);
    if (guides) lines.push('', guides);
    return lines.join('\n');
}

/**
 * Задание узкого запроса: файл, что в нём должно быть, и то, что уже есть.
 *
 * @param {{ path?: string, prompt?: string, step?: object|null, current?: string }} request
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function backRequestInput({ path = '', prompt = '', step = null, current = '' } = {}) {
    const lines = ['## The file', `- path: ${path}`];
    const files = Array.isArray(step?.files) ? step.files.map((item) => String(item ?? '').trim()).filter(Boolean) : [];
    const criteria = Array.isArray(step?.criteria) ? step.criteria.map((item) => String(item ?? '').trim()).filter(Boolean) : [];
    if (files.length) lines.push(`- the step owns: ${files.join(', ')}`);
    if (criteria.length) lines.push(`- acceptance criteria: ${criteria.join('; ')}`);
    lines.push('', '## What the file must contain', prompt);
    if (current) lines.push('', '## The file as it is now', 'Change only what has to change.', '', current);
    return lines.join('\n');
}

/**
 * Ремесло файла для узкого запроса: правила вида файла, без правил инструментов.
 *
 * Правила инструментов (`write_file`, `batch`) узкому запросу не нужны: там нет
 * инструментов, там только текст. А правила ремесла — нужны: они и есть разница
 * между файлом, который собрали, и файлом, который сделали.
 *
 * @param {string} role the role that writes
 * @param {string} path the path of the file
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
/**
 * Окно записи и ремесло файла для узкого запроса.
 *
 * Здесь **окно записи** — то, что верно при любом способе записи: файл должен быть
 * закончен, путь — точным, стиль — стилем проекта. И ремесло вида файла: оно и есть
 * разница между файлом, который собрали, и файлом, который сделали.
 *
 * Правил инструментов тут нет: в узком запросе инструментов нет.
 *
 * @param {string} role the role that writes
 * @param {string} path the path of the file
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function craftFor(role = '', path = '') {
    return chunkText(chunksFor({ role, phase: PHASES.WINDOW, files: [path] }));
}

/**
 * Текущий текст файла, если файл уже есть.
 *
 * @param {string} root корень проекта
 * @param {string} path путь файла
 * @returns {Promise<string>} текст файла; пустая строка, когда файла нет
 * @ai.hint io
 */
export async function existingText(root, path = '') {
    const rel = String(path ?? '').trim();
    if (!rel) return '';
    try {
        const { abs } = await resolveInside(root, rel, { allowRoot: false });
        const bytes = await readFile(abs);
        const text = bytes.toString('utf8');
        return text.length > EXISTING_LIMIT
            ? `${text.slice(0, EXISTING_LIMIT)}\n\n(the file is longer than this: ${text.length} characters)`
            : text;
    } catch {
        // Файла ещё нет: это обычное дело, а не поломка.
        return '';
    }
}

/**
 * Обратный запрос: модель пишет файл, дом кладёт его на диск.
 *
 * Запрос узкий: инструкции, ремесло файла, гайды назначения, задание роли и —
 * если файл уже есть — его нынешний текст. Никакой истории роли в нём нет, и
 * текст готового файла не возвращается в контекст роли: он идёт на диск.
 *
 * @param {{ client: object, config?: object, model?: string|null, effort?: string|null,
 *   role?: string, step?: object|null, path: string, prompt: string, purpose?: string,
 *   estimate?: number|null, budget?: number|null, write?: Function|null, root?: string,
 *   signal?: AbortSignal|null, notify?: Function|null }} request
 * @returns {Promise<{ ok: boolean, path: string, content: string, bytes: number,
 *   answer: string, error: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function runBackRequest({
    client = null,
    config = {},
    model = null,
    effort = null,
    role = '',
    step = null,
    path = '',
    prompt = '',
    purpose = '',
    estimate = null,
    budget = null,
    write = null,
    root = process.cwd(),
    signal = null,
    notify = null,
} = {}) {
    const rel = String(path ?? '').trim();
    const ask = String(prompt ?? '').trim();
    if (!rel || !ask) {
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: 'The request names no file or no task.' };
    }
    if (!client?.responses?.create) {
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: 'This run has no client for the model.' };
    }
    const said = String(purpose ?? '').trim();
    const guides = guidesForPurpose(said);
    const craft = craftFor(role, rel);
    const current = await existingText(root, rel);
    const instructions = backRequestInstructions({
        role,
        path: rel,
        kind: kindOf(rel),
        craft,
        guides: guides ? `## The standards of this purpose\n\n${guides}` : '',
    });
    const input = backRequestInput({ path: rel, prompt: ask, step, current });

    let raw;
    try {
        raw = await client.responses.create({
            model: model ?? null,
            instructions,
            input: [{ role: 'user', content: [textPart(input)] }],
            // Узкий запрос — без инструментов и без схемы: модели нужен текст файла,
            // и ничего больше.
            tools: null,
            schema: null,
            effort,
            summary: null,
            maxOutputTokens: Number.isSafeInteger(budget) && budget > 0 ? budget : null,
            verbosity: null,
            stream: false,
            signal,
            onEvent: notify ?? null,
        });
    } catch (error) {
        const message = String(error?.message ?? error ?? 'The host did not answer.');
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: message };
    }

    const parsed = parseResponse(raw);
    const content = contentOf(parsed);
    if (!content.trim()) {
        return {
            ok: false,
            path: rel,
            content: '',
            bytes: 0,
            answer: '',
            error: parsed.refusal
                ? `The model refused: ${parsed.refusal}`
                : 'The model answered with no text of the file.',
        };
    }

    // Запись идёт через тот же инструмент, что и обычная: правила шага, границы
    // каталога и память прогона — те же самые.
    let answer = '';
    if (typeof write === 'function') {
        try {
            answer = String(await write(rel, content) ?? '');
        } catch (error) {
            return {
                ok: false,
                path: rel,
                content,
                bytes: Buffer.byteLength(content, 'utf8'),
                answer: '',
                error: String(error?.message ?? error ?? 'The file could not be written.'),
            };
        }
    }
    return {
        ok: true,
        path: rel,
        content,
        bytes: Buffer.byteLength(content, 'utf8'),
        answer,
        error: null,
    };
}

/**
 * Ответ ворот записи после обратного запроса.
 *
 * @param {{ ok?: boolean, path?: string, bytes?: number, error?: string|null }} result
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function backRequestAnswer(result = {}) {
    if (result?.ok) {
        return `Write-ready. The file ${result.path} is written (${result.bytes} bytes) — it is on the disk.`;
    }
    const reason = String(result?.error ?? 'the request failed');
    return `Write-ready, but the file was not written: ${reason}. `
        + `Write it yourself with \`write_file\` if you can, or say what went wrong in the notes of the answer.`;
}
