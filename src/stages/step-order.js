/**
 * @file src/stages/step-order.js
 * @module stages/step-order
 * @purpose The order of the steps of the plan, fixed by what they really depend on.
 *
 *   План говорит «шаг B зависит от шага A», и дом верит этому. Но планировщик иногда
 *   ставит шаг с кодом **перед** шагом со стилями, а код импортирует стили:
 *
 *   ```
 *   script-contract [coder]  → src/main.js      ← `import './styles.scss'`
 *   layout-styles    [styler] → src/styles.scss
 *   ```
 *
 *   В прогоне `P3RE` так и вышло: шаг `script-contract` отработал первым, и его файл
 *   ссылался на `styles.scss`, которого ещё не было. Дом честно сказал об этом — но
 *   прогон уже потратил деньги, а страница осталась без стилей.
 *
 *   Модуль читает **настоящие** зависимости: файл шага ссылается на файл другого шага —
 *   значит, тот должен идти раньше. Порядок, который говорит план, и порядок, который
 *   говорит диск, могут разойтись, и разойтись они могут только в одну сторону: файл
 *   ссылается на файл, которого ещё нет.
 *
 *   Модуль не переписывает план: он **упорядочивает** шаги и говорит, что поменял
 *   местами. Планировщик увидит это в отчёте, а прогон не будет бить по несуществующим
 *   файлам.
 *
 *   **Скелет дома в счёт не идёт.** Файлы, что дом пишет на старте (`index.html`,
 *   `src/main.js`), помечены знаком `HOUSE:`. Они говорят о намерении, а не о сделанном:
 *   в прогоне `P7RE` из-за них шаг с разметкой ушёл в самый конец, и стили писались под
 *   разметку, которой ещё нет.
 *
 * @depends generate/skeleton
 * @usedBy stages/step, stages/plan
 * @exports stepReferences, orderStepsByFiles, referencesBetween
 * @ai.tags stages, order, dependencies
 * @ai.hint pure
 * @changed 2026-11-29 Шаги упорядочиваются по настоящим зависимостям: файл, который
 *                       ссылается на файл другого шага, идёт после него.
 */

import path from 'node:path';

import { isHouseSkeleton } from '../generate/skeleton.js';

/**
 * The files a text names, in the way of the references.
 *
 * `import './x.scss'`, `from './x.js'`, `href="/x.html"`, `src="x.png"`, `url(y.svg)`.
 *
 * @param {string} content the text
 * @returns {string[]} the names of the files
 * @exports
 * @ai.hint pure
 */
export function stepReferences(content) {
    const text = String(content ?? '');
    if (!text) return [];
    const named = new Set();
    // `import './x.scss'`, `from './x.js'`, `href="/x.html"`, `src="x.png"`, `url(y.svg)`.
    //
    // Знак `=` между словом и кавычками **необязателен**: `src="x.png"` и `src = "x.png"`
    // встречаются одинаково часто, а regex без `=` пропускал половину ссылок — и шаг с
    // кодом вставал раньше шага со стилями.
    const re = /(?:import|from|href|src)\s*(?:=\s*)?\(?\s*['"]([^'"]+)['"]|\burl\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
    let match = re.exec(text);
    while (match) {
        const raw = String(match[1] ?? match[2] ?? '').trim();
        if (raw && !/^(?:https?:|data:|\/\/|#|mailto:|javascript:)/i.test(raw)) {
            named.add(raw.split('?')[0].split('#')[0]);
        }
        match = re.exec(text);
    }
    return [...named];
}

/**
 * The name of a file, without the path and without the extension.
 *
 * @param {string} file the path
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function stemOf(file) {
    const rel = String(file ?? '').trim().replace(/\\/g, '/');
    if (!rel) return '';
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

/**
 * The steps that reference each other, by their files.
 *
 * @param {object[]} steps the steps of the plan
 * @param {Record<string, string>} contents the text of the files, by path
 * @returns {Array<{ from: string, to: string, by: string }>}
 * @exports
 * @ai.hint pure
 */
export function referencesBetween(steps = [], contents = {}) {
    const list = Array.isArray(steps) ? steps : [];
    const files = contents && typeof contents === 'object' ? contents : {};
    // Кто владеет каким именем файла.
    const owners = new Map();
    for (const step of list) {
        for (const file of Array.isArray(step?.files) ? step.files : []) {
            const rel = String(file ?? '').trim().replace(/\\/g, '/');
            const stem = stemOf(rel);
            if (!stem) continue;
            if (!owners.has(stem)) owners.set(stem, new Set());
            owners.get(stem).add(String(step?.id ?? '').trim());
        }
    }
    const out = [];
    for (const step of list) {
        const from = String(step?.id ?? '').trim();
        if (!from) continue;
        for (const file of Array.isArray(step?.files) ? step.files : []) {
            const rel = String(file ?? '').trim().replace(/\\/g, '/');
            const text = files[rel];
            if (typeof text !== 'string') continue;
            // **Скелет дома не говорит о зависимости.** Файл с пометкой `HOUSE:` написан
            // домом на старте, и он ещё не написан шагом: он говорит о намерении, а не о
            // сделанном. В прогоне `P7RE` из-за него порядок шагов стал
            // `layout → cards → entry → motion → behavior → markup`: разметка ушла в
            // конец, и стили писались под разметку, которой ещё нет.
            if (isHouseSkeleton(text)) continue;
            for (const reference of stepReferences(text)) {
                const stem = stemOf(reference);
                if (!stem) continue;
                // The file may name itself: `main.js` importing `main.js` is nonsense.
                if (stemOf(rel) === stem) continue;
                for (const owner of owners.get(stem) ?? []) {
                    if (owner === from) continue;
                    out.push({ from, to: owner, by: rel });
                }
            }
        }
    }
    return out;
}

/**
 * The steps of the plan, in the order their files really ask for.
 *
 * Зависимость по файлу — сильнее зависимости по плану: файл, который ссылается на файл
 * другого шага, идёт **после** него, даже если план говорит иначе. Иначе шаг встаёт
 * раньше своей очереди и ссылается на пустоту.
 *
 * @param {object[]} steps the steps of the plan
 * @param {Record<string, string>} [contents] the text of the files, by path
 * @returns {{ steps: object[], warnings: string[], moved: string[] }}
 * @exports
 * @ai.hint pure
 */
export function orderStepsByFiles(steps = [], contents = {}) {
    const list = Array.isArray(steps) ? steps : [];
    if (list.length < 2) return { steps: [...list], warnings: [], moved: [] };
    const links = referencesBetween(list, contents);
    if (!links.length) return { steps: [...list], warnings: [], moved: [] };
    const byId = new Map(list.map((step) => [String(step?.id ?? '').trim(), step]));

    // Граф: шаг `from` зависит от шага `to`.
    const depends = new Map(list.map((step) => [String(step?.id ?? '').trim(), new Set()]));
    for (const link of links) {
        if (!depends.has(link.from) || !depends.has(link.to)) continue;
        depends.get(link.from).add(link.to);
    }
    // Зависимость по плану — тоже зависимость, **но она слабее зависимости по файлу**.
    //
    // План может ошибиться: в прогоне `P3RE` шаг `script-contract` зависел от
    // `layout-styles`, а `src/main.js` при этом импортирует `src/styles.scss` — то есть
    // наоборот. Зависимость по файлу — это то, что **диск** требует; зависимость по
    // плану — то, что человек (или модель) написал.
    //
    // Поэтому зависимость плана, которая **противоречит** файлу, отбрасывается: файл
    // говорит, что шаг идёт после, и он идёт после.
    const planned = new Map(list.map((step) => [String(step?.id ?? '').trim(), new Set()]));
    for (const step of list) {
        const id = String(step?.id ?? '').trim();
        for (const other of Array.isArray(step?.dependsOn) ? step.dependsOn : []) {
            const name = String(other ?? '').trim();
            if (byId.has(name) && name !== id) planned.get(id).add(name);
        }
    }
    for (const [id, names] of planned) {
        for (const name of names) {
            // Шаг `id` ссылается на файл шага `name`: план говорит обратное — верим файлу.
            const against = links.some((link) => link.from === id && link.to === name);
            if (against) continue;
            // Шаг `name` ссылается на файл шага `id`: план говорит «id после name», а файл
            // — наоборот. Файл сильнее, и противоречие снимается **в обе стороны**: иначе
            // получается цикл, и порядок не определяется вовсе.
            const reverse = links.some((link) => link.from === name && link.to === id);
            if (reverse) {
                depends.get(id)?.delete(name);
                continue;
            }
            depends.get(id)?.add(name);
        }
    }

    // Топологическая сортировка: шаг идёт после тех, от которых он зависит.
    const done = new Set();
    const out = [];
    const pending = [...list];
    let guard = 0;
    while (pending.length && guard < list.length * list.length + 10) {
        guard += 1;
        const ready = pending.find((step) => {
            const id = String(step?.id ?? '').trim();
            return ![...(depends.get(id) ?? [])].some((name) => !done.has(name));
        });
        if (!ready) break;
        done.add(String(ready?.id ?? '').trim());
        out.push(ready);
        pending.splice(pending.indexOf(ready), 1);
    }
    // Цикл: оставшиеся идут как есть.
    out.push(...pending);

    const before = list.map((step) => String(step?.id ?? '').trim());
    const after = out.map((step) => String(step?.id ?? '').trim());
    const moved = after.filter((id, at) => before[at] !== id);
    if (!moved.length) return { steps: out, warnings: [], moved: [] };

    const warnings = [];
    for (const link of links) {
        const at = after.indexOf(link.from);
        const want = after.indexOf(link.to);
        if (at < 0 || want < 0) continue;
        if (at > want) continue;
        warnings.push(
            `Шаг ${link.from} ссылается на файл шага ${link.to} (${link.by}): `
            + `шаг перенесён после него — иначе файл ссылался бы на пустоту.`,
        );
    }
    return { steps: out, warnings, moved };
}
