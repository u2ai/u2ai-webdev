/**
 * @file src/agent/senior.js
 * @module agent/senior
 * @purpose Разговор младшей роли со старшей: вопрос в ход, ответ в следующий.
 *
 *   Советник приходит **до** шага и уходит: он сказал, как шаг лучше сделать, и роль
 *   пошла делать. Это хорошо для начала работы и плохо для середины: там, где роль
 *   застряла, старшей уже не с кем поговорить — некому спросить «а как ты бы сделал
 *   вот это», и младшая модель кружит вокруг своей идеи.
 *
 *   Инструмент `ask_senior` — это и есть диалог. Роль задаёт вопрос, и ответ приходит
 *   **в том же ходе**: отдельный запрос к старшей модели, чей ответ ложится в
 *   разговор как ответ инструмента.
 *
 *   Старшая модель — та же, что и у роли `advisor`: она сильнее и видит проект таким,
 *   какой он сейчас. Разница в одном: советник смотрит на проект **до** работы, а
 *   старшая из `ask_senior` смотрит на него **в середине** работы, когда роль уже
 *   написала половину и знает, что именно не получается.
 *
 * @depends openai/responses, model/profiles
 * @usedBy agent/tools, roles/index
 * @exports askSenior, seniorInstructions, SENIOR_TOOL_NAME
 * @ai.tags house, advisor, senior, dialogue
 * @ai.hint io
 * @changed 2026-11-30 Разговор со старшей: роль, что застряла, спрашивает её сама.
 */

import { parseResponse, textPart } from '@u2ai/shared/openai-responses';
import { getModelProfile, maxOutputFor, snapEffort } from '@u2ai/shared/model';

/** The name of the tool of the dialogue with the senior. */
export const SENIOR_TOOL_NAME = 'ask_senior';

/**
 * The instructions of the narrow request to the senior.
 *
 * The request is narrow: the question of the role, the context she cannot see, and
 * nothing else. The history of the role does not travel with it — the answer comes back
 * to the role, and the role's own context stays where it is.
 *
 * @param {{ question?: string, context?: string, step?: object|null }} request
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function seniorInstructions({ question = '', context = '', step = null } = {}) {
    const lines = [
        'You are the senior of the house. A junior model is working on a step of a web project',
        'and it has asked you a question. Answer it.',
        '',
        '- Answer **that** question, and nothing else. The junior knows what it is doing; it',
        '  asked because it could not decide alone.',
        '- Be concrete: name the files, the selectors, the properties, the order of the work.',
        '  A general reminder would be true of any project and would be worth nothing.',
        '- Say what you would do, and why that is better here. If the junior is on the right',
        '  track, say so plainly and add the one thing it is missing.',
        '- If the question rests on a wrong premise, say what the truth is instead of answering',
        '  the question as it was asked.',
        '- Do not write the files and do not run anything: you advise, the junior works.',
        '',
        '## The question of the junior',
        question,
    ];
    if (context) lines.push('', '## What the junior cannot show you', context);
    if (step) {
        lines.push(
            '',
            '## The step it is working on',
            `- title: ${step.title ?? ''}`,
            step.files?.length ? `- files: ${step.files.join(', ')}` : '- files: not named',
            step.criteria?.length ? `- criteria: ${step.criteria.join('; ')}` : '- criteria: not named',
        );
    }
    return lines.join('\n');
}

/**
 * Ask the senior a question, and answer with what it says.
 *
 * The request is a narrow one: the question, the context, and the step. The answer comes
 * back as the answer of the tool — it lands in the conversation of the role, and the
 * role decides what to take from it.
 *
 * @param {{ client: object, model?: string|null, effort?: string|null, question?: string,
 *   context?: string, step?: object|null, budget?: number|null, signal?: AbortSignal|null,
 *   notify?: Function|null, turnTimeoutMs?: number|null }} request
 * @returns {Promise<{ ok: boolean, text: string, error: string|null }>}
 * @exports
 * @ai.hint io
 */
export async function askSenior({
    client = null,
    model = null,
    effort = null,
    question = '',
    context = '',
    step = null,
    budget = null,
    signal = null,
    notify = null,
    turnTimeoutMs = null,
} = {}) {
    const ask = String(question ?? '').trim();
    if (!ask) {
        return { ok: false, text: '', error: 'The question is empty: ask the senior something.' };
    }
    if (!client?.responses?.create) {
        return { ok: false, text: '', error: 'This run has no client for the model.' };
    }
    const wanted = model ?? null;
    const profile = getModelProfile(wanted);
    const level = snapEffort(effort, profile) ?? effort ?? null;
    let raw;
    try {
        raw = await client.responses.create({
            model: wanted,
            instructions: seniorInstructions({ question: ask, context, step }),
            input: [{ role: 'user', content: [textPart(ask)] }],
            // Узкий запрос: ни инструментов, ни схемы — старшей нужен её ответ.
            tools: null,
            schema: null,
            effort: level,
            summary: null,
            maxOutputTokens: Number.isSafeInteger(budget) && budget > 0
                ? budget
                : maxOutputFor(wanted, null, null, { readOnly: true }),
            verbosity: null,
            stream: false,
            signal,
            // **Тот же лимит хода, что и у роли.** Без него разговор со старшей мог
            // молчать дольше, чем ход, в котором он идёт, и ход не обрывался.
            ...(Number.isSafeInteger(turnTimeoutMs) && turnTimeoutMs > 0
                ? { idleTimeoutMs: turnTimeoutMs }
                : {}),
            onEvent: notify ?? null,
        });
    } catch (error) {
        const message = String(error?.message ?? error ?? 'The host did not answer.');
        return { ok: false, text: '', error: message };
    }
    const parsed = parseResponse(raw);
    const text = String(parsed.text ?? '').trim();
    if (!text) {
        return {
            ok: false,
            text: '',
            error: parsed.refusal
                ? `The senior refused: ${parsed.refusal}`
                : 'The senior answered with nothing.',
        };
    }
    return { ok: true, text, error: null };
}
