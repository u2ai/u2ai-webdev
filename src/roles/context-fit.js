/**
 * @file src/roles/context-fit.js
 * @module roles/context-fit
 * @purpose The context of a role, fitted to the work it is about to do.
 *
 *   Роль, которая пишет **таблицу стилей**, не должна получать стандарты про разметку и
 *   доступность, каталог из двадцати четырёх скиллов и двадцать три инструмента, из
 *   которых ей нужны семь.
 *
 *   Это не теория: измерено на реальном шаге — 77 438 символов на первом ход, до
 *   единого ответа модели. Из них:
 *
 *   - **9 303** — стандарты роли, и для шага стилей две трети из них про разметку;
 *   - **10 031** — каталог всех установленных скиллов, и он **в конце** контекста,
 *     прямо перед работой;
 *   - **22 855** — схема инструментов, и она на каждом ходу.
 *
 *   Дом уже умеет приносить правила **по виду файла** (`roles/chunks.js`) — то есть
 *   половина этого решения уже есть. Не хватает двух вещей:
 *
 *   1. **стандартов по виду работы** — стили получают `css*`, разметка — `htmlSemantics`;
 *   2. **порядка** — нужное в начале, лишнее в конце. Модель читает контекст слева направо,
 *      и то, что стоит в начале, она видит первой.
 *
 *   Инструменты здесь **не трогаются**: срезать их — значит сломать роль, которая
 *   неожиданно позовёт `subagent` или `code_mode`. Это решение отдельное и рискованное.
 *
 * @depends none
 * @usedBy roles/index, agent/docs
 * @exports standardsForKind, skillsForRole, contextBlocks
 * @ai.tags roles, context, budget
 * @ai.hint pure
 * @changed 2026-11-29 Контекст роли сжимается под вид её работы: стандарты по виду,
 *                       скиллы по роли, нужное — в начало.
 */

/**
 * The standards of each kind of work.
 *
 * Ключ — вид работы, значение — источники документации, которые к нему относятся.
 * Источник, который не назван ни в одном виде, не достаётся никому.
 *
 * @type {Readonly<Record<string, string[]>>}
 * @exports
 * @ai.hint pure
 */
export const STANDARDS_BY_KIND = Object.freeze({
    style: Object.freeze([
        'cssNesting', 'cssSelectors', 'cssUI', 'cssScrollSnap', 'cssScrollbars', 'cssUnits',
        'cssShapes', 'cssGrid', 'cssFlex', 'cssFonts', 'cssColors', 'wcagColors', 'mdnCss',
        'sass', 'canIUse', 'cssLogical', 'cssProperty', 'cssLayer', 'cssConditional',
        'cssAnchor', 'cssAnimation', 'cssMotion', 'cssTransform', 'cssCascade', 'cssContain',
        'cssImages', 'cssMasking', 'stylelint', 'prettier', 'googleFonts', 'cssText',
    ]),
    markup: Object.freeze([
        'htmlSemantics', 'a11y', 'svg', 'mdnCss', 'phosphorIcons', 'lucideIcons',
    ]),
    code: Object.freeze([
        'mdnJavaScript', 'ecma262', 'typescript', 'eslint', 'prettier', 'canIUse',
    ]),
    svg: Object.freeze(['svg', 'mdnCss', 'cssShapes']),
    image: Object.freeze(['cssImages', 'mdnCss', 'phosphorIcons', 'lucideIcons']),
});

/**
 * The standards of a kind of work.
 *
 * @param {string|null} kind the kind of the work
 * @returns {string[]|null} the names of the sources, or null when the kind is not known
 * @exports
 * @ai.hint pure
 */
export function standardsForKind(kind) {
    const name = String(kind ?? '').trim().toLowerCase();
    if (!name) return null;
    const list = STANDARDS_BY_KIND[name];
    return Array.isArray(list) ? [...list] : null;
}

/**
 * The packs of skills that a role may need.
 *
 * Пак — это не то, что роль прочитает: пак читают **по надобности**, инструментом
 * `read_skill`. В контексте нужен **список**, и он нужен коротким: двадцать четыре пака
 * с описаниями — это десять тысяч символов, которые модель читает последними.
 *
 * Список собирается по **словам работы**: пак годится, если в его названии или в его
 * описании есть слово о том, чем занята роль. Для шага стилей это `css`, `style`,
 * `design`, `a11y`; для разметки — `html`, `semantic`, `icon`; для кода — `javascript`,
 * `lint`, `debug`.
 *
 * Пак, который не попал в список, роль найдёт сама, когда он понадобится: список —
 * это наводка, а не запрет.
 *
 * @param {object[]} skills the packs of the project
 * @param {string} role the name of the role
 * @param {string|null} kind the kind of the work
 * @returns {object[]} the packs the role may need
 * @exports
 * @ai.hint pure
 */
export function skillsForRole(skills = [], role = '', kind = null) {
    const list = Array.isArray(skills) ? skills : [];
    if (list.length <= 6) return [...list];
    const who = String(role ?? '').trim().toLowerCase();
    const what = String(kind ?? '').trim().toLowerCase();
    // Слова работы: по ним пак считается нужным.
    const words = {
        style: ['css', 'style', 'sass', 'scss', 'stylelint', 'design', 'a11y', 'accessib', 'layout', 'ui'],
        markup: ['html', 'a11y', 'accessib', 'semantic', 'icon', 'svg', 'design', 'ui', 'web'],
        code: ['javascript', 'typescript', 'code', 'lint', 'prettier', 'node', 'debug', 'search', 'format'],
        svg: ['svg', 'vector', 'icon', 'design', 'web'],
        image: ['image', 'picture', 'photo', 'design', 'web'],
    };
    // Пак, который говорит только о памяти, не нужен осмотру проекта: он нужен той роли,
    // что спрашивает память, и та зовёт её инструментом.
    const memory = ['ai-memory-', 'find-skills'];
    const keys = [...new Set([...(words[what] ?? []), ...(who ? [who] : [])])];

    /**
     * The relevance of a pack: сколько слов работы в его названии и описании.
     *
     * Список не «первые шесть подряд», а **шесть самых подходящих**: иначе пак про
     * расширения браузера попадает в список стилей только потому, что стоит раньше.
     */
    const score = (skill) => {
        const name = String(skill?.name ?? '').toLowerCase();
        if (memory.some((prefix) => name.startsWith(prefix))) return -1;
        const title = name;
        const text = `${name} ${String(skill?.description ?? '').toLowerCase()}`;
        let points = 0;
        for (const key of keys) {
            if (title.includes(key)) points += 2;
            else if (text.includes(key)) points += 1;
        }
        return points;
    };
    const related = list
        .map((skill) => ({ skill, points: score(skill) }))
        .filter((item) => item.points > 0)
        .sort((left, right) => right.points - left.points)
        .map((item) => item.skill);
    // Список должен быть коротким: иначе он снова стоит десять тысяч символов.
    return related.slice(0, 6);
}

/**
 * The order of the blocks of the context of a role.
 *
 * **Нужное — в начале.** Модель читает контекст слева направо, и то, что стоит в начале,
 * она видит первой и помнит лучше.
 *
 * 1. контракт шага и его файлы — что делаем;
 * 2. правила вида работы — как делаем;
 * 3. дизайн и измерения — на что делаем;
 * 4. стандарты и скиллы — справка, и она в конце.
 *
 * @param {Array<{ id: string, text: string }>} blocks the blocks of the context
 * @returns {Array<{ id: string, text: string }>} the blocks in their order
 * @exports
 * @ai.hint pure
 */
export function contextBlocks(blocks = []) {
    const list = Array.isArray(blocks) ? blocks : [];
    // Порядок важнее, чем размер: блок, который нужен сейчас, идёт раньше.
    // 1. ремесло роли — что она пишет; 2. контракт ответа — в каком виде;
    // 3. правила вида работы; 4. дизайн и файлы; 5. справка — стандарты, адреса,
    // скиллы, память.
    const order = [
        'craft', 'contract', 'step', 'files', 'design', 'brief', 'standards', 'sources', 'skills', 'memory',
    ];
    return [...list].sort((left, right) => {
        const at = order.indexOf(String(left?.id ?? ''));
        const bt = order.indexOf(String(right?.id ?? ''));
        const ai = at < 0 ? order.length : at;
        const bi = bt < 0 ? order.length : bt;
        return ai - bi;
    });
}
