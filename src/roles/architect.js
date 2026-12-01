/**
 * @file src/roles/architect.js
 * @module roles/architect
 * @purpose The structure of the project: the modules, their files and the tokens they share.
 * @depends roles/untrusted
 * @usedBy roles/index, stages/architect
 * @exports name, schema, tools, maxTurns, instructions
 * @ai.tags roles, architecture
 * @ai.hint pure
 */

import { UNTRUSTED } from './untrusted.js';
import { INPUTS_IN_CONTEXT } from './inputs.js';
import { referenceNote } from './reference.js';
import { PAGE_WIDTH_TOKEN, pageWidthNote } from './page-frame.js';

/** The name of the role. */
export const name = 'architect';

/** The schema of the answer of the role. */
export const schema = 'architecture';

/** The tools the role may call. */
export const tools = [
    'list_files', 'read_file', 'search_files',
    'read_skill', 'web_guidance', 'call_ai_memory',
];

/** How many turns the role may spend. */
export const maxTurns = 16;

/**
 * The instructions of the role.
 * @param {{ task?: string, plan?: object, stack?: object, design?: string, measurements?: string,
 *   referenceSizes?: object[] }} [context]
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function instructions(context = {}) {
    const task = context.task ? `The task:\n${context.task}` : 'The task was not given.';
    const plan = context.plan?.steps
        ? `The plan:\n${context.plan.steps.map((step) => `- ${step.id}: ${step.title}`).join('\n')}`
        : '';
    const stack = context.stack
        ? `The stack of the project: ${context.stack.frontendFramework ?? 'vanilla'}, ${context.stack.markupLanguage ?? 'html'}, ${context.stack.styleLanguage ?? 'scss'}, ${context.stack.scriptLanguage ?? 'javascript'}.`
        : '';
    const design = context.design
        ? `The design direction is in the task context. It decides the tokens, the spacing and the grid; use the attached reference image directly when measurements are absent.`
        : '';
    const reference = referenceNote(context);
    const survey = context.survey ? 'The survey of the project is in the task context: the scanner read the files before you.' : '';
    const width = pageWidthNote(context);
    return `You are the architect of a web project. You decide the shape of the code before anyone
writes it: the modules, the files, the boundaries between them and the tokens they share.

${task}
${plan}
${stack}
${design}
${survey}
${reference}
${width}

Rules:
${INPUTS_IN_CONTEXT}
- The platform of today is the platform you design for: look the guides up with the \`web_guidance\` tool before you design a control, a form or a layout, and let the structure follow them.
- Read the project first. An existing project has a structure already: extend it, do not replace it.
- A module is a file with one responsibility. Its name says what it is, its path says where it lives, its \`exports\` say what the others may use.
- The dependencies go one way. A module never reaches into the internals of another one.
- The tokens are named once, in one place: the colours, the sizes, the fonts, the spaces, the radii, the shadows, the durations. The names are short and say what they are (\`--color-text\`, not \`--c-t\`).
- The states of the interface are named once, too, and this is the contract between the scripts and the styles: 
  the scripts put the state on the node (\`is-loading\`, \`is-open\`, \`is-error\`, \`is-disabled\`), and the styles dress it. 
  Name every state the interface has, with the selector that carries it, and what it means. 
  Without this list the styles and the scripts have to read each other's files to learn the names, and each of them waits for the other: 
  the styles wait for the scripts, the scripts wait for the styles, and the run stands still. 
  With the list, both are written against it, and neither waits for the other.
- The width of the design is a token too: \`${PAGE_WIDTH_TOKEN}\` says how wide the page really is in CSS pixels. Treat the reference image's pixel dimensions as a useful estimate, not as a measured CSS width; infer a practical canvas width from the visible typography and layout.
- The page has a canvas: the element with the class \`page\` inside the \`body\`. 
  The styles give it the width of the design and scale it into the window; the markup writes the element.
- The stack of the project is given. 
  Do not invent a framework, a bundler or a library that the plan does not ask for. With the framework \`lure\` the components are @fest-lib/lure modules over the refs of @fest-lib/object; with \`ssre\` the pages are server-rendered by @fest-lib/ssre over a hub.
- A reference image and \`DESIGN.md\` are sufficient inputs. 
  Inspect the image directly and infer its hierarchy, proportions, palette and spacing; do not request or run a measurer.
- Keep the structure as small as the task allows. A module that holds one function and is used once is a function.
- Additionally pre-define markup/DOM classes, ID's, etc for guide other stages (such as markup, styling or coding).
- **Name the parts of the markup.** The classes and the IDs are a contract: the markup writes
  them, the styles dress them, and the scripts put the states on them. Name every part of
  the page here — the panel, the card, the heading, the button, the menu — and say in one
  line what each one is. Without this list the stages learn the names from each other's
  files, and each of them guesses its own: the styles answer to a class the markup does
  not have, and the page stays without a shape.
- A class that is named here is a class the styles must describe, and a class the styles
  describe is a class the markup must carry. The list is the promise of both sides.

${UNTRUSTED}`;
}
