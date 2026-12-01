/**
 * @file src/stages/markup-names.js
 * @module stages/markup-names
 * @purpose Имена разметки проекта: контракт между разметкой и стилями, который роль
 *          получает в запросе.
 *
 *   Разметка и стили говорят на одном языке — на языке имён. Класс `.hero__title` в
 *   разметке и правило `.hero__title` в таблице стилей — это одно и то же слово. Если
 *   стороны называют элемент по-разному, страница остаётся без оформления, и никто не
 *   говорит об этом: сборка проходит, а смотреть на результат некому.
 *
 *   Раньше роль, писавшая стили, должна была сама догадаться о именах: прочитать
 *   `index.html` и запомнить классы. Это ненадёжно по трём причинам:
 *
 *   - **роль читает, сколько успела.** В прогоне `P6RE` роль открыла `index.html` с
 *     строки 134 — там был один `<script>`, и ни одного класса;
 *   - **файл обрезается.** Блок файлов в запросе режется по 6000 символов, и файл в
 *     6033 символа обрывался ровно на `</script>` — то есть на последнем классе;
 *   - **роль не обязана читать.** Правило «прочитай `index.html`» было в промпте роли
 *     `styler`, а стадия письма вызывает роль `builder` — и правило осталось мёртвым.
 *
 *   Поэтому имена даются готовым списком: разметка называет свои части, и стили
 *   отвечают на эти имена. Список не обрезается и не зависит от того, что роль прочитала.
 *
 * @depends none
 * @usedBy stages/step, stages/write, stages/sight
 * @exports markupNamesBlock, namesBlockText, orphanNamesBlock
 * @ai.tags stages, styles, markup, contract
 * @ai.hint pure
 * @changed 2026-12-01 Имена разметки стали контрактом: роль получает список, а не
 *                       надежду на то, что она прочитает файл целиком.
 * @changed 2026-12-01 Расхождение имён едет в запрос до записи, а не в отчёт после.
 */

/**
 * Текст контракта имён: список классов и ID разметки.
 *
 * Пустой список — это пустой контракт: блока нет, и роль не знает, что разметка уже
 * есть. Тогда она пишет по архитектуре, как и прежде.
 * @param {{ classes?: string[], ids?: string[] }} names
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function namesBlockText({ classes = [], ids = [] } = {}) {
    const list = Array.isArray(classes) ? classes.filter(Boolean) : [];
    const anchors = Array.isArray(ids) ? ids.filter(Boolean) : [];
    if (!list.length && !anchors.length) return '';
    const lines = [
        '## The names of the markup',
        'The markup of the project names its parts. These names are the contract: the styles',
        'answer to them, and a class that has no rule stays without a shape.',
    ];
    if (list.length) {
        lines.push('', 'The classes of the markup — every one of them needs a rule:', ...list.map((name) => `- \`.${name}\``));
    }
    if (anchors.length) {
        lines.push(
            '',
            'The IDs of the markup — a rule for an ID is written as `#name`:',
            ...anchors.map((name) => `- \`#${name}\``),
        );
    }
    lines.push(
        '',
        'Use these names exactly as they are given. Do not rename a class and do not invent a',
        'second naming for the same part: a name that changes under the written markup breaks',
        'the page, and the styles and the markup are written by different steps.',
    );
    return lines.join('\n');
}

/**
 * Блок контракта имён для запроса роли.
 * @param {{ classes?: string[], ids?: string[] }} names
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function markupNamesBlock(names = {}) {
    return namesBlockText(names);
}

/**
 * Блок расхождения: имена разметки, для которых нет ни одного правила.
 *
 * Класс, который разметка несёт, а правило не описывает, — это элемент без формы. Он
 * виден на странице, и он не в том виде, в каком задуман. Раньше об этом узнавали
 * **после** работы: стадия письма писала предупреждение в отчёт, и до него доходил
 * тот, кто читал отчёт. Теперь расхождение едет в запрос роли — до того, как она
 * пишет, — и роль может ответить на него своими же именами.
 * @param {{ orphans?: string[], unused?: string[] }} gap
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function orphanNamesBlock({ orphans = [], unused = [], idOrphans = [] } = {}) {
    const lost = Array.isArray(orphans) ? orphans.filter(Boolean) : [];
    const extra = Array.isArray(unused) ? unused.filter(Boolean) : [];
    const ids = Array.isArray(idOrphans) ? idOrphans.filter(Boolean) : [];
    if (!lost.length && !extra.length && !ids.length) return '';
    const lines = [
        '## The gap between the markup and the styles',
    ];
    if (lost.length) {
        lines.push(
            'These classes of the markup have **no rule** in the stylesheets, so the elements',
            'that carry them stay without a shape. Give every one of them a rule:',
            ...lost.map((name) => `- \`.${name}\``),
            'Do not rename them and do not drop them: the markup is written, and the styles',
            'answer to the names the markup uses.',
        );
    }
    if (ids.length) {
        lines.push(
            '',
            'These IDs of the markup have **no rule** either, and they are not anchors of a',
            'link — so the elements they carry stay without a shape:',
            ...ids.map((name) => `- \`#${name}\``),
        );
    }
    if (extra.length) {
        lines.push(
            '',
            'These classes are described by the stylesheets, but the markup does not carry',
            'them — the rules reach nobody. Either the markup should carry them, or the',
            'rules should not exist:',
            ...extra.map((name) => `- \`.${name}\``),
        );
    }
    return lines.join('\n');
}
