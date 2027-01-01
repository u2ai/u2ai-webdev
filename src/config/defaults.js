/**
 * Default configuration of the webdev CLI.
 *
 * Shape mirrors the monolith's config minus everything this CLI does not have
 * (image generation, decomposition, raster editing). Every section listed here
 * is also the allow-list for user config files.
 *
 * @ai.hint legacy-0.2
 */

import { ENUMS } from './constants.js';
import { KIND_EFFORT } from '../agent/pace.js';

/**
 * The effort of every role of the run, by the stage it works in.
 *
 * The markup and the styles carry the look of the reference: they get the deepest
 * reasoning (`xhigh`). The scanner reads the project and reports it: it works on
 * `medium`, because the files answer faster than the plans do. Every other stage works on
 * `high`: the code, the icons, the setup, the review and the audit answer on a model that
 * thinks long enough to be right, and the stages that only decide — the plan, the
 * architecture — pay for the seconds of the thinking on a plan that may be thrown away.
 */
export const STAGE_EFFORT = Object.freeze({
    scanner: 'high',
    planner: 'high',
    advisor: 'xhigh',
    architect: 'xhigh',
    director: 'high',
    coder: 'xhigh',
    builder: 'xhigh',
    markup: 'xhigh',
    styler: 'xhigh',
    animator: 'xhigh',
    illustrator: 'xhigh',
    iconifier: 'xhigh',
    installer: 'xhigh',
    editor: 'xhigh',
    reviewer: 'high',
    auditor: 'high',
    learner: 'high',
});

/**
 * The addresses of the pages of the documentation: the name of a source and its address.
 *
 * The name is the key by which a role gets the link: `documentation.roles.<role>` names the
 * sources, and `documentation.sources` holds their addresses. The map came from the monolith:
 * the addresses of the pages change slowly, and a role gets them once with its instructions.
 *
 * A user adds its own sources to the same section: a name that is not in the map is a link
 * of the user, and a name that is in the map replaces the address of the built-in one.
 */
export const DOCUMENTATION_SOURCES = Object.freeze({
  mdnCss: 'https://developer.mozilla.org/en-US/docs/Web/CSS',
  mdnJavaScript: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript',
  ecma262: 'https://tc39.es/ecma262/',
  typescript: 'https://www.typescriptlang.org/docs/',
  sass: 'https://sass-lang.com/documentation/',
  eslint: 'https://eslint.org/docs/latest/',
  stylelint: 'https://stylelint.io/user-guide/',
  prettier: 'https://prettier.io/docs/',
  canIUse: 'https://caniuse.com/',
  cssTricks: 'https://css-tricks.com/',
  chromeStatus: 'https://chromestatus.com/',
  cssLogical: 'https://drafts.csswg.org/css-logical/',
  cssProperty: 'https://drafts.css-houdini.org/css-properties-values-api/',
  cssLayer: 'https://drafts.csswg.org/css-cascade-5/',
  cssConditional: 'https://drafts.csswg.org/css-conditional-5/',
  cssAnchor: 'https://drafts.csswg.org/css-anchor-position-2/',
  cssUnits: 'https://drafts.csswg.org/css-values-5/',
  cssAnimation: 'https://drafts.csswg.org/css-animations-2/',
  cssShapes: 'https://drafts.csswg.org/css-shapes-2/',
  cssMotion: 'https://drafts.csswg.org/motion/',
  cssTransform: 'https://drafts.csswg.org/css-transforms-2/',
  cssCascade: 'https://drafts.csswg.org/css-cascade-5/',
  cssContain: 'https://drafts.csswg.org/css-contain/',
  cssImages: 'https://drafts.csswg.org/css-images-5/',
  cssFonts: 'https://drafts.csswg.org/css-fonts/',
  cssText: 'https://drafts.csswg.org/css-text-4/',
  cssMasking: 'https://drafts.csswg.org/css-masking/',
  cssNesting: 'https://drafts.csswg.org/css-nesting/',
  cssSelectors: 'https://drafts.csswg.org/selectors/',
  cssUI: 'https://drafts.csswg.org/css-ui/',
  cssDisplay: 'https://drafts.csswg.org/css-display/',
  cssFlex: 'https://drafts.csswg.org/css-flexbox/',
  cssGrid: 'https://drafts.csswg.org/css-grid-3/',
  cssScrollSnap: 'https://drafts.csswg.org/css-scroll-snap-2/',
  cssScrollbars: 'https://drafts.csswg.org/css-scrollbars/',
  cssColors: 'https://drafts.csswg.org/css-color-5/',
  magickOptions: 'https://imagemagick.org/command-line-options/',
  magickTools: 'https://imagemagick.org/command-line-tools/',
  phosphorIcons: 'https://phosphoricons.com/',
  lucideIcons: 'https://lucide.dev/icons/',
  googleFonts: 'https://fonts.google.com/',
  wcagColors: 'https://w3c.github.io/wcag/guidelines/22/'
});

export const defaults = {
  // --- API -----------------------------------------------------------------
  /** Text model for the role agents. */
  model: 'deepseek/deepseek-v4.1-flash-1214',
  /** Endpoint of the text API; backends[] below can override it. */
  baseURL: 'https://routerai.ru/api/v1',
  apiKey: null,
  organization: null,
  project: null,
  /** Send `store: true` on API calls. */
  store: false,
  truncation: 'auto',
  verbosity: null,
  temperature: null,
  maxOutputTokens: null,
  /** Per-model ceilings: { "<model>": { window, maxOutput, ceiling } }. */
  models: {},

  // --- the house of the run ----------------------------------------------------
  /**
   * The model of the house for the roles that have one.
   *
   * A role that is named here does not answer on the model of the run: it answers on the
   * model of the house. The config may change every name of the map and may put a family
   * of models in its place (`family:gpt`); a role that is named with an empty value has no
   * model of its own and answers on the model of the run.
   */
  house: {
    models: {
      // **Роли, что пишут, отвечают старшей моделью семейства.**
      //
      // Здесь стояли мёртвые роли `editor` и `illustrator` (стадии графики слились в роль
      // `artist` 25 ноября), а живые роли письма — `builder`, `markup`, `coder` — не
      // стояли вовсе. Роль, которой нет в этой карте, отвечает на модель прогона, а та —
      // на **первую** модель семейства, то есть на младшую (`gpt-6.1-terra`).
      //
      // Старшая модель (`gpt-6.2-sol`) приходила только в те роли, у которых была
      // лестница рангов, — и то не всегда. Теперь роль, что пишет, получает голову
      // семейства явно: `family:gpt` + ранг `[1]` — это Sol.
      //
      // The styles are the work of the best model of the family: the Sol writes them, the
      // Terra polishes them afterwards.
      //styler: 'family:gpt',
      // The role that writes everything: the markup, the styles, the scripts and the
      // motion. It is the one role of the writing, and it is the head of the family.
      //builder: 'family:gpt',
      // The architecture decides the files, the modules and the order of the whole project.
      // The structure is the most expensive thing to change later, so the architect answers
      // with the head of the family too — the Sol, and not the model of the run.
      //architect: 'family:gpt',
      // The vector graphics are drawn as text: the geometry of an isometric drawing and the
      // letters of a wordmark are the work of the best model of the family. A cheaper model
      // draws a floppy disk well and a wordmark with letters that do not spell anything.
      //artist: 'family:gpt',
      // The motion is the work of the head of the family too: a wrong easing or a wrong
      // property costs more than the seconds of the thinking that prevented it.
      //animator: 'family:gpt',
      // The markup is the structure of the page: the semantics, the landmarks and the
      // accessibility. It is the work of the head of the family too — разметка, которую
      // переделать дорого.
      //markup: 'family:gpt',
      // The scripts are the behaviour of the page: the state, the navigation, the data.
      //coder: 'family:gpt',
      // The adviser of a step: the senior of the family, asked before the work. It only
      // reads and advises — the files are written by the role of the step — but the
      // advice is worth the head of the family: it is the thinking that saves the work.
      //advisor: 'family:gpt',
      // The inspector looks and answers: it is the cheap half of the work. Смотреть, что
      // уже есть, — дело младшей модели; рисовать — старшей.
      //inspector: 'family:gpt',
    },
    /**
     * The ladders of the ranks of the models of the house in their families.
     *
     * A ladder is a list of the places of the family: the role works with the head of it
     * and polishes what is already on the disk with the tail. The head of the ladder is
     * never lost for good: a stage that comes later starts at the head again, so the styles
     * can always be fixed with the model of the house.
     *
     * The ladder belongs to the role. A stage of the house never lowers the model of the
     * work on its own: the stage of the styles and the stage that fixes the styles answer
     * with the same model of the house.
     */
    ranks: {
      /**
       * Лестницы рангов **по виду работы**.
       *
       * Вид файла говорит, какая работа идёт, и работа определяет модель. Шаг со стилями
       * идёт на старшую модель семейства (`gpt-6.2-sol`), а шаг со скриптом — на младшую
       * (`gpt-6.1-terra`): страница стоит дороже скрипта, и ошибка в ней видна сразу.
       *
       * Лестница вида **сильнее** лестницы роли: роль `builder` пишет и то, и другое, и
       * вид решает, какой моделью она пишет этот кусок.
       *
       * `xhigh` и `xhigh` — нет: первый ранг — старшая модель, второй — младшая, и
       * младшая **полирует** написанное, а не пишет его заново.
       */
      kinds: {
        style: [1, 0],
        // **Разметка — работа младшей модели.** Разметка пишется по контракту имён
        // (step-146), и контракт уже написан архитектором: старшая модель тут не
        // нужна. В прогоне `P9RE` шаг разметки стоил старшей модели, а работа была
        // механическая — классы и `aria` по готовому списку.
        markup: [0],
        code: [0],
        svg: [1, 0],
        image: [0],
      },
      roles: {
        styler: [0], // [1, 0],
        // Роль, что делает графику: старшая модель на работе и младшая на полировке.
        // Ремесло приходит по виду файла, а модель — по виду работы.
        builder: [0], // [1, 0],
        artist: [1],        // The architect only answers: there is nothing for it to polish on the disk, so it
        // stays on the head of the ladder. Голова — это `gpt-6.2-sol`.
        architect: [0],
        // The animator writes the motion and then answers for it: the whole session of the
        // animator is the work of the model of the house.
        animator: [0],
        // The markup and the scripts write their files and then answer for them: the whole
        // session of the role is the work of the model of the house. Без лестницы эти
        // роли отвечали на модель прогона, а та — на младшую модель семейства.
        markup: [0],
        coder: [0],
        // The iconifier picks the icons and checks them: the place of an icon is a cheap
        // decision, and the tail of the ladder is enough for it.
        iconifier: [0],
        // The adviser is the senior of the family: `[1]` — это `gpt-6.2-sol`.
        //
        // Лестница здесь обязательна: роль без лестницы отвечает на модель прогона, а та
        // — на **первую** модель семейства, то есть на младшую. Советник без лестницы
        // сел бы на `gpt-6.1-terra`, и совет был бы пустым.
        advisor: [1],
        // The inspector looks and answers: it decides nothing and draws nothing. It is the
        // **cheap** half of the work — смотреть, что уже есть, младшей модели, а рисовать
        // старшей. Роль без лестницы ответила бы на модель прогона, а та — на первую
        // модель семейства, то есть на младшую: это и нужно, но по явной просьбе.
        inspector: [0],
      },
      /**
       * The ladders of the ranks of the stages.
       *
       * A stage may walk its own ladder: the phases of the styles and the code write the
       * contract with one model and do the work with another. The contract — the tokens,
       * the names of the classes, the states — is the foundation the whole run stands on,
       * so it is written by the head of the family (the Sol). The full work is done by the
       * tail (the Terra): it follows a contract that is already written, and it is a second
       * pass over the same file — the expensive model would burn the money on the second
       * pass.
       *
       * The ladder of the stage wins over the ladder of the role.
       */
      stages: {
      },
    },
  },
  /**
   * The families of models: a named list of interchangeable models, from the cheapest to
   * the most expensive.
   *
   * A family is named where a model is expected with the prefix `family:`: the run answers
   * with the cheapest member of the family that takes the effort of the role, and the rest
   * of the list is the ladder of the budget — the next member answers when the first one
   * refuses.
   */
  modelFamilies: {
    // The GPT ladder: Terra, then Sol, then the exceptional Astra. Astra is the rank above
    // the head of the family: it is reached by name (the media review tool asks for it),
    // never by the cheapest-member choice, the fallback or an automatic escalation.
    gpt: ['openai/gpt-6.1-terra', 'openai/gpt-6.2-sol', 'openai/gpt-6.3-astra'],
    gemini: ['google/gemini-4-hydrogen', 'google/gemini-4-neon'],
    claude: ['anthropic/claude-haiku-5.5', 'anthropic/claude-sonnet-5.5'],
    minimax: ['minimax/minimax-m3.1-flash', 'minimax/minimax-m4'],
    glm: ['z-ai/glm-5.3-flashx', 'z-ai/glm-5.4'],
    qwen: ['qwen/qwen4-35b-a3b', 'qwen/qwen4-max'],
    // The DeepSeek of the agent: the snapshot of the 14th of December 2026 — the card names
    // the coding agents and the parallel calls of the tools. The family is the one of the
    // server (`@u2ai/serve`): the lists of the house are the same in every package.
    deepseek: ['deepseek/deepseek-v4.1-flash-1214'],
  },
  /**
   * The groups of models: a named list of models of one kind — the small and the budget
   * models of the house.
   *
   * The members of a group are peers: the one that fits the work answers. A member may name
   * the limit of the context it is trusted with (`maxContext`, in tokens): the member is not
   * asked when the context of the role is bigger than the limit.
   *
   * A group is named where a model is expected with the prefix `group:`.
   */
  modelGroups: {
    small: [
      { model: 'openai/gpt-6-luna' },
      { model: 'anthropic/claude-haiku-5.5', maxContext: 100_000 },
      { model: 'google/gemini-3.8-flash' },
      { model: 'minimax/minimax-m3.1-flash' },
      { model: 'z-ai/glm-5.3-flashx' },
      { model: 'qwen/qwen4-35b-a3b' },
    ],
  },

  reasoning: {
    /**
     * The ceiling of the reasoning effort of the run. A stage asks for the effort it
     * needs (`reasoning.stageEffort`), but never works above this ceiling.
     *
     * **Потолок — это `xhigh`, а не `high`.** Роли письма просят `xhigh`
     * (`stageEffort`), и потолок `high` срезал их до `high` — то есть просьба роли не
     * доходила до модели вовсе. Потолок должен быть **выше** просьбы, иначе он не
     * потолок, а приказ.
     */
    effort: 'xhigh',
    summary: 'auto',
    mode: null,
    /**
     * The effort of every role, by the stage it works in. `null` turns the profile off
     * and leaves every role with the effort of `reasoning.effort`.
     */
    stageEffort: { ...STAGE_EFFORT },
    /**
     * The effort by the kind of the file: `style`, `markup`, `code`, `svg`, `image`.
     *
     * The effort follows the work, not the stage: a stylesheet wants more thought than
     * a script, and a markup wants less than both. The kind of the file is known before
     * the first turn — the step names the files it touches.
     */
    kindEffort: { ...KIND_EFFORT },
  },
  retries: 3,
  /**
   * How long a request may stay silent before it is treated as dead.
   *
   * A thinking model works for minutes without a word. A short timeout does not make
   * the model faster: it throws away the whole reasoning and asks again. The ceiling
   * of the config is thirty minutes.
   */
  timeoutMs: 900_000,

  // --- HTTP backends -------------------------------------------------------
  /**
   * Ordered text-API hosts; the first usable one becomes the primary.
   * Entry: { baseURL, apiKey?, env?, headers?, body?, supports? }.
   * `env` is the environment variable name for the key (checked when apiKey
   * is not set).
   */
  backends: [
    { baseURL: 'https://routerai.ru/api/v1', env: 'ROUTERAI_API_KEY' },
    { baseURL: 'https://api.proxyapi.ru/v1', env: 'PROXYAPI_API_KEY' },
    { baseURL: 'https://sprutdock.ru/v1', env: 'SPRUTDOCK_API_KEY' },
    { baseURL: 'https://gptunnel.ru/v1', env: 'GPTUNNEL_API_KEY' },
  ],
  /** Per-model host lists: { "<model>": [{ baseURL, apiKey?, prefix?, vendor?, suffix?, type? }] }. */
  modelsBackends: {},
  /**
   * The models to try when the model of the run refuses the request.
   *
   * The key is the model that failed, the value is the list of the models that get the request
   * next; the key `*` is the chain of every other model. The chain of the house is the Kimi: it
   * answers with the reasoning off in a fraction of the time, so a run that met a refusal keeps
   * going. The Kimi is the fallback of the Gemini too — the two never stand in the same chain.
   */
  fallback: {
    enabled: true,
    models: {
      'google/gemini-4-hydrogen': ['moonshotai/kimi-k3.1-pro'],
      '*': ['moonshotai/kimi-k3.1-pro'],
    },
  },

  // --- logging ---------------------------------------------------------------
  /**
   * The log of the API calls: one JSON record per request.
   *
   * Off by default — the records are big, and a run that works does not need them. When a
   * chain misbehaves, they are the only witness: which host was asked, what went out, what
   * came back and where it broke.
   */
  logging: {
    enabled: false,
    /** Where the records are written, relative to the working directory. */
    dir: '.ai/logs/api',
  },

  // --- limits ---------------------------------------------------------------
  limits: {
    /** Wall-clock budget per stage. */
    stageTimeoutMs: 15 * 60_000,
    /** Agent-loop turns per role call. */
    maxTurns: 24,
    /** Retries per API request. */
    requestRetries: 3,
    /** Cap for {{file:...}} substitutions in config strings. */
    maxFileReadBytes: 256 * 1024,
    /** Cap of one tool answer that goes back into the context. */
    maxToolOutputBytes: 128 * 1024,
    /**
     * How much the output budget of a turn grows for the program of Code Mode.
     *
     * A program is a write, and a write is text: the model writes the program and the
     * program writes the files. The turn that carries the program needs room for both,
     * and the budget of the ordinary write is often not enough for the program itself.
     * The factor is a multiplier of the budget of the write: 2 means twice the budget.
     */
    codeModeBudgetFactor: 2,
    /**
     * The ceiling of the output budget of the turn that carries a program of Code Mode.
     *
     * The factor may not push the turn past what the model can take: the cap of the model
     * wins over the factor, always.
     */
    codeModeMaxOutputTokens: 65_536,
    /** How long one program of Code Mode may run, in milliseconds. */
    codeModeTimeoutMs: 60_000,
    /**
     * The law of three attempts: how many times a program of Code Mode may run.
     *
     * Первая попытка — это программа модели. Вторая и третья — починенная программа:
     * провал чинит модель, и ходы роли при этом не тратятся.
     */
    codeModeAttempts: 3,
  },

  // --- tools ----------------------------------------------------------------
  tools: {
    read: true,
    write: true,
    list: true,
    search: true,
    /** Restructure a file or a range of it. */
    structure: true,
    /** Run a command in the project directory. */
    command: true,
    /** Run a script file in the project directory. */
    script: true,
    /** Fetch a page of the internet and read its text. */
    fetch: true,
    /** Generate and edit SVG as code. */
    svg: true,
    /** Download fonts from Google Fonts. */
    fonts: true,
    /** Download icon sets (Phosphor, Lucide). */
    icons: true,
    /** Read and run the skill packs. */
    skill: true,
    /** Search and read the guides of the modern web platform. */
    guidance: true,
    /** Open the page of the project in a browser and take a screenshot of it. */
    browser: true,
    /** Compare two pictures of the project and measure the difference between them. */
    compare: true,
    /** Ask the operator a blocking question in interactive runs. */
    ask_user: true,
    /** Hand the work to a sub-agent, in a separate thread of this process. */
    delegate: true,
    /** Write a program and run it in a sandbox, instead of calling the tools one by one. */
    code_mode: true,
    /**
     * May a program of Code Mode use the virtual file system?
     *
     * The VFS is `node:vfs` of Node.js: a file system in the memory with the whole shape
     * of `node:fs` — streams, дескрипторы, и загрузка модулей из неё. The module is
     * **experimental**, и Node.js даёт его только с флагом `--experimental-vfs`.
     *
     * The switch is off by default in the config, and **включён по умолчанию в
     * скриптах запуска** (`.sh`, `.cmd`, `.ps1`): там флаг уже стоит, и VFS работает.
     */
    code_mode_vfs: true,
    /** Ask the senior model of the house a question in the middle of the work. */
    ask_senior: true,
    /** Watch a video, animation or picture with the exceptional vision model. */
    review_media: true,
    /** Call the external `ai-decompose` CLI. */
    external_decompose: true,
    /** Call the external `ai-measure` CLI. */
    external_measure: true,
    /** Call the external `ai-image` CLI. */
    external_image: true,
    /** Ask the external `ai-memory` program about the memory of the project. */
    external_memory: true,
    /** Run ImageMagick on the pictures of the project. */
    image_magick: true,
    /** Call any CLI of the house with the flags of its own command line. */
    external_cli: true,
    /** Find an asset in the library of the house. */
    asset_search: true,
    /** Take an asset out of the library of the house. */
    asset_use: true,
  },

  // --- the library of the assets ---------------------------------------------
  /**
   * The library of the assets of the house: the graphics that are already made.
   *
   * The library is shared by every system, so it lives in the home of the user and not in
   * the project. The home of the library is `~/.ai-assets` unless the config or the
   * environment says otherwise.
   */
  assets: {
    /** The library answers at all. */
    enabled: true,
    /** The home of the library; null keeps `~/.ai-assets` (AI_ASSETS_HOME wins). */
    home: null,
    /** The tags of a new asset are named by the model, when the model sees the picture. */
    autoTags: false,
    /** The model that names the tags; null keeps the text model of the run. */
    tagModel: null,
    /** Where the bytes of a new asset go: 'blob' (the library keeps them) or 'external'. */
    store: 'blob',
  },

  // --- the stack the generator writes for ------------------------------------
  stack: {
    /** The framework the scaffold sets up. */
    frontendFramework: 'vanilla',
    /** The markup the generator writes. */
    markupLanguage: 'html',
    /** The stylesheet language the generator writes. */
    styleLanguage: 'scss',
    /** The script language the generator writes. */
    scriptLanguage: 'javascript',
    /** The icon set the iconifier pulls. */
    iconSet: 'auto',
    /**
     * The page has a state: a SPA, a PWA, a router, an application.
     *
     * Такая страница рисуется скриптом: без него на экране пусто. Стили такой страницы
     * пишутся по контракту архитектора, а скрипты состояния — по тому же контракту, и
     * ждать друг друга они не могут. `auto` — по виду задачи и по фреймворку: `app` и
     * `site` — страницы с состоянием, `landing` — нет.
     */
    stateful: 'auto',
  },

  // --- generation knobs ------------------------------------------------------
  agent: {
    /** How close the result must be to the reference: 0..100. */
    fidelity: 70,
    /** How far the result may go from the reference: 0..100. */
    creativity: 30,
    /** The web platform profile the result must run on. */
    platform: 'chromium',
    /** The kind of the task: landing | site | backend | app | component. */
    kind: 'app',
    /**
     * The policy of the confirmations before the run writes into the project:
     * ask (ask in a terminal, read without one), read (write nothing), write (the
     * files of the answers are written), all (the files and the commands).
     */
    approve: 'write',
    /**
     * How the files are taken out of the answers of the roles: off (nothing is
     * written, the files stay in the report), auto (the files are written when the
     * role gives them), always (the same as auto for this package).
     */
    extract: 'auto',
    /** Tool turns the planner may spend. */
    plannerMaxTurns: 12,
    /** Tool turns the architect may spend. */
    architectMaxTurns: 16,
    /** Tool turns one coding step may spend. */
    coderMaxTurns: 24,
  },

  // --- pace ------------------------------------------------------------------
  /**
   * The team pace: speed and quality are 0..100, mode auto follows those
   * numbers. The per-stage dials never move on their own.
   */
  pace: {
    mode: 'auto',
    speed: 50,
    quality: 50,
    codeQuality: 50,
    decorQuality: 50,
    architectQuality: 50,
    iconifierQuality: 50,
    reviewerQuality: 50,
    // Планка черновиков контракта. Она выше остальных: контракт — это основа, на
    // которой стоит вся работа, и ошибка в нём стоит дороже, чем ошибка в самой
    // работе. Пользователь может опустить её до общей планки качества.
    contractQuality: 75,
  },

  // --- stages -----------------------------------------------------------------
  // A stage may ask for a budget of its own: `timeoutMs` wins over `limits.stageTimeoutMs`.
  // The review with a repair asks for more time than the stages that write the files: it
  // reads every step, repairs what it finds and reads the repaired steps again.
  stages: {
    plan: { enabled: true, maxTurns: 12, timeoutMs: null },
    collect: { enabled: true, maxTurns: 8, timeoutMs: null },
    scan: { enabled: true, maxTurns: 10, timeoutMs: null },
    architect: { enabled: true, maxTurns: 16, timeoutMs: null },
    setup: { enabled: true, maxTurns: 8, timeoutMs: null },
    // Стадия письма: разметка, стили, код и движение. Работа длинная — она идёт по
    // всем шагам плана, что пишут файлы.
    write: { enabled: true, maxTurns: 24, timeoutMs: null },
    // Стадия графики: вырезки референса, векторные рисунки и их места. Рисунок
    // берёт время, а вырезка — это вызов модели картинок: стадия просит бюджет свой.
    graphics: { enabled: true, maxTurns: 16, timeoutMs: 30 * 60_000 },
    build: { enabled: true, maxTurns: 1, timeoutMs: null },
    // The stage of the sight looks at the page and asks the styler to fix it, and it does
    // that twice: it needs more time than the stages that write the files.
    sight: { enabled: true, maxTurns: 16, timeoutMs: 30 * 60_000 },
    // The vector graphics are drawn as text, and a drawing takes time: the editor draws one
    // graphic per step, but a step is still a long turn. The stage asks for a budget of its
    // own, and the run goes on even when the budget is over.
    iconify: { enabled: true, maxTurns: 8, timeoutMs: null },
    // The review judges every step of the plan, repairs what it finds and judges the
    // repaired steps again. That is more work than the stages that write the files, and
    // a repair that runs out of its budget dies with the findings still on the disk.
    review: { enabled: true, maxTurns: 4, repair: true, repairRounds: 2, checkStyles: true, timeoutMs: 30 * 60_000 },
    audit: { enabled: true, maxTurns: 8, timeoutMs: null },
    learn: { enabled: true, maxTurns: 8, timeoutMs: null },
  },

  /**
   * The adviser: the senior model, asked before the work of a step.
   *
   * The reviewer judges what is already on the disk. The adviser is asked **before** the
   * work: how this step is better done. The difference is the point — advice that comes
   * after the file is written is a review, and a review is already in the house.
   *
   * The adviser costs a turn of the senior model, and not every step is worth it. So the
   * config says which stages are advised, and which steps of them:
   *
   * ```js
   * advisor: {
   *   enabled: true,
   *   stages: ['write'],       // the stages whose steps are advised
   *   steps: [],               // the steps of them; empty means every step
   *   maxTurns: 2,             // how many turns the adviser may spend
   * }
   * ```
   *
   * A step is named by its id, its title or one of its files. An empty list of steps means
   * every step of the named stages.
   */
  advisor: {
    /** Is the adviser asked at all. */
    enabled: true,
    /** The stages whose steps are advised. */
    stages: ['write'],
    /** The steps of those stages that are advised. Empty means every step of the stage. */
    steps: [],
    /** How many turns the adviser may spend. It reads and answers: two is enough. */
    maxTurns: 2,
  },

  // --- browser ----------------------------------------------------------------
  /**
   * The browser of the run: the eyes of the stages.
   *
   * The styles of a page cannot be judged by the code that writes them. The run opens the page
   * of the project in a real browser, takes a screenshot of it and gives the picture to the
   * role that owns the styles, so it can see what it has written and compare it with the
   * reference of the design.
   *
   * The snapshot is taken by headless Chrome/Edge: it is read-only and it is on every desktop.
   * Ego Lite (`ego`) is the engine of the house with the window and the interaction; it is used
   * when it is asked for explicitly, because the ego lite hands the page to the session that is
   * already open and gives nothing back to a caller that waits for a snapshot.
   */
  browser: {
    /** `auto` takes the headless Chromium, `ego` demands the ego lite, `chrome` demands a Chromium. */
    engine: 'auto',
    /** The path of the browser, when the usual places do not hold it. */
    executable: null,
    /** The path of the `ego-browser` command used to record a page, when PATH does not hold it. */
    egoBrowser: null,
    /** How long one call of the browser may take, in milliseconds. */
    timeoutMs: 45_000,
    /** The frame of the picture of the page: the width and the height in pixels. */
    viewport: { width: 1440, height: 900 },
    /**
     * The live address of the page: `http://localhost:5173/` for the dev server of Vite.
     *
     * An empty address means that the run serves the project itself. A live address is
     * taken as it is: the styles there are the current ones, compiled by the bundler, so the
     * next picture shows the fix right away.
     */
    url: '',
    /**
     * Start the dev server of the project when the page is not served anywhere yet.
     *
     * `auto` starts it when the project has a `dev` script and nothing answers on the
     * address, `off` never starts it, `always` starts it every time.
     */
    devServer: 'auto',
    /** How long the run waits for the dev server to answer, in milliseconds. */
    devTimeoutMs: 60_000,
    /**
     * The stage of the styles takes a screenshot of the page and asks the styler to compare it
     * with the reference. `off` never shoots, `auto` shoots when the reference is there, `always`
     * shoots even without it.
     */
    stylingVision: 'auto',
    /** How many times the stage of the styles may look at the page and ask for a fix. */
    stylingVisionRounds: 2,
    /**
     * The comparison of the page with the reference of the design.
     *
     * `off` never compares, `auto` compares when the reference and ImageMagick are there,
     * `always` compares even without the reference.
     */
    compare: 'auto',
    /**
     * The PPI the house tries for the reference of the design.
     *
     * A picture of the design is a picture of a page, and a page is measured in CSS pixels
     * while the picture is measured in pixels of the picture: 1x, 1.5x, 2x and 3x are the
     * usual captures, and the house tries them one after another.
     */
    compareDprs: [1, 1.5, 2, 3],
    /**
     * Shoot the page at the width of the design, so the picture of the page and the picture of
     * the reference are the same size and are compared without a rescale.
     */
    compareAtDesignWidth: true,
    /**
     * The browser that answers: the Chrome DevTools MCP server of the house.
     *
     * `off` never starts it, `auto` starts it when the machine has Chrome and npm, `always`
     * starts it regardless. The server drives the real Chrome: the roles can take the
     * snapshot of the page, click, type, resize the window and run a script.
     */
    devtools: 'off',
    /** The package of the server: the version is pinned, so the run is the same every day. */
    devtoolsPackage: 'chrome-devtools-mcp@1.13.0',
    /** The command that starts the server. */
    devtoolsCommand: 'npx',
    /** The extra arguments of the server. */
    devtoolsArgs: [],
    /**
     * The tools of the server that the roles get.
     *
     * The list is short on purpose: every tool is a schema that travels with every request of
     * every turn. Empty means the list of the house.
     */
    devtoolsTools: [],
    /** How long one call of the server may take, in milliseconds. */
    devtoolsTimeoutMs: 120_000,
  },

  /** Where the artifacts of a run are written, relative to cwd. */
  output: {
    /** The house of the project: .ai/ by default. */
    dir: './.ai',
    /**
     * The working directory of a run: `.ai/tmp/` by default.
     *
     * The state of a run lives in the house and dies with the run: `.ai/tmp/<run id>/`.
     * The path may be moved away, but it is one path, and it is computed in one place —
     * `shared/house.js`.
     */
    work: './.ai/tmp',
    /** The assets of the house: the pictures, the decorations, the crops. */
    assets: './.ai/assets',
  },

  // --- контекст прогона -------------------------------------------------------
  /**
   * Контекст прогона: что он сделал, что решил и какие ответы уже получил.
   *
   * Контекст живёт в `<output.work>/<id>/context/` и умирает вместе с прогоном. Это главное
   * знание прогона: новый прогон начинается с чистой головы, а старый не мешает новому.
   * Постоянная память проекта — другое дело: здесь лежит то, что знает *этот* прогон.
   */
  context: {
    /** Держать контекст прогона. */
    enabled: true,
    /** Помнить ответы инструментов, чтобы не спрашивать одно и то же дважды. */
    cache: true,
    /** Какой длины может быть сводка контекста, в знаках. */
    maxBriefChars: 4000,
  },

  // --- карта прогона ----------------------------------------------------------
  /**
   * Карта прогона: указатель на файлы рабочего каталога с их строками и их символами.
   * Поиск и чтение файлов, которые карта знает, не ходят на диск.
   *
   * Карта живёт в `<output.work>/<id>/map.json` и умирает вместе с прогоном: новый прогон
   * строит новую карту, и от старой ничего не течёт в новую.
   */
  map: {
    /** Строить и держать карту прогона. */
    enabled: true,
    /** Насколько глубоко карта заходит в каталоги. */
    depth: 8,
    /** Сколько файлов карта держит. */
    maxFiles: 2000,
    /** Самый большой файл, который карта читает целиком; больший ищется на диске. */
    maxFileBytes: 32 * 1024,
    /** Больше строк одного файла карта не держит; длинный ищется на диске. */
    maxLines: 400,
  },

  // --- pictures -----------------------------------------------------------------
  /**
   * The crops of the reference that are pictures: the chess piece, the board, the badge.
   *
   * The sheet of the measurements names the crops of the elements and of the regions. A crop
   * is a rectangle of the reference: the page around it is still in the picture. The stage
   * `pictures` prepares the crops that are pictures with the sibling CLI `ai-image`, so the
   * roles get an asset instead of a screenshot.
   */
  pictures: {
    /** Prepare the crops with `ai-image`. */
    enabled: true,
    /** The kinds of the crops that are prepared. */
    kinds: ['image', 'illustration', 'artwork', 'photo', 'ornament'],
    /** The command of `ai-image`: background | alpha | trim | edit. */
    command: 'background',
    /** The command of a kind, when it differs from the command above. */
    commands: {},
    /** The prompt of the command `edit`, by kind. */
    prompts: {},
    /**
     * What the cut-out has to keep: the subject of the picture.
     *
     * `{name}` is the name of the item in the sheet of the measurements, `{use}` is its
     * use, `{kind}` is its kind. The words that name the kind of the cut (`artwork`,
     * `picture`, `region`) are dropped: they describe the crop, not the object.
     */
    subject: '{name}',
    /** The subject of a kind, when it differs from the subject above. */
    subjects: {},
    /** The mode of the alpha channel: auto | mask | contour | flat | key | off. */
    alphaMode: 'auto',
    /**
     * The model that prepares the pictures.
     *
     * `null` keeps the model of the configuration of `ai-image` — the seedream of ByteDance
     * by default. A name here is passed to the CLI as `--image-model`. It is the only model
     * asked unless `pictures.models` explicitly names additional candidates.
     */
    model: null,
    /**
     * The models that prepare the pictures, one after another.
     *
     * By default only the first picture model is used. Naming models opts in to trying the
     * model list and keeping the better cut-out.
     *
     * One model is a lottery: the cut-out of the seedream is tight most of the time and the
     * cut-out of the sunburst of OpenAI is smoother the other times. The house asks the
     * models of this list and keeps the better cut-out — a real one first, then the tighter
     * edge, then the background that is really gone. Every model on the list is a paid call
     * for every crop, so the list is short.
     */
    models: [],
    /**
     * The tier of the quality the picture models are asked for.
     *
     * The field is `quality` in the body of the request, and the models that take it are the
     * gpt-image family of OpenAI: `high` is the tier of the model itself, `xhigh` is the step
     * above it. The models that know no such field never see it.
     */
    quality: 'high',
    /** Where the prepared pictures land, relative to the project. */
    dir: 'assets/import',
    /**
     * The asset directory of the project: the final place of the pictures.
     *
     * The prepared cut-outs land in `pictures.dir`, and the stage of the assets puts them
     * under this directory, in the format the page loads.
     */
    assetsDir: 'assets',
    /** How many pictures one run prepares. */
    max: 6,
  },

  // --- inputs ------------------------------------------------------------------
  /**
   * The files a run may read as its input: the design direction, the sheet of
   * measurements, the palette and the tokens.
   *
   * Every path is a list of candidates: the first file that is there is the input of the
   * run. The root of the project comes first, and the directory of the measurer comes
   * second: the measurer writes its delivery into `measurements/`, and the run has to
   * find it there — otherwise it measures the same picture again.
   */
  inputs: {
    designMd: ['DESIGN.md', 'measurements/DESIGN.md'],
    measurements: ['measurements.json', 'measurements/measurements.json'],
    palette: ['palette.json', 'measurements/palette.json'],
    tokens: ['tokens.css', 'measurements/tokens.css'],
    /**
     * The files with the essence of the task: the notes the run reads before it starts.
     *
     * The paths are relative to the root of the project. The flag `--input` writes this
     * list for one run; the file may be given many times.
     */
    extra: [],
    /** Read the project instructions (AGENTS.md, CLAUDE.md). */
    projectInstructions: true,
    /**
     * The reference of the design: the screenshot the roles have to look at.
     *
     * `null` → the reference is found by the name: a file the task names, a file that says
     * that it is a reference (`landing`, `reference`, `screenshot`, `mockup`, `design`), or a
     * file of `.ai/refs/`. A path (or a list of paths) names the reference outright.
     */
    reference: null,
  },

  // --- instructions ------------------------------------------------------------
  /**
   * The instructions of the run: what every role has to know before it works.
   *
   *   The house has **stock instructions** — `default` — the texts the system gives on its
   *   own. They are the house's own voice: the way the result is built, the structure of
   *   the project, the rules that hold for every file of it. They are written in the code,
   *   and a project may replace them: `config.instructions.default` in the config file, or
   *   the flag `--brief` on the command line.
   *
   *   The instruction of the run is **one text with three parts**, and the parts stand in
   *   this order:
   *
   *   1. the **stock instruction** — what the house says;
   *   2. the **instruction of the project** — `AGENTS.md`, `CLAUDE.md` and the files of
   *      `.rules/`; the house of the project, not of the system;
   *   3. the **instruction of the operator** — `--brief`, and the files of `--input`.
   *
   *   The order is the order of the authority: the operator outranks the project, and the
   *   project outranks the house. But the operator does not **replace** the house
   *   instruction — he **adds** to it: the house instruction says how the work is done,
   *   and the operator says what this work is.
   *
   *   ```js
   *   instructions: {
   *     default: 'The stock instruction of the house.',
   *     brief: ['The instruction of the operator.', 'And another one.'],
   *   }
   *   ```
   *
   *   The placeholder `{{message}}` in any of the texts is replaced with the task of the
   *   run: one instruction serves many tasks.
   */
  instructions: {
    /**
     * The stock instructions of the house: the texts the system gives on its own.
     *
     * They are the house's own voice, and they are written in the code: the way the result
     * is built and the rules that hold for every file of the project. A project may
     * replace them — and then the house says nothing more.
     *
     * The list is a list on purpose: the house says several things, and each of them is a
     * separate text — the structure of the project is one, the rules of the craft are
     * another.
     *
     * **Пустой список — значит «стоковые инструкции дома».** Пустой список не значит
     * «никаких инструкций»: чтобы не было инструкций вовсе, есть `false`.
     */
    default: [],
    /**
     * The instruction of the operator: the flag `--brief` writes it here.
     *
     * It may be given many times, and every instruction is read by the roles before they
     * work. It does not replace the stock instruction — it is added to it.
     */
    brief: [],
  },

  // --- memory ------------------------------------------------------------------
  /**
   * The permanent memory of the CLI: the lessons of the runs, the summaries of the
   * files and the finished tasks. `dbFile` is null → <home>/memory.db.
   */
  memory: {
    /** The database of the memory: a path or null for the one of the home. */
    dbFile: null,
    /** The scope of the records: global or project. */
    scope: 'project',
    /** How many records go into the context of the roles. */
    limit: 40,
    /** Keep the summaries of the files. */
    files: true,
    /** Keep the finished tasks. */
    tasks: true,
    /**
     * The external program of the long-term memory: `ai-memory`.
     *
     * The roles ask the memory of the project before they decide: the decisions that were
     * already made, the rules of the project and the open questions. The program is asked
     * through its MCP server when one is connected, and through the program itself
     * otherwise.
     */
    program: { enabled: true, command: 'ai-memory', timeoutMs: 60_000 },
  },

  // --- components ---------------------------------------------------------------
  /**
   * The local component registry: a directory of sources and a SQLite index.
   * `dir` and `dbFile` are null → <home>/components and <home>/components.db.
   */
  components: {
    dir: null,
    dbFile: null,
    /** Where a component lands inside the target project. */
    vendorDir: 'vendor/components',
    /** Suggest the registry components in a generation brief. */
    autoReuse: true,
  },

  // --- the external CLIs ---------------------------------------------------------
  /**
   * The bridges to the sibling CLIs. Each one may be switched off; a bridge
   * that fails never breaks the run, it only empties its part of the context.
   *
   * `log` is the live log of the sibling CLI: its lines are shown while it works.
   * A bridge with `log: false` works in silence, and only its answer is read.
   */
  bridges: {
    decompose: { enabled: true, command: 'ai-decompose', timeoutMs: 10 * 60_000, log: true },
    measure: { enabled: true, command: 'ai-measure', timeoutMs: 10 * 60_000, log: true },
    image: { enabled: true, command: 'ai-image', timeoutMs: 10 * 60_000, log: true },
  },

  // --- roles ----------------------------------------------------------------
  /**
   * Per-role overrides. Model/effort resolution chain:
   * role -> roles.default -> top level. `instructions` are appended to the
   * role prompt; `tools` limits the tools of that role.
   */
  roles: {
    default: { model: null, effort: null, summary: null, maxEffort: null, context: null, temperature: null, maxOutputTokens: null, instructions: null, tools: null },
    scanner: {},
    planner: {},
    architect: {},
    advisor: {},
    director: {},
    coder: {},
    builder: {},
    markup: {},
    styler: {},
    animator: {},
    illustrator: {},
    iconifier: {},
    installer: {},
    editor: {},
    reviewer: {},
    auditor: {},
    learner: {},
  },

  /** Extra named roles merged into the role registry at load. */
  customRoles: {},

  // --- documentation ----------------------------------------------------------
  /**
   * The documentation of the roles: the standards that live in the package and the
   * addresses of the pages behind them.
   *
   * A name in `roles` may name a standard (the texts of `agent/docs`) or a source (an
   * address of `sources`). A name that is both gives the role the rules and the page:
   * `cssUnits` is the rules of the units and the draft that defines them.
   */
  documentation: {
    /**
     * The addresses of the pages: the built-in map, which the config may extend or
     * override with a source of its own.
     */
    sources: { ...DOCUMENTATION_SOURCES },
    roles: {
      planner: [
        'mdnCss', 'mdnJavaScript', 'ecma262', 'typescript', 'sass',
        'canIUse', 'cssTricks', 'chromeStatus',
      ],
      architect: [
        'cssNesting', 'cssSelectors', 'cssUI', 'cssScrollSnap', 'cssScrollbars', 'cssColors',
        'mdnCss', 'mdnJavaScript', 'ecma262', 'typescript', 'sass', 'canIUse',
        'cssTricks', 'chromeStatus', 'cssLogical', 'cssProperty', 'cssLayer',
        'cssConditional', 'cssAnchor', 'cssUnits', 'cssAnimation', 'cssShapes',
        'cssMotion', 'cssTransform', 'cssCascade', 'cssContain', 'cssImages',
        'cssMasking', 'cssFonts', 'eslint', 'stylelint', 'prettier', 'cssText',
        'phosphorIcons', 'lucideIcons', 'googleFonts', 'cssGrid', 'cssFlex'
      ],
      director: [
        'cssNesting', 'cssSelectors', 'cssUI', 'cssScrollSnap', 'cssScrollbars', 'cssColors',
        'mdnCss', 'mdnJavaScript', 'ecma262', 'typescript', 'sass', 'canIUse',
        'cssTricks', 'chromeStatus', 'cssLogical', 'cssProperty', 'cssLayer',
        'cssConditional', 'cssAnchor', 'cssUnits', 'cssAnimation', 'cssShapes',
        'cssMotion', 'cssTransform', 'cssCascade', 'cssContain', 'cssImages',
        'cssMasking', 'cssFonts', 'eslint', 'stylelint', 'prettier', 'cssText',
        'phosphorIcons', 'lucideIcons', 'googleFonts', 'cssGrid', 'cssFlex'
      ],
      coder: [
        'cssNesting', 'cssSelectors', 'cssUI', 'cssScrollSnap', 'cssScrollbars',
        'cssUnits', 'cssGrid', 'cssFlex', 'htmlSemantics', 'a11y', 'cssColors',
        'mdnCss', 'mdnJavaScript', 'ecma262', 'typescript', 'sass', 'canIUse',
        'cssTricks', 'chromeStatus', 'cssLogical', 'cssProperty', 'cssLayer',
        'cssConditional', 'cssAnchor', 'cssAnimation', 'cssShapes', 'cssMotion',
        'cssTransform', 'cssCascade', 'cssContain', 'cssImages', 'cssMasking',
        'cssFonts', 'eslint', 'stylelint', 'prettier', 'phosphorIcons',
        'lucideIcons', 'googleFonts', 'cssGrid', 'cssFlex', 'cssText'
      ],
      markup: [
        'htmlSemantics', 'a11y', 'svg',
        'mdnCss', 'phosphorIcons', 'lucideIcons',
      ],
      styler: [
        'cssNesting', 'cssSelectors', 'cssUI', 'cssScrollSnap', 'cssScrollbars',
        'cssUnits', 'cssShapes', 'cssGrid', 'cssFlex', 'cssFonts', 'cssColors', 'wcagColors',
        'mdnCss', 'sass', 'canIUse', 'cssLogical', 'cssProperty', 'cssLayer', 'cssColors',
        'cssConditional', 'cssAnchor', 'cssAnimation', 'cssMotion', 'cssTransform',
        'cssCascade', 'cssContain', 'cssImages', 'cssMasking', 'stylelint',
        'prettier', 'googleFonts', 'cssGrid', 'cssFlex', 'cssText'
      ],
      iconifier: ['phosphorIcons', 'lucideIcons', 'googleFonts'],
      editor: ['svg', 'mdnCss', 'phosphorIcons', 'lucideIcons'],
      // Роль, которая пишет всё. Гайды приходят к ней по назначению работы, а не
      // лежат в промпте заранее: список здесь — запасной, на случай, когда
      // назначение не названо.
      builder: [
        'htmlSemantics', 'a11y', 'cssColors', 'cssUnits', 'cssGrid', 'cssFlex',
        'cssMotion', 'cssFonts', 'cssShapes', 'svg', 'phosphorIcons', 'lucideIcons',
      ],
      animator: [
        'cssAnimation', 'cssMotion', 'cssTransform', 'cssNesting', 'cssSelectors',
        'cssColors', 'mdnCss',
      ],
      illustrator: ['cssImages', 'mdnCss', 'phosphorIcons', 'lucideIcons'],
      reviewer: ['mdnCss', 'cssTricks'],
      auditor: ['mdnCss'],
    },
  },

  // --- MCP ------------------------------------------------------------------
  /**
   * External tool servers. Each entry is either `{ name, url }` for an HTTP
   * server or `{ name, command, args }` for a server started over stdio.
   */
  mcp: { servers: [] },

  /** Output root for role skills (read-only skill packs per role). */
  skills: { dir: null },
};

/** Allowed fields of one `roles.<name>` entry (null = inherited). */
export const ROLE_FIELDS = Object.freeze([
  'model', 'effort', 'summary', 'maxEffort', 'context', 'temperature',
  'maxOutputTokens', 'instructions', 'tools',
]);

export function cloneDefaults() {
  return structuredClone(defaults);
}

/**
 * Starter file written to ~/.ai-webdev/config.json on first run: only the
 * fields a user is expected to edit; everything else stays on the defaults.
 */
export function defaultConfigText() {
  const starter = {
    model: defaults.model,
    reasoning: { effort: 'high', summary: 'auto' },
    backends: structuredClone(defaults.backends),
    stack: structuredClone(defaults.stack),
    browser: {
      engine: defaults.browser.engine,
      viewport: structuredClone(defaults.browser.viewport),
      stylingVision: defaults.browser.stylingVision,
    },
    agent: { fidelity: defaults.agent.fidelity, creativity: defaults.agent.creativity, platform: defaults.agent.platform },
    pace: { mode: defaults.pace.mode, speed: defaults.pace.speed, quality: defaults.pace.quality },
    house: { models: structuredClone(defaults.house.models), ranks: structuredClone(defaults.house.ranks) },
    modelFamilies: structuredClone(defaults.modelFamilies),
    modelGroups: structuredClone(defaults.modelGroups),
    stages: Object.fromEntries(ENUMS.stages.map((stage) => [stage, { enabled: true }])),
    bridges: {
      decompose: { enabled: defaults.bridges.decompose.enabled, log: defaults.bridges.decompose.log },
      measure: { enabled: defaults.bridges.measure.enabled, log: defaults.bridges.measure.log },
      image: { enabled: defaults.bridges.image.enabled, log: defaults.bridges.image.log },
    },
  };
  return `${JSON.stringify(starter, null, 2)}\n`;
}
