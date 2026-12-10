/**
 * Allowed values and shared literals of the configuration system.
 *
 * These enums are the contract between the parser, the validator and the
 * stages: a config value outside them is a user error and fails the load.
 *
 * @ai.hint legacy-0.2
 */

export const KiB = 1024;
export const MiB = 1024 * KiB;

/**
 * Минимальный лимит хода, в миллисекундах.
 *
 * Таймаут хода — это тишина сокета: модель думает и молчит, и молчание считается
 * зависанием. Старшая модель семейства (`gpt-6.2-sol`) думает над таблицей стилей
 * минутами, не выдав ни байта, — и ход умирал на середине: файл не был дописан, шаг
 * падал, и прогон терял работу.
 *
 * Тишина — это не зависание: зависание — это молчание при работающем прогоне. Хост,
 * который думает, отвечает потоком, и поток идёт: пока идут байты, таймаут молчит.
 *
 * **Прогон, стадия шага и советник считают одно и то же.** Раньше прогон давал ходу
 * минуту, а стадия шага — десять: побеждал больший, и лимит прогона был мёртвым
 * числом.
 */
export const MIN_TURN_TIMEOUT_MS = 600_000;

/** Env prefix of this CLI (the monolith uses AI_*, ours is namespaced). */
export const ENV_PREFIX = 'AI_WEBDEV_';

export const ENUMS = Object.freeze({
  reasoningEfforts: Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']),
  reasoningSummaries: Object.freeze(['auto', 'concise', 'detailed']),
  reasoningModes: Object.freeze(['off', 'priority']),
  /** Word context levels; resolved to bytes by the model profile at load time. */
  contextLevels: Object.freeze({ small: 16 * KiB, normal: 96 * KiB, large: 512 * KiB, max: 8 * MiB }),
  contextWords: Object.freeze(['auto', 'small', 'normal', 'large', 'max']),
  /** Backend entries may declare which API routes the host serves. */
  backendRoutes: Object.freeze(['responses', 'chat']),
  /** Pipeline stages in execution order. */
  stages: Object.freeze([
    'collect', 'scan', 'plan', 'architect', 'setup',
    // Стадия графики одна: вырезки, вектор и раскладка делает роль `artist`.
    'graphics',
    // Стадия письма одна: разметка, стили, код и движение пишет роль `builder`.
    'write',
    'iconify', 'build', 'sight',
    'review', 'audit', 'learn',
  ]),
  /** The scopes of the records of the memory. */
  memoryScopes: Object.freeze(['global', 'project']),
  /** The markup the generator may write. */
  markupLanguages: Object.freeze(['html', 'jsx', 'tsx', 'vue', 'svelte']),
  /** The stylesheet language the generator may write. */
  styleLanguages: Object.freeze(['css', 'scss', 'less']),
  /** The script language the generator may write. */
  scriptLanguages: Object.freeze(['javascript', 'typescript']),
  /** The frameworks the scaffold may set up. */
  frontendFrameworks: Object.freeze(['vanilla', 'react', 'vue', 'svelte', 'next', 'astro', 'vite', 'lure', 'ssre']),
  /** The icon sets the iconifier may pull. */
  iconSets: Object.freeze(['auto', 'phosphor', 'lucide']),
  /** The external CLIs this package may call. */
  bridges: Object.freeze(['decompose', 'measure', 'image']),
  /** How the pace dials move. */
  paceModes: Object.freeze(['auto', 'speed', 'quality']),
  /** The kinds of a generation task. */
  generationKinds: Object.freeze([
    'landing', 'site', 'backend', 'app', 'component',
    // WordPress: a theme, a plugin and a plugin of a block.
    'wordpress-theme', 'wordpress-plugin', 'wordpress-block',
  ]),
  /** The policy of the confirmations before the run writes into the project. */
  approvalLevels: Object.freeze(['ask', 'read', 'write', 'all']),
  /** How the files are taken out of the answers of the roles. */
  extractModes: Object.freeze(['off', 'auto', 'always']),
  /** The documentation sources a role may be given. */
  documentationSources: Object.freeze([
    'cssUnits', 'cssShapes', 'cssGrid', 'cssFlex', 'cssFonts', 'cssColors',
    'cssMotion', 'svg', 'htmlSemantics', 'a11y', 'wcagColors',
    'phosphorIcons', 'lucideIcons', 'googleFonts', 'wordpress',
  ]),
});

/** The roles that always exist; user roles are validated against the schema only. */
export const BUILTIN_ROLE_NAMES = Object.freeze([
  'scanner', 'planner', 'architect', 'advisor', 'director', 'coder', 'markup',
  'styler', 'animator', 'illustrator', 'iconifier', 'installer', 'editor',
  'reviewer', 'auditor', 'learner',
]);

/** Alias spellings accepted in backend `supports` maps. */
export const SUPPORT_ALIASES = Object.freeze({
  responseapi: 'responses', responses: 'responses',
  chatapi: 'chat', chat: 'chat', chatcompletions: 'chat', completions: 'chat',
});

/** RFC 7230 token characters for header names in backend entries. */
export const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
