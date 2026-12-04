/**
 * @file src/openai/responses.js
 * @module openai/responses
 * @purpose Build Responses API request bodies and parse their answers.
 * @depends openai/api
 * @usedBy openai/client, roles/index
 * @exports buildResponsesBody, parseResponse, extractToolCalls, imagePart, textPart, functionTool
 * @ai.tags responses
 * @ai.hint pure
 */
import { normalizeUsage, outputText, refusalText } from './api.js';
import { MAX_ASSET_BYTES, assetPart, scrubDataUrls, scrubItems } from '../shared/data-urls.js';
import JSON5 from 'json5';
import { parseData } from '../shared/formats.js';
import { formatHint } from '../shared/model-format.js';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const textOf = (value) => (typeof value === 'string' ? value : '');

/**
 * A text input part.
 * @param {string} text
 * @returns {object}
 * @ai.hint pure
 */
export function textPart(text) {
    return { type: 'input_text', text: String(text ?? '') };
}

/**
 * An image input part from raw bytes: the API takes a data URL, not a file.
 * @param {Buffer|Uint8Array} bytes
 * @param {string} mime image mime type
 * @returns {object}
 * @ai.hint pure
 */
export function imagePart(bytes, mime = 'image/png') {
    const data = Buffer.isBuffer(bytes) ? bytes.toString('base64') : Buffer.from(bytes).toString('base64');
    return { type: 'input_image', image_url: `data:${mime};base64,${data}` };
}

/**
 * A function tool definition in the Responses shape.
 * @param {string} name
 * @param {string} description
 * @param {object} parameters JSON schema of the arguments
 * @returns {object}
 * @ai.hint pure
 */
export function functionTool(name, description, parameters) {
    return {
        type: 'function',
        name,
        description,
        parameters: isRecord(parameters) ? parameters : { type: 'object', properties: {} },
    };
}

/**
 * Build the body of a Responses API request.
 *
 * The builder is the only place that knows the wire names, so the stages speak in
 * domain terms (instructions, a text prompt, attached images, a JSON schema) and the
 * transport stays replaceable.
 * @param {object} params
 * @param {string} params.model model id
 * @param {string|null} [params.instructions] system instructions of the role
 * @param {string|object[]|null} [params.input] user text or ready input items
 * @param {object[]} [params.parts] extra input parts (images) for the user message
 * @param {object[]} [params.tools] function tools
 * @param {object|null} [params.schema] JSON schema the answer must follow
 * @param {string} [params.schemaName] name of the schema tool
 * @param {'auto'|'tool'|'format'} [params.schemaChannel] where the schema is put:
 *   `tool` makes it a function the model calls, `format` pins the text of the answer to it,
 *   `auto` picks `tool` when the role has other tools and `format` otherwise.
 * @param {string|null} [params.outputFormat] the format the answer of the model is in:
 *   `json`, `json5`, `json6`, `jsox`, `toon` or `yaml`. Без него ответ идёт в JSON:
 *   формат ответа — это часть контракта роли, и менять его молча нельзя.
 * @param {string|null} [params.effort] reasoning effort
 * @param {string|null} [params.summary] reasoning summary mode
 * @param {string|null} [params.mode] gateway reasoning mode
 * @param {number|null} [params.maxOutputTokens]
 * @param {number|null} [params.temperature]
 * @param {boolean} [params.store] send `store: true`
 * @param {string|null} [params.truncation]
 * @param {boolean} [params.stream]
 * @param {string|null} [params.previousResponseId]
 * @returns {object} the request body
 */
export function buildResponsesBody({
    model,
    instructions = null,
    input = null,
    parts = null,
    tools = null,
    schema = null,
    schemaName = 'response',
    schemaChannel = 'auto',
    outputFormat = null,
    strict = true,
    effort = null,
    summary = null,
    mode = null,
    maxOutputTokens = null,
    temperature = null,
    store = false,
    truncation = null,
    verbosity = null,
    stream = false,
    previousResponseId = null,
    toolChoice = null,
    parallelToolCalls = null,
} = {}) {
    const body = { model };
    // The instructions are text: a data URL in them is cut out and replaced with a note.
    const clean = scrubDataUrls(textOf(instructions));
    if (clean.text.trim()) body.instructions = clean.text;
    if (previousResponseId) body.previous_response_id = previousResponseId;

    // Input: a ready item list is passed through, text and parts are packed into one user message.
    //
    // The data URLs are cut out of the text of the conversation and put into the request as
    // what they are: a picture goes as a picture, a file goes as a file. The model sees the
    // same thing, and the text does not carry a wall of base64.
    if (Array.isArray(input)) {
        const scrubbed = scrubItems(input, { maxAssetBytes: MAX_ASSET_BYTES });
        body.input = scrubbed.items;
        const parts = scrubbed.assets.map((asset) => assetPart(asset)).filter(Boolean);
        if (parts.length) {
            body.input = [
                ...body.input,
                {
                    role: 'user',
                    content: [
                        textPart('The data of the messages above is attached here: the picture and the files travel as themselves, not as text.'),
                        ...parts,
                    ],
                },
            ];
        }
    } else {
        const content = [];
        const scrubbed = scrubDataUrls(textOf(input), { maxAssetBytes: MAX_ASSET_BYTES });
        if (scrubbed.text.trim()) content.push(textPart(scrubbed.text));
        for (const part of scrubbed.assets.map((asset) => assetPart(asset)).filter(Boolean)) {
            content.push(part);
        }
        for (const part of Array.isArray(parts) ? parts : []) {
            if (!part) continue;
            content.push(part);
        }
        body.input = content.length
            ? [{ role: 'user', content }]
            : [{ role: 'user', content: [{ type: 'input_text', text: '' }] }];
    }

    const toolList = Array.isArray(tools) ? tools.filter((tool) => isRecord(tool)) : [];
    const hasSchema = isRecord(schema);

    // Where the schema travels. A role that has tools needs the schema to be a tool as well:
    // with a `text.format` rule in place the model answers straight away with the skeleton of
    // the schema instead of working, and the tools are never called.
    const channel = !hasSchema
        ? 'none'
        : (schemaChannel === 'auto' ? (toolList.length ? 'tool' : 'format') : schemaChannel);

    if (hasSchema && channel !== 'none') {
        // The schema travels as a tool in every channel: a host that does not know the
        // `text.format` rule still answers with the call of the tool.
        //
        // **Формат ответа не пишется в описание инструмента.** Аргументы вызова читает
        // хост, и читает их **только как JSON**. Сказать модели «пиши в TOON» там, где
        // ответ уходит вызовом инструмента, — значит сломать разбор ответа: модель
        // напишет TOON в аргументах, и хост его не прочитает.
        //
        // Формат ответа выбирается там, где ответ идёт **текстом** — и там дом сам
        // разбирает его общим парсером, который понимает и TOON, и JSON5, и YAML.
        toolList.push({
            type: 'function',
            name: schemaName,
            description: `Submit the final ${schemaName}. Call this tool exactly once, with the complete answer; do not answer in prose.`,
            parameters: schema,
            strict,
        });
    }    if (toolList.length) body.tools = toolList;
    if (toolChoice) body.tool_choice = toolChoice;
    if (parallelToolCalls === true) body.parallel_tool_calls = true;

    if (hasSchema && channel === 'format') {
        body.text = { format: { type: 'json_schema', name: schemaName, schema, strict } };
    }

    // **Формат ответа, когда ответ идёт текстом.** Роль без схемы отвечает текстом, и
    // текст можно положить в выгодный формат: TOON сжимает таблицу, JSON5 читается как
    // JSON и стоит меньше. Дом разбирает такой ответ общим парсером, который понимает
    // все форматы, что дом знает.
    //
    // Формат **не** ставится, когда ответ уходит вызовом инструмента: аргументы вызова
    // читает хост, и читает их **только как JSON**. Сказать модели «пиши в TOON» там —
    // значит сломать разбор ответа.
    const format = String(outputFormat ?? '').trim().toLowerCase();
    if (format && format !== 'json' && !hasSchema) {
        body.instructions = [body.instructions, formatHint(format)].filter(Boolean).join('\n\n');
        body.text = { ...(body.text ?? {}), format: { type: 'text' } };
    }

    const reasoning = {};
    if (effort) reasoning.effort = effort;
    if (summary) reasoning.summary = summary;
    if (mode && mode !== 'off') reasoning.mode = mode;
    if (Object.keys(reasoning).length) body.reasoning = reasoning;

    if (Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0) body.max_output_tokens = maxOutputTokens;
    if (typeof temperature === 'number') body.temperature = temperature;
    if (typeof verbosity === 'string') body.text = { ...(body.text ?? {}), verbosity };
    if (store) body.store = true;
    if (textOf(truncation)) body.truncation = truncation;
    if (stream) body.stream = true;
    return body;
}

/**
 * Tool calls of a response, in the shape the stage code reads.
 * @param {object} raw a Responses API answer
 * @returns {Array<{ id: string|null, name: string, arguments: object, raw: string }>}
 */
export function extractToolCalls(raw) {
    const out = [];
    for (const item of Array.isArray(raw?.output) ? raw.output : []) {
        if (item?.type !== 'function_call') continue;
        const rawArgs = textOf(item.arguments) || '{}';
        let args = null;
        let parseError = null;
        try {
            // JSON5: модель пишет «почти JSON» — одинарные кавычки, висячие запятые,
            // комментарии. Строгий разбор терял вызов целиком, и ход уходил впустую.
            args = JSON5.parse(rawArgs);
            if (!args || typeof args !== 'object' || Array.isArray(args)) {
                parseError = 'arguments must be a JSON object';
                args = null;
            }
        } catch (error) {
            parseError = error?.message ?? 'invalid JSON';
        }
        out.push({ id: item.id ?? null, callId: item.call_id ?? null, name: textOf(item.name), arguments: args, parseError, raw: rawArgs });
    }
    return out;
}

/**
 * The outermost balanced `{…}` or `[…]` span of a text. Brackets inside strings are
 * ignored; a span that never closes returns null.
 * @param {string} text
 * @returns {string|null}
 * @ai.hint pure
 */
function findBalancedJson(text) {
    for (let start = 0; start < text.length; start += 1) {
        if (text[start] !== '{' && text[start] !== '[') continue;
        let depth = 0;
        let inString = false;
        for (let i = start; i < text.length; i += 1) {
            const ch = text[i];
            if (inString) {
                if (ch === '\\') i += 1;
                else if (ch === '"') inString = false;
                continue;
            }
            if (ch === '"') { inString = true; continue; }
            if (ch === '{' || ch === '[') depth += 1;
            else if (ch === '}' || ch === ']') {
                depth -= 1;
                if (depth === 0) return text.slice(start, i + 1);
                if (depth < 0) break;
            }
        }
    }
    return null;
}

/**
 * Parse a Responses API answer into a stable shape.
 *
 * `text` is the whole answer, `data` is the answer parsed as JSON (null when it is not JSON),
 * `toolCalls` are the function calls the model asked for.
 * @param {object} raw
 * @returns {{ id: string|null, status: string, model: string|null, text: string, data: object|null, toolCalls: object[], usage: object|null, refusal: string, error: object|null, raw: object }}
 */
export function parseResponse(raw) {
    const text = textOf(raw?.output_text) || outputText(raw);
    let data = null;
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        // JSON5: ответ роли — это текст модели, и «почти JSON» (одинарные кавычки, висячие
        // запятые) разбирается так же, как строгий JSON.
        try { data = JSON5.parse(trimmed); } catch { data = null; }
    }
    if (data === null && trimmed) {
        // Ответ чат-бота: модель прислала JSON внутри прозы или в Markdown-плашке
        // («Вот структура: ```json {…} ```»). Такой ответ — не повод терять данные роли:
        // вынимаем JSON так же, как это делает монолит, — плашка, затем самый внешний
        // сбалансированный {…}/[…], затем JSON5.
        const fence = /```(?:json5|json)?\s*\n?([\s\S]*?)```/i.exec(trimmed);
        if (fence) {
            try { data = JSON5.parse(fence[1].trim()); } catch { data = null; }
        }
        if (data === null) {
            const span = findBalancedJson(trimmed);
            if (span) {
                try { data = JSON5.parse(span); } catch { data = null; }
            }
        }
    }
    if (data === null && trimmed) {
        // Формат ответа не всегда известен: модель могла ответить в TOON или в YAML.
        // Общий парсер дома разбирает все форматы, что он знает.
        const parsed = parseData(trimmed);
        if (parsed.ok) data = parsed.value;
    }
    return {
        id: raw?.id ?? null,
        status: raw?.status ?? 'completed',
        model: raw?.model ?? null,
        text,
        data,
        toolCalls: extractToolCalls(raw),
        usage: normalizeUsage(raw?.usage),
        refusal: refusalText(raw),
        error: raw?.error ?? null,
        raw,
    };
}
