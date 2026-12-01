/**
 * @file src/stages/names-rule.js
 * @module stages/names-rule
 * @purpose Правило имён: запрет переименовать то, что уже названо.
 *
 *   Список имён разметки едет в запрос **серединой**: в прогоне `P8RE` он стоял на
 *   16 360-м символе из 36 503 — после пятнадцати тысяч символов файлов и гайдов. К
 *   моменту записи модель читала хвост запроса, а не начало, и правило «не
 *   переименовывай» осталось в хвосте.
 *
 *   А роль переименовала: разметка говорила `hero__board`, `hero__title`,
 *   `services__icons`, а стили получили `hero-board`, `hero-title`, `services-icons`.
 *   Списка имён она не выдумывала — она **улучшала** его: два подчёркивания ей
 *   непривычны, а дефис привычен. Имя меняется, правило для одного элемента не
 *   находится, и страница остаётся без формы.
 *
 *   Поэтому здесь правило короткое и оно идёт **первым**: до шага, до файлов, до
 *   гайдов. В начале запроса оно читается всегда, в середине — никогда.
 *
 * @depends none
 * @usedBy stages/step, stages/sight
 * @exports namesRule
 * @ai.tags stages, styles, markup, contract
 * @ai.hint pure
 * @changed 2026-12-01 Правило имён переехало в начало запроса: в середине оно не читается.
 */

const NAMES_RULE = `## The names are not yours to change
- The names of the parts of the page are **already decided**: the markup carries them, and the
  styles answer to them. Use them **exactly as they are given**, character for character.
- **Do not rename a class, and do not give it a second naming.** A name that changes under the
  written markup leaves the element without a shape, and nothing says so afterwards.
- **Two underscores are not a hyphen.** \`hero__board\` and \`hero-board\` are two different
  names. If the markup says \`hero__board\`, then \`hero__board\` — not \`hero-board\`, not
  \`heroBoard\`, not \`board\`. The same for \`--\`: \`service-tag--branding\` is written with
  two hyphens, and \`service-tag-branding\` is a different class.
- The classes of the markup need **a rule each**, and they need it under **their own name**.
  A rule for \`hero__board\` styles \`.hero__board\`; a rule for \`hero-board\` styles nothing
  that the page carries.
- **The list of the names is given to you.** You do not need to open the markup to learn the
  names — they are in this request, and they are the whole truth about them. If you do open
  it, read it **from the first line**: a file read from the middle is a file whose beginning
  you have never seen.
- If you think a name is wrong, say so in the report and write the rule under the name as it
  is. Do not "fix" it on your own.`;

/**
 * Правило имён: короткий текст, который идёт первым в запросе роли.
 *
 * Пустой текст, когда правило не нужно: роль, что не пишет по именам чужой работы,
 * не читает его вовсе.
 * @param {{ names?: boolean }} [options]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function namesRule(options = {}) {
    return options?.names === false ? '' : NAMES_RULE;
}
