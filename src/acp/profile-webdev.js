/**
 * @file src/acp/profile-webdev.js
 * @module acp/profile-webdev
 * @purpose The profile of the webdev: the web agent of the house, speaking the Agent
 *          Client Protocol.
 *
 *   The webdev is the system of the house that makes websites: it has thirty tools of its
 *   own — the files, the markup, the styles, the pictures, the browser, the dev-server —
 *   and the stages of the pipeline that put them together.
 *
 *   So the profile of the webdev is the **whole** catalog of its tools and the executor
 *   of the webdev. An editor that speaks ACP and opens a webdev agent gets the web
 *   specialist of the house, not the general one.
 *
 *   The protocol of the house is the same file set as everywhere — the difference is this
 *   file, about a hundred and fifty lines.
 *
 * @depends agent/tool-specs, agent/tools, roles/index, acp/profile
 * @usedBy cli, acp/index
 * @exports createWebdevProfile, WEBDEV_MODES
 * @ai.tags acp, profile, webdev
 * @ai.hint io
 */

import { toolSpecs } from '../agent/tool-specs.js';
import { createProfile } from '@u2ai/shared/acp-profile';
import { acpInputParts } from '@u2ai/shared/acp-protocol';

/**
 * The modes of the webdev: the ways the agent may work.
 *
 * | Режим | Что делает |
 * |---|---|
 * | `ask` | читает проект и отвечает; ничего не меняет |
 * | `plan` | план работы публикуется как `plan` протокола |
 * | `code` | делает работу своими инструментами |
 * | `auto` | полный пайплайн: стадии идут одна за другой |
 *
 * @type {ReadonlyArray<Readonly<{ id: string, name: string, description: string }>>}
 * @exports
 */
export const WEBDEV_MODES = Object.freeze([
    Object.freeze({ id: 'ask', name: 'Ask', description: 'Read the project and answer. Nothing is changed.' }),
    Object.freeze({ id: 'plan', name: 'Plan', description: 'Plan the work and show the plan. Nothing is changed.' }),
    Object.freeze({ id: 'code', name: 'Code', description: 'Do the work with the tools of the webdev.' }),
    Object.freeze({ id: 'auto', name: 'Auto', description: 'Take the task through the whole pipeline of the stages.' }),
]);

/**
 * The role of the webdev behind each mode of the protocol.
 *
 * The mode says how the agent works; the role says **who** works. The roles of the webdev
 * are its own — `advisor`, `architect`, `coder`, `reviewer` — and the mode picks one of
 * them.
 *
 * The role of the mode `ask` is the **advisor**: it reads the project and answers. The
 * name `suggester` was left here from the first draft of the profile, and no such role
 * exists in the webdev — the mode `ask` fell with «Неизвестная роль: suggester».
 */
const ROLE_OF_MODE = Object.freeze({
    ask: 'advisor',
    plan: 'architect',
    code: 'coder',
    auto: 'architect',
});

/**
 * Create the profile of the webdev.
 *
 * @param {{ config?: object|null, root?: string, model?: string|null, client?: object|null,
 *           execute?: Function|null }} [options]
 *   `execute` — исполнитель инструмента: `async (name, args, options) => {}`. По умолчанию
 *   — `createToolset` пакета.
 * @returns {object} the profile
 * @exports
 * @ai.hint io
 */
export function createWebdevProfile({
    config = null,
    root = process.cwd(),
    model = null,
    client = null,
    execute = null,
} = {}) {
    /**
     * The catalogue of the tools: all of them, cut by the configuration.
     *
     * @returns {Promise<object[]>}
     * @ai.hint io
     */
    const tools = async () => {
        const list = toolSpecs(config?.tools ?? {});
        return list.map((tool) => ({
            name: tool.name,
            description: tool.description ?? '',
            parameters: tool.parameters ?? { type: 'object', properties: {} },
            // The tools of the webdev не знают своей категории: чтение и запись различает
            // сам исполнитель, а протоколу нужен `kind` — читает он или пишет.
            category: tool.category ?? null,
        }));
    };

    /**
     * Run a tool of the webdev.
     *
     * @param {{ name: string, arguments?: object }} call
     * @param {{ root?: string, signal?: AbortSignal|null }} [context]
     * @returns {Promise<{ ok: boolean, output: string, summary: string, changes: object[], error: string|null }>}
     * @ai.hint io
     */
    const call = async (call, context = {}) => {
        const name = String(call?.name ?? '');
        const args = call?.arguments && typeof call.arguments === 'object' ? call.arguments : {};
        const base = context.root ?? root;
        try {
            if (typeof execute === 'function') {
                const answer = await execute(name, args, { root: base, config, signal: context.signal ?? null });
                return {
                    ok: answer?.ok !== false,
                    output: typeof answer?.text === 'string' ? answer.text : '',
                    summary: typeof answer?.summary === 'string' ? answer.summary : '',
                    changes: Array.isArray(answer?.changes) ? answer.changes : [],
                    error: answer?.error ?? null,
                };
            }
            // По умолчанию — набор инструментов пакета: он знает свои правила записи.
            const { createToolset } = await import('../agent/tools.js');
            const toolset = createToolset({
                root: base,
                config: config ?? {},
                env: process.env,
                signal: context.signal ?? null,
            });
            const answer = await toolset.execute(name, args);
            const text = typeof answer === 'string' ? answer : JSON.stringify(answer ?? null);
            return {
                ok: true,
                output: text,
                summary: text.slice(0, 120),
                changes: [],
                error: null,
            };
        } catch (error) {
            // Ошибка инструмента — это результат, а не падение: модель читает его и решает.
            return {
                ok: false,
                output: '',
                summary: '',
                changes: [],
                error: error?.message ?? String(error),
            };
        }
    };

    /**
     * The turn: the roles of the webdev answer.
     *
     * @param {{ prompt: string, parts?: object[], session?: object, signal?: AbortSignal|null,
     *           tools?: object[], onEvent?: Function|null }} request
     * @returns {Promise<{ text: string, stopReason?: string }>}
     * @ai.hint io
     */
    const ask = async ({ prompt, parts = [], session = null, signal = null, onEvent = null }) => {
        const { runRole } = await import('../roles/index.js');
        const api = client ?? await createApi(config, model);
        const mode = String(session?.mode ?? 'ask');
        const role = ROLE_OF_MODE[mode] ?? 'suggester';
        const answer = await runRole({
            client: api,
            config: config ?? {},
            role,
            input: String(prompt ?? ''),
            // The части промпта — в форме модели. The мост живёт в протоколе:
            // `acpInputParts` превращает блок редактора в `input_image` или
            // `input_text`, и роль видит картинку как картинку.
            parts: acpInputParts(parts),
            root: session?.cwd ?? root,
            env: process.env,
            toolset: null,
            signal,
            notify: (event) => onEvent?.(event),
        });
        const text = answerOf(answer);
        return { text, stopReason: answer?.limitReached ? 'max_turn_requests' : 'end_turn' };
    };

    return createProfile({
        name: 'ai-webdev',
        title: 'Universal-AI webdev',
        version: '0.3.0',
        tools,
        call,
        ask,
        modes: async () => WEBDEV_MODES.map((mode) => ({ ...mode })),
    });
}

/**
 * The text of the answer of a role.
 *
 * The roles of the webdev отвечают по-разному: у одного есть `answer`, у другого —
 * `summary` или `report`. Текст берётся из первого, что есть.
 *
 * A role that answers with an **object** — the adviser with its `advice`, the planner
 * with its plan — has no text at all: the answer is in `data`. Без этого редактор
 * получил бы пустоту: роль отработала, а сказать нечего.
 *
 * @param {unknown} answer
 * @returns {string}
 * @ai.hint pure
 */
function answerOf(answer) {
    if (!answer || typeof answer !== 'object') return '';
    for (const field of ['answer', 'summary', 'report', 'text', 'note']) {
        const value = answer[field];
        if (typeof value === 'string' && value.trim()) return value;
    }
    // The ответ объектом: он и есть ответ. The читатель видит его как текст.
    if (answer.data && typeof answer.data === 'object') {
        try {
            return JSON.stringify(answer.data, null, 2);
        } catch {
            return '';
        }
    }
    return '';
}

/**
 * The API client of the house.
 *
 * @param {object|null} config
 * @param {string|null} model
 * @returns {Promise<object>}
 * @ai.hint io
 */
async function createApi(config, model) {
    const { createClient } = await import('../openai/client.js');
    return await createClient({ config: config ?? {}, env: process.env, model: model ?? null });
}
