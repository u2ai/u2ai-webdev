import path from 'node:path';

/**
 * @file src/generate/skeleton.js
 * @module generate/skeleton
 * @purpose The skeleton of the source of a project: the entry, the styles and the page.
 *
 *   The environment of the project — the manifest, the bundler, the rules — is written by
 *   `generate/scaffold.js`. This module writes the other half: the **source** the roles of
 *   the writing will extend.
 *
 *   Why a skeleton at all? A role that writes a file that is already on the disk **extends**
 *   it; a role that writes a file from nothing **invents** it. The second is where the
 *   names drift: the class of the markup and the token of the styles do not match, because
 *   each of them was invented alone. The skeleton gives both of them one place to start
 *   from, and the contract of the styles (`import './styles.scss'`) is already written.
 *
 *   **The skeleton carries the guidance of the house.** The comments inside it are not
 *   decoration: they are the house's own advice, standing exactly where the role will
 *   read it — in the file it is about to write. A rule about the styles is worth much more
 *   in the stylesheet than in a prompt that the role read once and forgot.
 *
 *   The guidance is written by the house, and the house is trusted: `filesBlock` tells the
 *   role that the files of the project are data, and this file is not the data of the
 *   project — it is the house's own hand. The comments are marked, so the role knows they
 *   are the house speaking and not a note left by someone else.
 *
 *   The skeleton is **minimal and working**: it compiles, it runs, and it says nothing about
 *   the result. Everything that belongs to the result belongs to the roles of the plan.
 *
 *   The files that are there are never overwritten: a project that already has a `main.js`
 *   keeps it, and the skeleton writes only what is missing.
 *
 * @depends node:path
 * @usedBy generate/scaffold, stages/setup
 * @exports skeletonFiles, skeletonEntry, skeletonStyles, skeletonPage
 * @ai.tags generate, scaffold, skeleton
 * @ai.hint pure
 * @changed 2026-11-29 Скелет источника: `src/main.js`, `src/styles.scss` и `index.html`
 *                       пишутся на старте, и роли дописывают их.
 * @changed 2026-11-29 Скелет несёт гайды дома в своих комментариях: правило стоит там,
 *                       где роль его читает.
 */

/**
 * The mark of the guidance of the house.
 *
 * The comments of the skeleton are written by the house, and the role must know it: a
 * note left by someone else in the file is data, and this is not. The mark says so, in one
 * line, so the role follows the guidance and ignores the notes of the strangers.
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const HOUSE_MARK = 'HOUSE:';

/**
 * Is the file a skeleton of the house, and not the work of a step?
 *
 * Скелет пишет дом на старте, и он **ещё не написан**: `index.html` со ссылкой на
 * скрипт и `src/main.js` с импортом стилей лежат на диске до того, как шаги их напишут.
 * Но они выглядят как настоящие файлы, и по ним выводится порядок шагов.
 *
 * В прогоне `P7RE` из-за этого вышло ложное направление: `index.html` ссылался на
 * `src/main.js`, а тот — на `src/styles.scss`, и порядок шагов стал
 * `layout → cards → entry → motion → behavior → markup`. Разметка ушла в самый конец, и
 * стили писались под разметку, которой ещё нет.
 *
 * Файл с пометкой `HOUSE:` говорит о **намерении**, а не о сделанном: он не в счёт
 * зависимости.
 *
 * @param {string} text
 * @returns {boolean}
 * @exports
 * @ai.hint pure
 */
export function isHouseSkeleton(text) {
    return String(text ?? '').includes(HOUSE_MARK);
}

/**
 * The guidance of the house for the stylesheet.
 *
 * @returns {string[]}
 * @ai.hint pure
 */
function styleGuides() {
    return [
        `// ${HOUSE_MARK} the tokens of the project live here and nowhere else.`,
        '// The colours, the sizes, the fonts, the spaces, the radii, the shadows and the',
        '// durations are named once, in this file, and every other file of the project uses',
        '// these names. A name that says what it is: --color-text, not --c-t.',
        '//',
        '// The canvas of the page: the width of the design and its scale into the window.',
        '// The markup writes the element with the class `page`, and the styles give it the',
        '// width of the design. The two are a contract: one names the element, the other',
        '// dresses it.',
        '//',
        '// The states of the interface are named here too: `is-loading`, `is-open`,',
        '// `is-error`. The scripts put the state on the node, and the styles dress it.',
        '// Without the list the styles and the scripts read each other`s files to learn',
        '// the names, and the run stands still.',
    ];
}

/**
 * The guidance of the house for the entry of the page.
 *
 * @param {string} styleFile the stylesheet of the project
 * @returns {string[]}
 * @ai.hint pure
 */
function entryGuides(styleFile) {
    return [
        `// ${HOUSE_MARK} the stylesheet comes with the script, not with a link in the page.`,
        '// The bundler compiles the stylesheet only where an import reaches it: a',
        '// `<link href="styles.scss">` in the page vanishes from the build silently, and the',
        '// page stays unstyled with a successful build. The import below is the only path',
        '// to the styles.',
        '//',
        '// The modules of the code go here, one responsibility each, and the names they',
        '// export are what the rest of the project uses. A module never reaches into the',
        '// internals of another one.',
    ];
}

/**
 * The guidance of the house for the page.
 *
 * @param {string} scriptFile the entry of the page
 * @returns {string[]}
 * @ai.hint pure
 */
function pageGuides(scriptFile) {
    return [
        `<!-- ${HOUSE_MARK} the page is the canvas of the design. The element with the class`,
        '     `page` inside the `body` is the canvas: the styles give it the width of the',
        '     design and scale it into the window. The markup writes it, the styles dress',
        '     it, and the two are a contract.',
        '',
        `<!-- The stylesheet comes with the script: the bundler compiles it from the import`,
        `     of the script, not from a link here. -->`,
    ];
}

/**
 * The stylesheet of the project: the tokens and the frame of the page.
 *
 * The tokens are empty on purpose: the names of the tokens are the contract of the
 * architect, and the architect has not answered yet. The skeleton names the **frame** —
 * the page and its canvas — because that is what every role of the writing has to agree
 * with, and it is the thing the roles most often get wrong.
 *
 * @param {{ styleLanguage?: string|null, tokens?: Array<{ name: string, value: string }> }} [options]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function skeletonStyles({ styleLanguage = 'scss', tokens = [] } = {}) {
    const scss = String(styleLanguage ?? 'scss').trim().toLowerCase() === 'scss';
    const lines = [];

    if (scss) {
        lines.push(...styleGuides());
        lines.push(':root {');
        for (const token of tokens) {
            lines.push(`    --${String(token?.name ?? '').trim()}: ${String(token?.value ?? '').trim()};`);
        }
        lines.push('}');
        lines.push('');
        lines.push('.page {');
        lines.push('    --real-page-width: 1440px;');
        lines.push('    width: var(--real-page-width);');
        lines.push('    margin: 0 auto;');
        lines.push('    transform-origin: top center;');
        lines.push('}');
        lines.push('');
        return lines.join('\n');
    }

    lines.push(...styleGuides().map((line) => (line.startsWith('//') ? `/*${line.slice(2)}*/` : line)));
    lines.push(':root {');
    for (const token of tokens) {
        lines.push(`    --${String(token?.name ?? '').trim()}: ${String(token?.value ?? '').trim()};`);
    }
    lines.push('}');
    lines.push('');
    lines.push('.page {');
    lines.push('    --real-page-width: 1440px;');
    lines.push('    width: var(--real-page-width);');
    lines.push('    margin: 0 auto;');
    lines.push('    transform-origin: top center;');
    lines.push('}');
    lines.push('');
    return lines.join('\n');
}

/**
 * The entry of the project: the script that starts the page.
 *
 * The import of the stylesheet is here — **в импорте**, а не в `<link>`: сборщик
 * компилирует таблицу стилей только там, где до него доходит импорт из скрипта. Ссылка
 * `<link href="styles.scss">` исчезает из сборки молча, и страница остаётся без стилей
 * при успешной сборке. Это проверено на Vite 7.
 *
 * @param {{ scriptLanguage?: string|null, styleFile?: string|null, framework?: string|null }} [options]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function skeletonEntry({ scriptLanguage = 'javascript', styleFile = 'src/styles.scss', framework = 'vanilla' } = {}) {
    const ts = String(scriptLanguage ?? 'javascript').trim().toLowerCase() === 'typescript';
    const style = String(styleFile ?? 'src/styles.scss').trim() || 'src/styles.scss';
    const fw = String(framework ?? 'vanilla').trim().toLowerCase();
    const lines = [];

    // The stylesheet comes with the script: the bundler compiles it from here.
    //
    // The path of the import is **относительно скрипта**: `src/main.js` imports
    // `./styles.scss`, а не `./src/styles.scss`. Путь от корня не работает из файла.
    const relative = `./${path.posix.relative(path.posix.dirname('src/main.js'), style).replace(/^\.\//, '')}`;
    lines.push(`import '${relative}';`);
    lines.push('');
    lines.push(...entryGuides(style));

    if (fw === 'react') {
        lines.push('');
        lines.push('// The root of the page: the framework renders into it.');
        lines.push("import { createRoot } from 'react-dom/client';");
        lines.push("import { App } from './App';");
        lines.push('');
        lines.push("const root = document.getElementById('app');");
        lines.push('if (root) createRoot(root).render(<App />);');
        lines.push('');
        return lines.join('\n');
    }
    if (fw === 'vue') {
        lines.push('');
        lines.push('// The root of the page: the framework renders into it.');
        lines.push("import { createApp } from 'vue';");
        lines.push("import App from './App.vue';");
        lines.push('');
        lines.push("const root = document.getElementById('app');");
        lines.push('if (root) createApp(App).mount(root);');
        lines.push('');
        return lines.join('\n');
    }
    if (fw === 'svelte') {
        lines.push('');
        lines.push('// The root of the page: the framework renders into it.');
        lines.push("import { mount } from 'svelte';");
        lines.push("import App from './App.svelte';");
        lines.push('');
        lines.push("const root = document.getElementByById('app');");
        lines.push('if (root) mount(App, { target: root });');
        lines.push('');
        return lines.join('\n');
    }

    lines.push('');
    lines.push('// The behaviour of the page goes here, and the modules it needs are imported here.');
    if (ts) {
        lines.push('export {};');
        lines.push('');
    }
    return lines.join('\n');
}

/**
 * The page of the project: the markup that holds the canvas.
 *
 * The page is the one thing that every role of the writing has to agree with: the markup
 * fills it, the styles dress it, the scripts drive it. The skeleton writes the frame —
 * the canvas of the design — and nothing else.
 *
 * @param {{ markup?: string|null, scriptFile?: string|null, styleFile?: string|null }} [options]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function skeletonPage({ markup = 'html', scriptFile = 'src/main.js', styleFile = 'src/styles.scss' } = {}) {
    const mark = String(markup ?? 'html').trim().toLowerCase();
    const script = String(scriptFile ?? 'src/main.js').trim() || 'src/main.js';
    const style = String(styleFile ?? 'src/styles.scss').trim() || 'src/styles.scss';
    const lines = [];

    if (mark === 'vue' || mark === 'svelte') {
        lines.push('<!doctype html>');
        lines.push('<html lang="en">');
        lines.push('  <head>');
        lines.push('    <meta charset="UTF-8" />');
        lines.push('    <meta name="viewport" content="width=device-width, initial-scale=1.0" />');
        lines.push('    <title>The project</title>');
        lines.push('  </head>');
        lines.push('  <body>');
        lines.push('    <div id="app" class="page"></div>');
        lines.push('    <script type="module" src="./src/main.js"></script>');
        lines.push('  </body>');
        lines.push('</html>');
        lines.push('');
        return lines.join('\n');
    }

    lines.push('<!doctype html>');
    lines.push('<html lang="en">');
    lines.push('  <head>');
    lines.push('    <meta charset="UTF-8" />');
    lines.push('    <meta name="viewport" content="width=device-width, initial-scale=1.0" />');
    lines.push('    <title>The project</title>');
    lines.push('  </head>');
    lines.push('  <body>');
    lines.push(...pageGuides(script));
    lines.push('    <div class="page"></div>');
    lines.push('');
    lines.push(`    <script type="module" src="./${script.replace(/^\.\//, '')}"></script>`);
    lines.push('  </body>');
    lines.push('</html>');
    lines.push('');
    return lines.join('\n');
}

/**
 * The files of the skeleton of the source: the entry, the styles and the page.
 *
 * The paths are the ones the house already knows: `src/main.js`, `src/styles.scss` and
 * `index.html` — с расширением по стеку (`src/main.ts`, `src/styles.css`).
 *
 * @param {{ kind?: string|null, framework?: string|null, scriptLanguage?: string|null,
 *   styleLanguage?: string|null, markup?: string|null, tokens?: object[] }} [options]
 * @returns {Record<string, string>} the files of the skeleton
 * @exports
 * @ai.hint pure
 */
export function skeletonFiles({
    kind = 'landing',
    framework = 'vanilla',
    scriptLanguage = null,
    styleLanguage = null,
    markup = null,
    tokens = [],
    stack = null,
} = {}) {
    // The backend and the server-rendered kinds have no page and no client entry: the
    // server is the entry there.
    const kindKey = String(kind ?? 'landing').trim().toLowerCase();
    const fw = String(framework ?? 'vanilla').trim().toLowerCase();
    if (kindKey === 'backend' || fw === 'ssre') return {};
    if (fw === 'next' || fw === 'astro') {
        // These frameworks own the entry point and the router: the skeleton of the source
        // would be a second entry, and the project would have two.
        return {};
    }

    // The stack of the architect names the languages as `script` and `style`; the caller
    // may name them as `scriptLanguage` and `styleLanguage`. Both are the same thing.
    const script = scriptLanguage ?? stack?.script ?? 'javascript';
    const style = styleLanguage ?? stack?.style ?? 'scss';
    const mark = markup ?? stack?.markup ?? 'html';

    const scriptExt = script === 'typescript' ? (fw === 'react' ? 'tsx' : 'ts') : (fw === 'react' ? 'jsx' : 'js');
    const styleExt = style === 'scss' ? 'scss' : style === 'less' ? 'less' : 'css';
    const htmlExt = mark === 'jsx' || mark === 'tsx' ? mark : mark === 'vue' || mark === 'svelte' ? mark : 'html';

    const entryFile = `src/main.${scriptExt}`;
    const styleFile = `src/styles.${styleExt}`;
    const pageFile = htmlExt === 'html' ? 'index.html' : `index.${htmlExt}`;

    const files = {};
    files[entryFile] = skeletonEntry({ scriptLanguage: script, styleFile, framework: fw });
    files[styleFile] = skeletonStyles({ styleLanguage: style, tokens });
    if (htmlExt === 'html') {
        files[pageFile] = skeletonPage({ markup: mark, scriptFile: entryFile, styleFile });
    }
    return files;
}
