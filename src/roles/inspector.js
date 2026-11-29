/**
 * @file src/roles/inspector.js
 * @module roles/inspector
 * @purpose The look of a step: what is already there, and what the step has to make.
 *
 *   Роль, которая смотрит и отвечает, ничего не пишет. Она нужна там, где работа
 *   зависит от того, что уже лежит на диске, и где старшая модель не должна платить за
 *   осмотр.
 *
 *   Графика — пример: ассет, который уже нарисован, рисовать не надо; ассет, вырезанный
 *   из референса, и есть ассет; и только то, чего нет, стоит старшей модели.
 *
 *   Роль отвечает на **один** вопрос и не имеет инструментов записи: она смотрит,
 *   говорит и уходит. Решение принимает тот, кто будет работать.
 *
 * @depends roles/untrusted
 * @usedBy roles/index, stages/assets-inspect
 * @exports name, schema, tools, maxTurns, instructions
 * @ai.tags roles, inspector, assets
 * @ai.hint pure
 * @changed 2026-11-29 Роль осмотра: младшая модель смотрит, старшая рисует.
 */

import { UNTRUSTED } from './untrusted.js';

/** The name of the role. */
export const name = 'inspector';

/** The schema of the answer of the role. */
export const schema = 'inspection';

/**
 * The tools the role may call.
 *
 * Только чтение: осмотр ничего не меняет.
 */
export const tools = [
    'list_files', 'read_file', 'search_files', 'image_size',
];

/** How many turns the role may spend. */
export const maxTurns = 3;

/**
 * The instructions of the role.
 * @param {{ task?: string, step?: object, candidates?: object[], pictures?: object[] }} [context]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function instructions(context = {}) {
    const task = context.task ? `The task of the run:\n${context.task}` : '';
    const step = context.step
        ? `The step to look at:\n- title: ${context.step.title}\n- files: ${(context.step.files ?? []).join(', ') || 'not named'}`
        : '';
    const list = Array.isArray(context.candidates) ? context.candidates : [];
    const candidates = list.length
        ? list.map((item) => `- ${item}`).join('\n')
        : '- nothing to look at';

    return `You are the inspector of a web project. You look at what the project already has,
and you say what is there and what is not.

${task}
${step}

## The graphics to look at:

${candidates}

Rules:
- Look at the disk before you answer: the files that are there are the truth, and a file
  that is not there is not there.
- Answer for every graphic that is named: is it on the disk already, or is it missing?
- A graphic that is cut out of the reference and lies in the imports is the asset itself: say
  so, and do not call it missing.
- Do not draw, do not write, do not run a command. You look and you answer; the work is done
  by the role of the step.
- Be brief: a list of the graphics and the state of each.

${UNTRUSTED}`;
}
