/**
 * @file src/openai/client.js
 * @module openai/client
 * @purpose API client: Responses API first, Chat Completions as transport fallback, backend
 *          rotation with retries.
 * @depends node:crypto, node:timers/promises, openai/api, openai/http, openai/chat, openai/responses
 * @usedBy cli, shared/pipeline, roles/index
 * @exports createClient, ApiError, retryDelayMs, resolveBackends
 * @ai.tags openai, client, api
 * @ai.hint io
 * @ai.hint legacy-0.2
 */
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseJson5 } from '@u2ai/shared/formats';
import { ApiError, isModelRefusal, outOfCredit } from '@u2ai/shared/openai-errors';
import { createHttp, readBody } from '@u2ai/shared/openai-http';
import { parseSSE } from '@u2ai/shared/openai-sse';
import { buildResponsesBody, createStreamReducer } from '@u2ai/shared/openai-responses';
import { createApiLogger, redactBody } from '@u2ai/shared/openai-log';
import { getModelProfile, snapEffort } from '@u2ai/shared/model';
import { modelNameVariants, resolveModelRef } from '@u2ai/shared/model-refs';
import {
    CHAT_PATH, chatGaps, createChatStreamReducer, normalizeChatResult,
    responsesRouteUnsupported, stripRejectedFields, stripRejectedResponsesFields, toChatBody,
} from '@u2ai/shared/openai-chat';

/** Statuses worth another try on the same backend. */
const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

/**
 * The statuses that mean the request itself was refused.
 *
 * `400` — the request is wrong, and the same request stays wrong. `401`/`403` — the access is
 * closed, and the same key stays closed. Повтор такого запроса не лечит ничего: он только
 * жжёт время и молчит. Повторяется только то, что может пройти.
 */
const REFUSED_STATUS = new Set([400, 401, 403, 404, 405, 422]);

const defaults = Object.freeze({
    baseURL: 'https://api.openai.com/v1/',
    retries: 3,
    maxErrorBytes: 64 * 1024,
    maxResponseBytes: 256 * 1024 * 1024,
    maxEventBytes: 32 * 1024 * 1024,
});

/** Headers the client sets itself; a backend header must not replace them. */
const RESERVED_HEADERS = new Set(['authorization', 'content-type', 'accept', 'x-client-request-id']);

/** RFC 7230 token characters for header names. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const textOf = (value) => (typeof value === 'string' ? value : '');
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * The header that carries the session when the host refused the field in the body.
 *
 * RouterAI takes the session both ways: as `session_id` in the body and as the header
 * `X-Session-Id`. A host that refuses the field by name may still read the header, and a
 * host that knows neither ignores a header it does not know — so the session survives the
 * refusal instead of being thrown away with the field.
 * @param {object} body the body before the field went away
 * @param {string[]} removed the fields the host refused by name
 * @returns {object|null} the headers of the repeated request
 * @ai.hint pure
 */
function sessionHeader(body, removed) {
    const id = textOf(body?.session_id);
    if (!Array.isArray(removed) || !removed.includes('session_id') || !id) return null;
    return { 'X-Session-Id': id };
}

/**
 * Normalize a base URL and require a path that ends with `/`.
 * @param {string} value
 * @returns {URL}
 * @ai.hint pure
 */
function normalizeBaseURL(value) {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) {
        throw new TypeError('The base URL must not contain credentials, a query or a fragment.');
    }
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url;
}

/**
 * Stringify and check per-backend headers. Reserved names are ignored: auth and content
 * headers belong to the client.
 * @param {object|null|undefined} headers
 * @returns {Record<string, string>}
 * @ai.hint pure
 */
function normalizeHeaders(headers) {
    if (!isRecord(headers)) return {};
    const out = {};
    for (const [name, value] of Object.entries(headers)) {
        if (!HEADER_NAME.test(name) || RESERVED_HEADERS.has(name.toLowerCase()) || value == null) continue;
        const text = String(value);
        if (/[\r\n]/.test(text)) throw new TypeError(`Header ${name} contains a line break.`);
        out[name] = text;
    }
    return out;
}

/**
 * Delay before a retry. A positive Retry-After wins, capped at 60 seconds; otherwise backoff
 * with jitter. HTTP 429 waits at least 3 seconds so a repeat does not look like a burst.
 * @param {number} attempt
 * @param {string|number|null} retryAfter
 * @param {number|null} [status]
 * @returns {number}
 * @exports
 * @ai.hint pure
 */
export function retryDelayMs(attempt, retryAfter, status = null) {
    const header = Number(retryAfter);
    const fromHeader = Number.isFinite(header) && header > 0 ? Math.min(header * 1000, 60_000) : 0;
    const backoff = Math.min(500 * 2 ** attempt + Math.random() * 250, 20_000);
    const delay = Math.max(fromHeader, backoff);
    if (status === 429) return Math.max(delay, 3000);
    return fromHeader > 0 ? fromHeader : backoff;
}

/**
 * The key of a backend entry: the inline key, then the named environment variable.
 * @param {object} entry
 * @param {Record<string, string|undefined>} env
 * @returns {string|null}
 * @ai.hint pure
 */
function keyOf(entry, env) {
    if (typeof entry?.apiKey === 'string' && entry.apiKey.trim()) return entry.apiKey.trim();
    if (typeof entry?.env === 'string' && entry.env) {
        const value = env?.[entry.env];
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return null;
}

/**
 * The ordered backends of one route kind.
 *
 * This CLI talks to text models only: `backends` is the list, and a per-model
 * list in `modelsBackends` wins over the general one (a model is often served
 * by a host that the general list does not know about).
 * @param {object} config
 * @param {{ kind?: 'text', model?: string|null, env?: object }} [options]
 * @returns {Array<{ baseURL: string, apiKey: string|null, headers: object, body: object, supports: object }>}
 * @exports
 */
export function resolveBackends(config, { kind = 'text', model = null, env = process.env } = {}) {
    const general = config?.backends;
    const perModel = model ? config?.modelsBackends?.[model] : null;
    const entries = Array.isArray(perModel) && perModel.length ? perModel : (Array.isArray(general) ? general : []);

    const chain = [];
    for (const entry of entries) {
        if (!isRecord(entry)) continue;
        const baseURL = textOf(entry.baseURL ?? entry.baseUrl).trim();
        if (!baseURL) continue;
        chain.push({
            baseURL,
            apiKey: keyOf(entry, env),
            headers: normalizeHeaders(entry.headers),
            body: isRecord(entry.body) ? { ...entry.body } : {},
            supports: isRecord(entry.supports) ? { ...entry.supports } : {},
        });
    }
    if (chain.some((item) => item.apiKey)) return chain.filter((item) => item.apiKey);

    // No keyed backend: the primary URL and key of the config are the only option left.
    const baseURL = textOf(config?.baseURL).trim();
    if (!baseURL) return chain;
    return [{
        baseURL,
        apiKey: textOf(config?.apiKey).trim() || null,
        headers: {},
        body: {},
        supports: {},
    }, ...chain.filter((item) => item.baseURL !== baseURL)];
}

/**
 * How often the run says that it is alive while a request is in flight.
 *
 * A thinking model may work for minutes before it answers. The terminal says so, so the
 * silence is not read as a hang.
 * @type {number}
 * @ai.hint pure
 */
const WAIT_INTERVAL_MS = 20_000;

/**
 * Create an API client for the configured backends.
 *
 * The client owns the transport only: it knows the routes, the retries and the rotation
 * between hosts. What a request means is decided by the caller (roles, stages).
 * @param {{ config: object, env?: object, signal?: AbortSignal|null, onEvent?: Function|null }} opts
 * @returns {Promise<object>}
 */
export async function createClient({ config, env = process.env, signal = null, onEvent = null, root = process.cwd() } = {}) {
    const transport = createHttp({
        // **The error of the API belongs to the package**, and so does the name of the
        // program in the header: the transport of the house is one, the words are ours.
        ApiError,
        userAgent: 'ai-webdev/0.3 (node)',
        // A thinking model may work for minutes without a word: a short idle timeout
        // throws the reasoning away and asks the same question again.
        idleTimeoutMs: Number.isSafeInteger(config?.timeoutMs) ? config.timeoutMs : 900_000,
        connectTimeoutMs: 30_000,
    });
    const retries = Number.isSafeInteger(config?.limits?.requestRetries)
        ? config.limits.requestRetries
        : (Number.isSafeInteger(config?.retries) ? config.retries : defaults.retries);
    const announce = (event) => { try { onEvent?.(event); } catch { /* an observer never breaks a request */ } };
    // The style of the model name a host takes (`openai/gpt-6.1-terra` vs `gpt-6.1-terra`).
    const modelStyles = new Map();
    // The hosts that refused for the lack of money: they are not asked again in this run.
    const brokeHosts = new Set();

    // The log of the calls: one JSON record per request, with the whole chain of hosts.
    // The records live in the house of the project: `.ai/logs/api/`.
    const logger = createApiLogger({
        dir: config?.logging?.enabled ? (config?.logging?.dir ?? null) : null,
        cwd: root,
    });

    /**
     * Build an ApiError out of a failed response.
     * @param {{ status: number, headers: object, body: AsyncGenerator<Buffer> }} res
     * @param {string} clientRequestId
     * @returns {Promise<ApiError>}
     * @ai.hint io
     */
    async function apiErrorFrom(res, clientRequestId) {
        const raw = await readBody(res.body, defaults.maxErrorBytes, { truncate: true }).catch(() => Buffer.alloc(0));
        const text = raw.toString('utf8').trim();
        let parsed = null;
        try { parsed = parseJson5(text); } catch { parsed = null; }
        const err = isRecord(parsed) ? (parsed.error ?? parsed) : null;
        const details = isRecord(err) ? err : {};
        const fromBody = typeof err === 'string' ? err : textOf(details.message);
        const message = (fromBody || text).slice(0, 2000) || `HTTP ${res.status}`;
        return new ApiError(message, {
            code: 'API_ERROR',
            status: res.status,
            requestId: res.headers['x-request-id'] ?? null,
            clientRequestId,
            retryAfter: res.headers['retry-after'] ?? null,
            apiCode: details.code ?? null,
            apiType: details.type ?? null,
            param: details.param ?? null,
            retryable: RETRYABLE_STATUS.has(res.status),
        });
    }

    /**
     * Send one request to one backend, with the configured number of retries.
     * @param {object} backend
     * @param {string} path route relative to the base URL
     * @param {{ method?: string, body?: object, rawBody?: Buffer|string, contentType?: string, signal?: AbortSignal|null, stream?: boolean, onEvent?: Function|null }} options
     * @returns {Promise<object>}
     * @ai.hint io
     */
    async function send(backend, path, {
        method = 'POST', body = null, rawBody = null, contentType = 'application/json',
        signal: callSignal = null, stream = false, onEvent = null, idleTimeoutMs = null,
        headers: extraHeaders = null,
    } = {}) {
        const root = normalizeBaseURL(backend.baseURL);
        const url = new URL(path, root);
        let attempt = 0;
        for (;;) {
            const clientRequestId = randomUUID();
            const headers = {
                Authorization: `Bearer ${backend.apiKey ?? ''}`,
                'X-Client-Request-Id': clientRequestId,
                ...backend.headers,
                ...(extraHeaders ?? {}),
            };
            if (rawBody !== null) headers['Content-Type'] = contentType;
            else if (body !== null) headers['Content-Type'] = 'application/json';
            if (stream) headers.Accept = 'text/event-stream';

            let res;
            try {
                res = await transport.request({
                    url,
                    method,
                    headers,
                    body: rawBody !== null ? rawBody : (body !== null ? JSON.stringify(body) : undefined),
                    signal: callSignal ?? signal,
                    // The limit of the turn: a host that says nothing longer than that is not
                    // asked again — the turn is lost, and the stage says which.
                    ...(Number.isSafeInteger(idleTimeoutMs) && idleTimeoutMs > 0 ? { idleTimeout: idleTimeoutMs } : {}),
                });
            } catch (error) {
                const wrapped = error instanceof ApiError
                    ? error
                    : new ApiError(`Network error: ${error.message}`, { code: 'NETWORK_ERROR', retryable: true, cause: error });
                if (wrapped.code === 'ABORTED' || error?.name === 'AbortError') throw wrapped;
                // A host that says nothing is not a host to ask again: the same question
                // would wait the same silence. The next host of the chain answers.
                if (wrapped.code === 'TIMEOUT') throw wrapped;
                if (attempt < retries && wrapped.retryable !== false) {
                    const delay = retryDelayMs(attempt, null, null);
                    announce({ type: 'request.retry', attempt: attempt + 1, delayMs: delay, error: wrapped.message });
                    await sleep(delay);
                    attempt++;
                    continue;
                }
                throw wrapped;
            }

            if (res.status >= 400) {
                const error = await apiErrorFrom(res, clientRequestId);
                // Отказ запроса повтором не лечится: тот же запрос останется отказом.
                if (REFUSED_STATUS.has(res.status)) {
                    announce({ type: 'request.refused', backend: backend.baseURL, status: res.status, error: error.message });
                    throw error;
                }
                if (attempt < retries && RETRYABLE_STATUS.has(res.status)) {
                    const delay = retryDelayMs(attempt, error.retryAfter, res.status);
                    announce({ type: 'request.retry', attempt: attempt + 1, delayMs: delay, error: error.message });
                    await sleep(delay);
                    attempt++;
                    continue;
                }
                throw error;
            }

            return { res, backend, root };
        }
    }

    /**
     * Read a JSON answer.
     * @param {AsyncGenerator<Buffer>} body
     * @returns {Promise<object>}
     * @ai.hint io
     */
    async function readJson(body) {
        const raw = await readBody(body, defaults.maxResponseBytes);
        const text = raw.toString('utf8');
        if (!text.trim()) return {};
        try { return parseJson5(text); } catch { return { raw: text }; }
    }

    /**
     * Call one route on one backend, without the rotation.
     * The channels below need it: a task id belongs to the host that created it.
     * @param {object} backend
     * @param {string} path route relative to the base URL
     * @param {{ method?: string, body?: object, rawBody?: Buffer|string, contentType?: string, signal?: AbortSignal|null, stream?: boolean, onEvent?: Function|null, model?: string|null }} options
     * @returns {Promise<object>}
     * @ai.hint io
     */
    async function callBackend(backend, path, {
        method = 'POST', body = null, rawBody = null, contentType = 'application/json',
        signal: callSignal = null, stream = false, onEvent: callEvent = null, model = null,
        idleTimeoutMs = null, headers: extraHeaders = null,
    } = {}) {
        announce({ type: 'request.start', backend: backend.baseURL, path, model });
        const { res } = await send(backend, path, {
            method, body, rawBody, contentType, signal: callSignal, stream, onEvent: callEvent,
            idleTimeoutMs, headers: extraHeaders,
        });
        return stream
            ? await readStream(res.body, { kind: stream === 'chat' ? 'chat' : 'responses', model, onEvent: callEvent })
            : await readJson(res.body);
    }

    /**
     * Read a streamed answer and reduce it to the final response object.
     * @param {AsyncGenerator<Buffer>} body
     * @param {{ kind: 'responses'|'chat', model: string|null, onEvent?: Function|null }} options
     * @returns {Promise<object>}
     * @ai.hint io
     */
    async function readStream(body, { kind, model, onEvent: streamEvent = null }) {
        const reducer = kind === 'chat'
            ? createChatStreamReducer({ emit: streamEvent ?? (() => {}), model, ApiError })
            : createStreamReducer({ emit: streamEvent ?? (() => {}) });
        for await (const event of parseSSE(body, { maxEventBytes: defaults.maxEventBytes, requireType: kind !== 'chat' , ApiError })) {
            reducer.handle(event);
        }
        if (reducer.streamError) throw reducer.streamError;
        return reducer.response;
    }

    /**
     * Call a route, rotating over the backends of the kind.
     * @param {string} path
     * @param {object} options
     * @returns {Promise<object>}
     * @ai.hint io
     */
    async function call(path, {
        method = 'POST', body = null, rawBody = null, contentType = 'application/json',
        kind = 'text', model = null, signal: callSignal = null, stream = false,
        onEvent: callEvent = null, supports = null, idleTimeoutMs = null, headers: extraHeaders = null,
    } = {}) {
        const chain = resolveBackends(config, { kind, model, env });
        if (!chain.length) {
            throw new ApiError('No backend is configured for this request.', { code: 'NO_BACKEND' });
        }
        // A thinking model may work for minutes without a word. The heartbeat says that
        // the run is alive: the silence of the terminal is not the hang of the run.
        // The heartbeat belongs to the silence: while the model streams, the run is
        // alive and says so with the stream itself.
        const waitStarted = Date.now();
        let lastActivity = waitStarted;
        const waitTimer = setInterval(() => {
            if (Date.now() - lastActivity < WAIT_INTERVAL_MS) return;
            announce({ type: 'request.wait', path, model, elapsedMs: Date.now() - waitStarted });
        }, WAIT_INTERVAL_MS);
        if (typeof waitTimer.unref === 'function') waitTimer.unref();
        // The pieces of the stream are the sign of life: they move the clock of the wait.
        const onStreamEvent = (event) => {
            lastActivity = Date.now();
            callEvent?.(event);
        };
        // The record of the call: the chain of hosts, the answers and the times.
        const record = {
            path,
            model: model ?? null,
            kind,
            stream: !!stream,
            request: redactBody(body),
            attempts: [],
        };
        let lastError = null;
        const requestedModel = textOf(model).trim() || (isRecord(body) ? textOf(body.model).trim() : '');
        try {
            for (const backend of chain) {
                // A host that ran out of money is not asked again: the next host takes the request.
                if (brokeHosts.has(backend.baseURL)) {
                    announce({ type: 'request.skip', backend: backend.baseURL, reason: 'no balance' });
                    record.attempts.push({ backend: backend.baseURL, skipped: true, reason: 'no balance' });
                    continue;
                }
                if (supports && backend.supports?.[supports] === false) {
                    announce({ type: 'request.skip', backend: backend.baseURL, reason: `no ${supports} route` });
                    record.attempts.push({ backend: backend.baseURL, skipped: true, reason: `no ${supports} route` });
                    continue;
                }
                // The names of the model a host may know it by: the prefixed id of the house,
                // or the bare name of a gateway like EpicAI. A refusal of the model on one
                // name is retried under the other before the host is left behind.
                const variants = modelNameVariants(requestedModel, config);
                const names = variants.length ? variants : [requestedModel];
                const styleKey = `${backend.baseURL}\n${requestedModel}`;
                const known = modelStyles.get(styleKey);
                if (known && names.includes(known)) {
                    names.splice(names.indexOf(known), 1);
                    names.unshift(known);
                }
                for (const variant of names) {
                    const backendBody = requestedModel && variant && variant !== requestedModel && isRecord(body)
                        && typeof body.model === 'string'
                        ? { ...body, model: variant }
                        : body;
                    const attemptStarted = Date.now();
                    try {
                        const answer = await callBackend(backend, path, {
                            method, body: backendBody, rawBody, contentType, signal: callSignal, stream,
                            onEvent: onStreamEvent, model: variant || model,
                            idleTimeoutMs, headers: extraHeaders,
                        });
                        if (requestedModel && variant) modelStyles.set(styleKey, variant);
                        record.attempts.push({
                            backend: backend.baseURL, model: variant || null, ok: true,
                            durationMs: Date.now() - attemptStarted,
                        });
                        record.response = redactBody(answer);
                        record.durationMs = Date.now() - waitStarted;
                        await writeRecord(record);
                        return answer;
                    } catch (error) {
                        lastError = error;
                        const status = error?.status;
                        announce({ type: 'request.error', backend: backend.baseURL, status: status ?? null, error: error.message });
                        record.attempts.push({
                            backend: backend.baseURL,
                            model: variant || null,
                            ok: false,
                            status: status ?? null,
                            error: error.message,
                            durationMs: Date.now() - attemptStarted,
                        });
                        if (error?.name === 'AbortError' || error?.code === 'ABORTED') throw error;
                        // A host without money is remembered: the next host takes the request.
                        if (outOfCredit(error)) {
                            brokeHosts.add(backend.baseURL);
                            announce({ type: 'host.broke', backend: backend.baseURL, error: error.message });
                        }
                        // Only a refusal of the model itself asks for another name on this
                        // host; any other refusal moves on to the next host.
                        if (!isModelRefusal(error)) break;
                    }
                }
            }
        } finally {
            clearInterval(waitTimer);
        }
        record.durationMs = Date.now() - waitStarted;
        record.error = lastError?.message ?? 'No backend answered the request.';
        await writeRecord(record);
        throw lastError ?? new ApiError('No backend answered the request.', { code: 'NO_BACKEND' });
    }

    /**
     * Write the record of a call to the log.
     *
     * The log is a witness, not a judge: a broken log must never break a request.
     * @param {object} record the record of the call
     * @returns {Promise<void>}
     * @ai.hint io
     */
    async function writeRecord(record) {
        if (!logger) return;
        try {
            await logger.write(record);
        } catch (error) {
            announce({ type: 'warning', message: `The log of the API was not written: ${error?.message ?? error}` });
        }
    }

    /**
     * The Responses API with a Chat Completions fallback for hosts without the route.
     * @param {object} params
     * @returns {Promise<object>} the answer in the Responses shape
     */
    async function responsesCreate({
        model = null, instructions = null, input = null, parts = null, tools = null,
        schema = null, schemaName = 'response', schemaChannel = null, outputFormat = null, strict = true,
        effort = null, summary = null,
        mode = null, maxOutputTokens = null, temperature = null, store = false, truncation = null,
        verbosity = null, stream = false, signal: callSignal = null, onEvent: callEvent = null,
        previousResponseId = null, sessionId = null, structuredOutputs = null, promptCacheKey = null,
        toolChoice = null, parallelToolCalls = null, idleTimeoutMs = null, includeReasoning = null,
    } = {}) {
        // The channel of the schema comes from the profile of the model: a model that is
        // pinned to a JSON answer never calls a tool, and the profile knows which models
        // need the pin and which ones have to stay free to call their tools.
        const wanted = resolveModelRef(model ?? config?.model ?? null, config);
        const profile = getModelProfile(wanted, config);
        // The profile names the channel in the words of the webdev: `format` means the
        // schema travels as a tool **and** the rule of the text is there too. The house
        // names that door `both`.
        const channel = schemaChannel ?? profile?.schemaChannel ?? 'auto';
        const houseChannel = channel === 'format' ? 'both' : channel;
        // The effort of the stage is pulled down to what the model really takes: a model
        // with a lower ceiling refuses the level above it.
        const level = snapEffort(effort, profile);
        const body = buildResponsesBody({
            model: wanted, instructions, input, parts, tools, schema, schemaName, schemaChannel: houseChannel, outputFormat, strict,
            effort: level, summary, mode,
            maxOutputTokens, temperature, store, truncation, verbosity, stream, previousResponseId,
            // **The session of the provider.** The caller names it, or the config does: the
            // requests of one run share the id, so the provider groups them.
            sessionId: sessionId ?? config?.sessionId ?? null,
            // **The switch of the strict schema** is the caller's, or the config's: it is not
            // a field of every host, so nobody turns it on by default.
            structuredOutputs: structuredOutputs ?? config?.structuredOutputs ?? null,
            // **The key of the cache of the prompt** is the caller's, or the config's: the
            // cache itself belongs to the host, and the key only steers it.
            promptCacheKey: promptCacheKey ?? config?.promptCacheKey ?? null,
            toolChoice: tools?.length ? (toolChoice ?? 'auto') : toolChoice,
            parallelToolCalls: tools?.length ? (parallelToolCalls ?? true) : null,
            includeReasoning: includeReasoning ?? config?.includeReasoning ?? true,
            structuredOutputs: structuredOutputs ?? config?.structuredOutputs ?? true,
        });
        const wantedModel = wanted;

        try {
            const answer = await call('responses', {
                method: 'POST', body, kind: 'text', model: wantedModel, signal: callSignal,
                stream: stream ? 'responses' : false, onEvent: callEvent, supports: 'responses',
                idleTimeoutMs,
            });
            return answer;
        } catch (error) {
            // A strict gateway may refuse one optional field of the request: the calls of the
            // tools in parallel are one of them, and the fields of a gateway — `session_id`
            // and `structured_outputs` — are the others. The field goes away and the call is
            // repeated once: the run loses the field, not the step.
            if (!responsesRouteUnsupported(error)) {
                const { body: stripped, removed } = stripRejectedResponsesFields(body, error, ['parallel_tool_calls']);
                if (removed.length) {
                    announce({ type: 'request.adjust', removed });
                    const answer = await call('responses', {
                        method: 'POST', body: stripped, kind: 'text', model: wantedModel, signal: callSignal,
                        stream: stream ? 'responses' : false, onEvent: callEvent, supports: 'responses',
                        idleTimeoutMs,
                        headers: sessionHeader(body, removed),
                    });
                    return answer;
                }
                throw error;
            }
            const gaps = chatGaps(body);
            if (gaps.length) {
                announce({ type: 'transport.fallback', reason: `the host has no Responses API; dropped: ${gaps.join(', ')}` });
            }
            const chatBody = toChatBody(body);
            try {
                const answer = await call(CHAT_PATH, {
                    method: 'POST', body: chatBody, kind: 'text', model: wantedModel, signal: callSignal,
                    stream: stream ? 'chat' : false, onEvent: callEvent, supports: 'chat',
                });
                return normalizeChatResult(answer, { model: wantedModel });
            } catch (chatError) {
                // A strict gateway may refuse one optional field: drop it and repeat once.
                const { body: stripped, removed } = stripRejectedFields(chatBody, chatError);
                if (!removed.length) throw chatError;
                announce({ type: 'request.adjust', removed });
                const answer = await call(CHAT_PATH, {
                    method: 'POST', body: stripped, kind: 'text', model: wantedModel, signal: callSignal,
                    stream: stream ? 'chat' : false, onEvent: callEvent, supports: 'chat',
                    headers: sessionHeader(chatBody, removed),
                });
                return normalizeChatResult(answer, { model: wantedModel });
            }
        }
    }

    return {
        /**
         * The Responses API.
         */
        responses: {
            create: responsesCreate,
        },

        /**
         * The Chat Completions API, for hosts that serve only that route.
         */
        chat: {
            /**
             * @param {{ model?: string|null, messages?: object[], stream?: boolean, signal?: AbortSignal|null, onEvent?: Function|null }} params
             * @returns {Promise<object>}
             */
            async create({ model = null, messages = [], stream = false, signal: callSignal = null, onEvent: callEvent = null } = {}) {
                const body = { model: resolveModelRef(model ?? config?.model ?? null, config), messages };
                const answer = await call(CHAT_PATH, {
                    method: 'POST', body, kind: 'text', model: body.model, signal: callSignal,
                    stream: stream ? 'chat' : false, onEvent: callEvent, supports: 'chat',
                });
                return normalizeChatResult(answer, { model: body.model });
            },
        },

        /**
         * The models route, for diagnostics.
         */
        models: {
            /**
             * @param {{ signal?: AbortSignal|null }} [params]
             * @returns {Promise<object>}
             */
            async list({ signal: callSignal = null } = {}) {
                return call('models', { method: 'GET', kind: 'text', signal: callSignal });
            },
        },

        /**
         * The backends of one route kind as sticky channels.
         *
         * A channel talks to one host and never rotates, which is what an asynchronous task
         * needs: the task id belongs to the host that created it, so the task is polled there.
         * @param {'text'} kind
         * @param {string|null} model the model the request names; a per-model list wins
         * @returns {Array<{ label: string, baseURL: string, call: Function }>}
         */
        channels(kind = 'text', model = null) {
            return resolveBackends(config, { kind, model, env })
                .filter((backend) => !brokeHosts.has(backend.baseURL))
                .map((backend) => ({
                    label: backend.baseURL,
                    baseURL: backend.baseURL,
                    call: (path, options = {}) => callBackend(backend, path, options),
                }));
        },

        /**
         * The backends in use, for diagnostics and dry runs.
         * @returns {Array<{ baseURL: string, apiKey: string|null, supports: object }>}
         */
        backends({ kind = 'text', model = null } = {}) {
            return resolveBackends(config, { kind, model, env });
        },

        /**
         * Close the transport.
         * @returns {void}
         * @ai.hint io
         */
        close() {
            transport.close();
        },
    };
}

export { ApiError };
