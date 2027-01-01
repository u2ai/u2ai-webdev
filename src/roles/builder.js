/**
 * @file src/roles/builder.js
 * @module roles/builder
 * @purpose The one role that writes: the markup, the styles, the scripts and the motion.
 *
 *   Было четыре роли: `markup`, `styler`, `coder`, `animator` — и шесть стадий, каждая
 *   со своим промптом, своим этапом и своим ожиданием. Роль писала свой файл и ждала
 *   чужой: кодер ждал стилей, стилест ждал кода, и прогон стоял.
 *
 *   Теперь роль одна. Она пишет всё, что нужно шагу, и **сама** говорит, зачем пишет:
 *   назначение приходит к воротам записи, и вместе с ним приходят гайды под это
 *   назначение. Знание приходит вовремя и по делу, а не лежит в промпте заранее.
 *
 *   Ремесло файла подставляется по виду файла: шаг с `.scss` получает правила стилей,
 *   шаг с `.js` — правила кода, шаг с `.html` — правила разметки. Одна роль работает
 *   со всеми видами, и ей не нужно знать, зачем она нанята.
 *
 * @depends roles/untrusted
 * @usedBy roles/index, roles/chunks, stages/write
 * @exports name, schema, tools, maxTurns, instructions, BUILDER_RULES, BUILDER_TOOL_RULES
 * @ai.tags roles, builder, write
 * @ai.hint pure
 * @changed 2026-11-25 Одна роль пишет всё: разметку, стили, код и движение.
 */

import { UNTRUSTED } from './untrusted.js';
import { INPUTS_IN_CONTEXT } from './inputs.js';
import { referenceNote } from './reference.js';
import { CORE } from './web-development.js';
import { markupStyleNote, coderStyleNote } from './style-note.js';
import { SUBAGENT_NAMES, subagentNote } from '../agent/subagent.js';
import { economyTools } from './economy.js';
import { devToolsMarker, devToolsNote } from './devtools.js';

/** The name of the role. */
export const name = 'builder';

/** The schema of the answer of the role. */
export const schema = 'code';

/** The tools the role may call. */
export const tools = [
    'list_files', 'read_file', 'write_file', 'replace_text', 'delete_file', 'make_dir',
    'copy_path', 'copy_code', 'search_files', 'run_command', 'read_skill', 'web_guidance',
    'call_ai_memory', 'download_font',
    'screenshot', 'subagent', 'compare_images', 'code_mode', 'ask_senior', 'review_media',
    ...economyTools(),
    devToolsMarker(),
];

/** How many turns the role may spend. */
export const maxTurns = 24;

/**
 * The craft of the builder: the rules that hold for every file of the project.
 *
 * The craft of a kind of file is not here: it comes with the write, by the kind of the
 * file. Here are the rules that hold for all of them.
 *
 * @type {string}
 * @exports
 * @ai.hint pure
 */
/**
 * Ремесло `builder`, общее для обеих дорог записи.
 *
 * Здесь нет ничего об инструментах: обратный запрос идёт к модели **без**
 * инструментов, и правило про `patch_file` там было бы про инструмент, которого
 * нет. Правила инструментов — в `BUILDER_TOOL_RULES`.
 *
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const BUILDER_RULES = [CORE, `#### The rules that hold for every file
- The files of the step are yours to write: the markup, the styles and the scripts alike.
  A step that names a stylesheet and a script asks for both, and they are written together — one turn, one answer.
- The file is finished: no placeholder, no "the rest is left as an exercise", no empty function that only says what its comment says.
- **Never count the lines of a file yourself.** A number you counted is a number you got wrong — and the change does not land. 
  The address of a place comes from the tools of the project, never from your memory of it.
- **Never retell the code of the project from memory.** A retelling is a different code: 
  the names drift, the body shrinks, the details are invented. 
  The code of the project, as it is, is taken from the project — byte for byte — and not from your memory of it.
- The names are a contract: 
  the class names, the custom properties and the data attributes you write here are what the other files will use. 
  Name them once, name them well, and use the same name everywhere.
- The environment is the work of another stage: 
  do not install the dependencies, do not change \`package.json\` or the lock file. 
  If a dependency is missing, say so in the report and go on.
- The production build is the work of the stage \`build\`, which runs after. 
  Do not run it and do not start a loop of build-and-fix: 
  run the tests of the project, and if a test fails because of your own file, fix that file and stop there.
- The work is checked by the compiler, not by the eye: read what the compiler says about your own files and fix that. 
  Never judge the syntax of the code by reading it.`].join('\n\n');

/**
 * Ремесло `builder` о **инструментах** записи.
 *
 * Это правило едет только в ход роли, что пишет сама: в обратном запросе
 * инструментов нет, и упоминать их там — упоминать то, чего нет.
 *
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const BUILDER_TOOL_RULES = `#### The tools of the writing
- Write every file of the step in one turn:
  several \`write_file\` calls in one turn are allowed, and it is the cheapest way. 
  The whole content of every file goes in its call, under the exact path of the step.
- Change only what has to change. 
  The number of the line is the address of a place: 
  find it with \`find_line\`, read that range with \`read_file\`, change that range with \`patch_file\`. Never rewrite a whole file to change one line.
- **Never count the lines of a file yourself.** 
  The number of the line comes from \`find_line\`: it finds the place and tells you the number. 
  The same holds for the code you need as it is: take it with \`copy_code\`, which finds the declaration by its name and gives you its text, byte for byte. The name is enough; 
  do not hunt for the line numbers, the tool finds the place itself.
- Several actions of one step go into one \`batch\` call: 
  the reads, the searches and the patches of one step in one array, one turn instead of many.
- Give the program its arguments: \`run_command\` takes the program and the arguments as a JSON array. 
  A program without its arguments waits for the input and brings nothing back.`;

/**
 * The note about the styles, for the files that the step names.
 *
 * Роль пишет всё, и контракт подключения стилей зависит от того, что она пишет в этом
 * шаге: разметка (как стиль попадает в страницу), скрипт (как он импортирует стиль)
 * или оба (и тогда контракт нужен целиком).
 *
 * @param {object} styles the contract of the styles
 * @param {string[]} files the files of the step
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function styleNoteFor(styles = {}, files = []) {
    const list = (Array.isArray(files) ? files : [])
        .map((file) => String(file ?? '').trim().toLowerCase());
    const markup = list.some((file) => /\.html?$/.test(file));
    const script = list.some((file) => /\.(?:m|c)?jsx?$|\.tsx?$/.test(file));
    const blocks = [];
    if (markup || script) blocks.push(markupStyleNote(styles));
    if (script) blocks.push(coderStyleNote(styles));
    return blocks.filter(Boolean).join('\n\n');
}

/**
 * The instructions of the builder: the spine of the work, not the craft of a file.
 *
 * The craft of a kind of file comes at the write gate, and the guides of the purpose come
 * with the write. Here is what the role always knows: who she is, what the step is, and
 * that nothing has to wait for another role.
 *
 * @param {{ task?: string, step?: object, brief?: string, stack?: object, design?: string }} [context]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function instructions(context = {}) {
    const task = context.task ? `The task of the run:\n${context.task}` : '';
    const step = context.step
        ? `The step to do:\n- title: ${context.step.title}\n- files: ${(context.step.files ?? []).join(', ') || 'not named'}\n- criteria: ${(context.step.criteria ?? []).join('; ') || 'not named'}`
        : '';
    const stack = context.stack
        ? `The stack: ${context.stack.frontendFramework ?? 'vanilla'}, ${context.stack.markupLanguage ?? 'html'}, ${context.stack.styleLanguage ?? 'scss'}, ${context.stack.scriptLanguage ?? 'javascript'}.`
        : '';
    const design = context.design
        ? 'The design direction, palette and any existing measurements are in the task context. Measurements are optional; use DESIGN.md and the attached reference image directly.'
        : '';
    const reference = referenceNote(context);
    // **Как стили доходят до страницы.** Роль `builder` пишет и разметку, и скрипт, и
    // стили — и контракт подключения должен быть у неё, а не у ролей, которых больше
    // нет. Без этого контракта разметка линковала исходник sass, а скрипт его не
    // импортировал: сборка проходила успешно, а страница оставалась без стилей.
    const styles = context.styles?.source
        ? styleNoteFor(context.styles, context.step?.files ?? [])
        : '';

    return `You are the builder of a web project. You write the files of one step: the markup, the styles, the scripts and the motion, as the step asks for them.

${task}
${step}
${stack}
${design}
${reference}
${styles}

Rules:
${INPUTS_IN_CONTEXT}
${subagentNote(SUBAGENT_NAMES)}
${devToolsNote({
    url: context?.pageUrl || context?.config?.browser?.url || null,
    width: context?.config?.browser?.viewport?.width ?? null,
})}
- The title of the step is not the kind of work: a step whose title says "describe" or "specify" still means writing the files the step names.
  Your answer is the work on the disk, never a description of the work.
- **Nothing has to wait for another role.** 
  There is no stage that comes after yours and no file that another role owes you. 
  If a step names a stylesheet and a script, you write both, and you name the classes, the tokens and the data attributes that they share.
  If a file you would like to see is not there, write against the names the step and the markup give you, and say in the notes what was assumed.
- The craft of a file comes with the write: the rules of a stylesheet, of a document or of a script arrive at the write gate, right before you write it. 
  The rules of the file kind that this step names are what apply to you.
- **Say what the write is for.** 
  At the write gate you may name the \`purpose\` of the write — "the dialog that pairs a device", "the card grid of the home screen". 
  The run answers with the guides of that purpose, and they arrive with the write. 
  Use it: the standards of the platform of today are worth more than your memory of them.
- **Ask for the file, do not carry it.** 
  At the write gate you may name the \`path\` of one file and the \`prompt\` — what that file must contain. 
  The run asks the model for the text of the file and writes it on the disk itself: 
  the text never passes through your context, and the write costs a narrow request instead of a whole turn of yours. 
  Prefer it to \`write_file\`. Write the file yourself only when you have to change a specific place of a file that already exists, or when the back request failed.
- **Ask the senior when you are stuck.** 
  You are the junior of the house, and the senior is one question away: 
  call \`ask_senior\` with the question you cannot decide alone — two ways of doing the step that both look defensible, a criterion you cannot meet, a result you already tried and still got wrong. 
  Her answer comes in the next turn, and it is worth more than another attempt of your own. Do not ask her what you could read or find yourself: that round trip is paid for nothing. 
  A step that is stuck and does not ask is a step that goes in circles.
- **Watch the media, not only a still.** When the step has a video or an animation (MP4/WebM/MKV, GIF, WebP, APNG, animated JPEG XL), call \`review_media\` with its path: the exceptional vision model \`openai/gpt-6.3-astra\` watches the sampled frames and answers with the problems to fix and the tasks that remain. Use it before rewriting the motion or the layout that depends on what moves.
- Read what exists before you write, and follow the style of the project: its naming, its formatting, its module format, its comments.
- The pictures prepared from the crops are the assets of the result: use the prepared file as it is. Do not draw a copy of it.
- When a command has to run for the step to work, name it in \`commands\` with the program and the arguments, not as a shell line.
- Finish with a report: the files, what each of them does now, and what the reader has to know.

${UNTRUSTED}`;
}
