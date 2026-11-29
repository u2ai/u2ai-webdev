/**
 * @file src/config/instructions.js
 * @module config/instructions
 * @purpose The stock instructions of the house: the texts the system gives on its own.
 *
 *   The house says several things before the work begins, and the roles read them all:
 *
 *   - **the structure of the project** — where the files live, and what each directory is
 *     for. The names of the directories are the ones the house really uses, and they
 *     follow the stack: the language of the styles and of the scripts decides the
 *     extension of the files.
 *   - **the rules of the craft** — what every file of the project has to be.
 *
 *   The texts are **stock**: they are written here, in the code, and they are the same
 *   for every project. A project may replace them (`config.instructions.default`), and
 *   the operator may add his own (`--brief`).
 *
 *   The structure is not one fixed text: it follows the stack of the project, because the
 *   architect may change the language of the styles and of the scripts, and a text that
 *   names `styles.scss` where the project has `styles.css` is a lie that the roles would
 *   believe.
 *
 * @depends node:path
 * @usedBy config/defaults, agent/context, stages/collect
 * @exports stockInstructions, structureInstruction, structureText, craftInstruction
 * @ai.tags house, instructions, context
 * @ai.hint pure
 * @changed 2026-11-29 Стоковые инструкции дома: структура проекта и правила ремесла.
 */

/**
 * The extension of the stylesheet of a language of styles.
 * @param {string} language the language: scss, sass, less, css
 * @returns {string}
 * @ai.hint pure
 */
function styleExtension(language) {
    const key = String(language ?? 'scss').trim().toLowerCase();
    if (key === 'sass') return '.sass';
    if (key === 'less') return '.less';
    if (key === 'css') return '.css';
    return '.scss';
}

/**
 * The extension of the script of a language of scripts.
 * @param {string} language the language: javascript, typescript
 * @returns {string}
 * @ai.hint pure
 */
function scriptExtension(language) {
    return String(language ?? 'javascript').trim().toLowerCase() === 'typescript' ? '.ts' : '.js';
}

/**
 * The instruction about the structure of the project.
 *
 * The tree is the one the house really uses: the manifest and the config of the bundler at
 * the root, the source under `src/`, the assets under `assets/`, and the page beside the
 * manifest. The extensions follow the stack — the architect decides the language of the
 * styles and of the scripts, and the tree says the same.
 *
 * @param {{ stack?: object|null, assetsDir?: string|null }} [options]
 *   `stack` is the stack of the project: `{ style, script, framework, markup }`.
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function structureInstruction({ stack = null, assetsDir = 'assets' } = {}) {
    const style = String(stack?.style ?? 'scss').trim().toLowerCase();
    const script = String(stack?.script ?? 'javascript').trim().toLowerCase();
    const framework = String(stack?.framework ?? 'vanilla').trim().toLowerCase();
    const assets = String(assetsDir ?? 'assets').replace(/\/+$/, '') || 'assets';
    // The frameworks that own the entry point and the router: the tree of the client does
    // not apply to them, and a tree that lies is worse than no tree.
    if (framework === 'next' || framework === 'astro' || framework === 'ssre') {
        return [
            '## The structure of the project',
            `- \`package.json\` — the manifest of the project.`,
            `- the config of the framework (the router owns the entry point of the page).`,
            `- the source of the server under \`src/\`, and the pages where the framework puts them.`,
            '- The framework owns the entry point and the router: do not invent a second one.',
        ].join('\n');
    }

    const lines = [
        '## The structure of the project',
        '- `node_modules/*` — the dependencies. They are installed by the stage `setup`: do not install them yourself.',
        `- \`${assets}/\``,
        `  - \`icons/*\` — the icons of the page.`,
        `  - \`images/*\` — the pictures of the page.`,
        '- `src/`',
        `  - \`styles${styleExtension(style)}\` — the stylesheet of the project. It is imported by the script, not linked from the page.`,
        `  - \`main${scriptExtension(script)}\` — the entry of the page.`,
        '  - the modules of the code, one responsibility each.',
        '- `index.html` — the page.',
        '- `package.json` — the manifest of the project.',
        '- `vite.config.js` — the config of the bundler.',
    ];
    if (framework === 'react' || framework === 'vue' || framework === 'svelte') {
        const ext = framework === 'react' ? (script === 'typescript' ? '.tsx' : '.jsx') : `.${framework}`;
        lines.push(`- \`src/App${ext}\` — the root of the page: the framework renders into it.`);
    }
    lines.push('- Every file of the project has one of these places. A file outside them is a file without a home: name its place before you write it.');
    return lines.join('\n');
}

/**
 * The instruction about the craft: what every file of the project has to be.
 *
 * These are the rules that hold for every file, whatever its kind. The craft of a kind of
 * file comes with the write, by the kind of the file — this is the part that is the same
 * everywhere.
 *
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function craftInstruction() {
    return [
        '## The rules of every file of the project',
        '- The names are a contract: the class names, the custom properties and the data attributes are what the other files use. Name them once, name them well, and use the same name everywhere.',
        '- The tokens are named once, in one place: the colours, the sizes, the fonts, the spaces, the radii, the shadows, the durations. A name that says what it is (`--color-text`, not `--c-t`).',
        '- The file is finished: no placeholder, no "the rest is left as an exercise", no empty function that only says what its comment says.',
        '- Change only what has to change. A file that is on the disk is the context of the work: read it, keep its names and its structure, and write the whole file back.',
        '- The work is checked by the compiler, not by the eye: read what the compiler says about your own files and fix that.',
        '- The environment is the work of another stage: do not install the dependencies, do not change `package.json` or the lock file.',
    ].join('\n');
}

/**
 * The stock instructions of the house: the texts the system gives on its own.
 *
 * The house says two things: the **structure** of the project — where the files live —
 * and the **craft** — what every file of the project has to be.
 *
 * The structure is not a fixed text: it follows the stack of the project, because the
 * architect may change the language of the styles and of the scripts, and a text that
 * names `styles.scss` where the project has `styles.css` is a lie that the roles would
 * believe. So the stock instruction is a **place** — `structure` — and it is rendered when
 * the context is built, with the stack that is known by then.
 *
 * @param {{ stack?: object|null, assetsDir?: string|null }} [options]
 * @returns {Array<string|{ place: string }>} the instructions of the house
 * @exports
 * @ai.hint pure
 */
export function stockInstructions({ stack = null, assetsDir = 'assets' } = {}) {
    return [
        { place: 'structure' },
        craftInstruction(),
    ];
}

/**
 * Render one place of the stock instruction of the house.
 *
 * @param {{ place: string }|string} item the place of the instruction
 * @param {{ stack?: object|null, assetsDir?: string|null }} [options]
 * @returns {string} the text of the instruction
 * @exports
 * @ai.hint pure
 */
export function structureText(item, { stack = null, assetsDir = 'assets' } = {}) {
    const place = typeof item === 'string' ? item : String(item?.place ?? '');
    if (place !== 'structure') return '';
    return structureInstruction({ stack, assetsDir });
}
