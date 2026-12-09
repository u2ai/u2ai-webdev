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
export const BACK_REQUEST_FIELDS = Object.freeze(['prompt', 'path', 'purpose', 'outputTokens', 'from', 'to']);

/**
 * Сколько знаков старого файла уходят в узкий запрос.
 *
 * Старый текст нужен, чтобы править, а не выдумывать, но файл в десять тысяч
 * строк не влезает в узкий запрос: он режет его и говорит об этом.
 */
const EXISTING_LIMIT = 32 * 1024;

/**
 * Потолок **куска** файла, который дом шлёт модели под патч.
 *
 * Кусок — это место: строки, которые меняются, и немного вокруг. Файл целиком в
 * узкий запрос не идёт — иначе весь смысл обратного запроса теряется.
 */
const REGION_LIMIT = 24 * 1024;

/**
 * Сколько строк вокруг изменённого места идут в кусок.
 */
const REGION_CONTEXT = 12;

/**
 * Что модель сказала у ворот записи.
 *
 * Ворота — это **интент**: роль говорит, что она собирается записать, и как. Дом
 * берёт интент и делает запись сам: отдельным запросом к модели, с увеличенным
 * потолком вывода, потому что ответ — это целый файл.
 *
 * Обратный запрос — это просьба: «вот файл, вот что в нём должно быть». Без пути
 * или без промпта просьбы нет, и ворота работают как раньше: они открываются и
 * ждут обычной записи.
 *
 * Поле `how` — **как будет выполнено**: «whole file», «patch of lines 40-60», «append».
 * Роль говорит это сама, и дом знает, что делать с ответом: переписать файл целиком
 * или вставить кусок на место.
 *
 * @param {object} [arguments_] аргументы вызова
 * @returns {{ prompt: string, path: string, purpose: string, how: string, estimate: number|null,
 *   wanted: boolean }}
 * @exports
 * @ai.hint pure
 */
export function backRequestOf(arguments_ = null) {
    const args = arguments_ && typeof arguments_ === 'object' ? arguments_ : {};
    const prompt = String(args?.prompt ?? '').trim();
    const path = String(args?.path ?? '').trim();
    const purpose = String(args?.purpose ?? '').trim();
    const how = String(args?.how ?? '').trim();
    const raw = Number(args?.outputTokens);
    const estimate = Number.isFinite(raw) && raw > 0 ? raw : null;
    // **Место, которое меняется.** Роль может назвать строки: она их знает — она их
    // читала. Дом тогда шлёт модели именно этот кусок, а не весь файл.
    const from = Number.isSafeInteger(Number(args?.from)) && Number(args.from) > 0 ? Number(args.from) : 0;
    const to = Number.isSafeInteger(Number(args?.to)) && Number(args.to) >= from ? Number(args.to) : 0;
    return { prompt, path, purpose, how, estimate, from, to, wanted: Boolean(prompt && path) };
}

/**
 * Как будет выполнена запись: режим и границы.
 *
 * `whole` — файл пишется целиком. `patch` — вставляется кусок на место: дом знает
 * границы из намерения роли и не трогает остальное.
 *
 * @param {string} how что сказала роль
 * @returns {{ mode: 'whole'|'patch', text: string }}
 * @exports
 * @ai.hint pure
 */
export function howOf(how = '') {
    const said = String(how ?? '').trim();
    // «патч», «patch», «правка», «кусок» — всё одно и то же.
    if (/^(patch|правка|патч|кусок|часть)/i.test(said)) {
        return { mode: 'patch', text: said };
    }
    return { mode: 'whole', text: said };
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
export function backRequestInstructions({ role = '', path = '', kind = null, craft = '', guides = '', mode = 'whole', from = 0, to = 0 } = {}) {
    const lines = [
        'You write one file of a web project and answer with its whole text.',
        '',
        '- The answer **is** the text of the file: no preamble, no explanation, no markdown',
        '  fence around it, no note about what you did. The host writes the answer on the disk',
        '  under the exact path it gave you.',
    ];
    if (mode === 'patch') {
        // **Настоящий патч.** Модель отвечает не всем файлом, а **куском**: она говорит,
        // какие строки заменяет, и даёт их новый текст. Дом вклеивает кусок на место, и
        // остальное файла остаётся как было.
        lines.length = 0;
        lines.push(
            'You change part of one file of a web project and answer with the changed part.',
            '',
            '- The answer is the **new text of the lines you replace** — nothing else:',
            '  no preamble, no explanation, no markdown fence around it.',
            '- Begin the answer with the range of the lines you replace: `@@ 12-18 @@`, and',
            '  then the new text of those lines. Several ranges are allowed: one `@@` header',
            '  per range, the ranges in the order of the file.',
            '- The host applies the ranges to the file: the lines you did not name stay as',
            '  they are. Do not answer with the whole file — only with the changed lines.',
        );
        if (from > 0) {
            lines.push('', `- The lines to change are ${from}-${to || from}.`);
        }
    }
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
export function backRequestInput({ path = '', prompt = '', step = null, current = '', mode = 'whole', from = 0, to = 0 } = {}) {
    const lines = ['## The file', `- path: ${path}`];
    const files = Array.isArray(step?.files) ? step.files.map((item) => String(item ?? '').trim()).filter(Boolean) : [];
    const criteria = Array.isArray(step?.criteria) ? step.criteria.map((item) => String(item ?? '').trim()).filter(Boolean) : [];
    if (files.length) lines.push(`- the step owns: ${files.join(', ')}`);
    if (criteria.length) lines.push(`- acceptance criteria: ${criteria.join('; ')}`);
    lines.push('', '## What the file must contain', prompt);
    if (current) {
        if (mode === 'patch') {
            // **Кусок файла.** Дом шлёт место, а не файл: строки с их номерами, чтобы
            // модель сказала, какие строки меняет.
            const region = regionOf(current, { from, to });
            lines.push('', '## The file as it is now');
            if (region.cut) {
                lines.push('', `(the file is longer than this: it has ${region.total} lines, and only the `
                    + `first ${region.to} are shown)`);
            }
            lines.push('', 'The lines of the file, with their numbers:');
            const width = String(region.to).length;
            lines.push('');
            lines.push(region.lines.map((line, index) => `${String(region.from + index).padStart(width)}| ${line}`).join('\n'));
        } else {
            lines.push('', '## The file as it is now');
            lines.push('', 'Change only what has to change.');
            lines.push('', current);
        }
    }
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
 * The place of the file that the house sends to the model.
 *
 * Дом шлёт **кусок**: строки, которые меняются, и немного вокруг них. Файл целиком не
 * идёт в узкий запрос — иначе обратный запрос стоит столько же, сколько обычное чтение.
 *
 * Кусок выбирается так:
 *
 *   - роль назвала строки (`from`/`to`) — берутся они, с окружением;
 *   - файл влезает в потолок — берётся он весь;
 *   - файл не влезает — берётся его начало.
 *
 * @param {string} text the whole text of the file
 * @param {{ from?: number, to?: number, budget?: number, around?: number }} [options]
 * @returns {{ from: number, to: number, total: number, lines: string[], whole: boolean, cut: boolean }}
 * @exports
 * @ai.hint pure
 */
export function regionOf(text, { from = 0, to = 0, budget = REGION_LIMIT, around = REGION_CONTEXT } = {}) {
    const all = String(text ?? '').split(/\r?\n/);
    const total = all.length;
    const limit = Math.max(512, Number(budget) || REGION_LIMIT);
    const pad = Math.max(0, Number(around) || 0);

    const askedFrom = Number.isSafeInteger(from) && from > 0 ? from : 0;
    const askedTo = Number.isSafeInteger(to) && to >= askedFrom ? to : 0;
    if (askedFrom > 0) {
        const first = Math.max(1, askedFrom - pad);
        const last = Math.min(total, Math.max(askedTo + pad, askedFrom));
        return { from: first, to: last, total, lines: all.slice(first - 1, last), whole: false, cut: false };
    }

    // The whole file fits — it is the region.
    const bytes = Buffer.byteLength(all.join('\n'), 'utf8');
    if (bytes <= limit) {
        return { from: 1, to: total, total, lines: all, whole: true, cut: false };
    }

    // The file is big: the head of it is the region, and the model is told so.
    let kept = all;
    let size = bytes;
    while (size > limit && kept.length > 1) {
        kept = kept.slice(0, Math.max(1, Math.floor(kept.length * (limit / size) * 0.9)));
        size = Buffer.byteLength(kept.join('\n'), 'utf8');
    }
    return { from: 1, to: kept.length, total, lines: kept, whole: false, cut: true };
}

/**
 * The hunks of the answer of the model.
 *
 * Модель отвечает куском и говорит, какие строки он заменяет:
 *
 *     @@ 12-18 @@
 *     the new text of those lines
 *
 * Кусков может быть несколько — и каждый со своим диапазоном. Если ответа без
 * заголовков, дом считает его заменой **всего куска**, который он послал.
 *
 * @param {string} answer the answer of the model
 * @param {{ from?: number, to?: number }} [fallback] the region the house sent
 * @returns {Array<{ from: number, to: number, text: string }>}
 * @exports
 * @ai.hint pure
 */
export function hunksOf(answer, fallback = {}) {
    const raw = String(answer ?? '');
    const pattern = /^@@\s*(\d+)\s*-\s*(\d+)\s*@@\s*$/gm;
    const found = [...raw.matchAll(pattern)];
    if (!found.length) {
        const from = Number.isSafeInteger(fallback.from) && fallback.from > 0 ? fallback.from : 1;
        const to = Number.isSafeInteger(fallback.to) && fallback.to >= from ? fallback.to : from;
        return [{ from, to, text: raw.replace(/\s+$/, '') }];
    }
    const hunks = [];
    for (const [index, match] of found.entries()) {
        const start = match.index + match[0].length;
        const end = index + 1 < found.length ? found[index + 1].index : raw.length;
        const text = raw.slice(start, end).replace(/^\n/, '').replace(/\s+$/, '');
        hunks.push({
            from: Number(match[1]),
            to: Number(match[2]),
            text,
        });
    }
    return hunks;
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
 *   how?: string, estimate?: number|null, budget?: number|null, write?: Function|null,
 *   root?: string, signal?: AbortSignal|null, notify?: Function|null }} request
 * @returns {Promise<{ ok: boolean, path: string, content: string, bytes: number,
 *   answer: string, error: string|null, mode: string }>}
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
    how = '',
    estimate = null,
    budget = null,
    from = 0,
    to = 0,
    write = null,
    root = process.cwd(),
    signal = null,
    notify = null,
} = {}) {
    const rel = String(path ?? '').trim();
    const ask = String(prompt ?? '').trim();
    const mode = howOf(how);
    if (!rel || !ask) {
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: 'The request names no file or no task.', mode: mode.mode };
    }
    if (!client?.responses?.create) {
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: 'This run has no client for the model.', mode: mode.mode };
    }
    const said = String(purpose ?? '').trim();
    const guides = guidesForPurpose(said);
    const craft = craftFor(role, rel);
    const current = await existingText(root, rel);
    // **Режим записи.** Файла ещё нет — пишем его целиком. Файл есть — это **патч**:
    // модель отвечает куском, дом вклеивает его на место.
    const patch = mode.mode === 'patch' || (mode.mode === 'whole' && Boolean(current));
    const region = patch ? regionOf(current, { from, to }) : null;
    const instructions = backRequestInstructions({
        role,
        path: rel,
        kind: kindOf(rel),
        craft,
        mode: patch ? 'patch' : 'whole',
        from,
        to,
        guides: guides ? `## The standards of this purpose\n\n${guides}` : '',
    });
    const input = backRequestInput({
        path: rel,
        prompt: ask,
        step,
        current,
        mode: patch ? 'patch' : 'whole',
        from,
        to,
    });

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
            // **Потолок записи.** Этот запрос — единственное место, где пишется текст
            // файла, и он берёт потолок, который роль оценила у ворот: ответ — это
            // целый файл, и урезанного потолка ему не хватит.
            maxOutputTokens: Number.isSafeInteger(budget) && budget > 0 ? budget : null,
            verbosity: null,
            stream: false,
            signal,
            onEvent: notify ?? null,
        });
    } catch (error) {
        const message = String(error?.message ?? error ?? 'The host did not answer.');
        return { ok: false, path: rel, content: '', bytes: 0, answer: '', error: message, mode: mode.mode };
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
            mode: mode.mode,
        };
    }

    // **Куски ответа.** В режиме патча модель говорит, какие строки меняет, и даёт их
    // новый текст. Куски без заголовка — это замена всего куска, который дом послал.
    const hunks = patch ? hunksOf(content, { from: region?.from ?? 1, to: region?.to ?? 1 }) : null;
    const edits = hunks
        ? hunks.map((hunk) => ({ startLine: hunk.from, endLine: hunk.to, text: hunk.text }))
        : null;

    // Запись идёт через тот же инструмент, что и обычная: правила шага, границы
    // каталога и память прогона — те же самые.
    let answer = '';
    if (typeof write === 'function') {
        try {
            answer = String(await write(rel, content, { mode: patch ? 'patch' : mode.mode, edits }) ?? '');
        } catch (error) {
            return {
                ok: false,
                path: rel,
                content,
                bytes: Buffer.byteLength(content, 'utf8'),
                answer: '',
                error: String(error?.message ?? error ?? 'The file could not be written.'),
                mode: mode.mode,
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
        mode: patch ? 'patch' : mode.mode,
        edits,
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
        // **Что стало.** Роль знает, что в файле: при патче — кусок, который она
        // заменила, и она правит дальше без чтения.
        const edits = Array.isArray(result?.edits) ? result.edits : [];
        if (edits.length) {
            const ranges = edits
                .map((edit) => `${edit.startLine}-${edit.endLine}`)
                .join(', ');
            const changed = edits
                .map((edit) => String(edit.text ?? '').split(/\r?\n/)[0] ?? '')
                .filter(Boolean)
                .slice(0, 3)
                .join(' / ');
            return `Write-ready. The file ${result.path} is changed (${result.bytes} bytes) — the lines `
                + `${ranges} are replaced${changed ? ` with: ${changed}` : ''}. It is on the disk.`;
        }
        return `Write-ready. The file ${result.path} is written (${result.bytes} bytes) — it is on the disk.`;
    }
    const reason = String(result?.error ?? 'the request failed');
    return `Write-ready, but the file was not written: ${reason}. `
        + `Write it yourself with \`write_file\` if you can, or say what went wrong in the notes of the answer.`;
}
