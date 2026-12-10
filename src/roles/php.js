/**
 * @file src/roles/php.js
 * @module roles/php
 * @purpose The craft of a file of PHP: the language, the API of WordPress and the check.
 *
 *   The craft comes at the write gate, right before the file is written — the same way the
 *   rules of the styles come to the styler and the rules of the markup come to the
 *   markup. A rule of PHP in the middle of the reading of the project is a rule the model
 *   does not need yet, and one it forgets by the time it writes.
 *
 *   The text is about **the file**: the language, the API of WordPress that the file calls,
 *   and the check that says whether the file is good. The rules of the project — the names
 *   of the templates, the tokens of the theme, the contract of the block — are the rules of
 *   the brief, and they stand in the prompt of the run.
 *
 * @depends none
 * @usedBy roles/chunks
 * @exports PHP_RULES, PHP_TOOL_RULES
 * @ai.tags roles, php, wordpress
 * @ai.hint pure
 * @changed 2026-12-10 Ремесло PHP и WordPress: стражи, экранирование, хуки, права.
 */

/**
 * The craft of a file of PHP.
 * @type {string}
 * @exports
 * @ai.hint pure
 */
export const PHP_RULES = `#### The rules of a file of PHP
- **The file opens with PHP and never closes it.** \`<?php\` at the top, and no \`?>\` at the
  end: the closing tag is what lets the whitespace after it leak into the output.
- **The guard is the first thing.** A file of a theme opens with
  \`if ( ! defined( 'ABSPATH' ) ) { exit; }\`, a file of a plugin with
  \`if ( ! defined( 'WPINC' ) ) { exit; }\`. A file that WordPress may load from the outside
  is a file that anyone may call.
- **The output is escaped, every time.** \`esc_html()\` for the text, \`esc_attr()\` for an
  attribute, \`esc_url()\` for a link, \`esc_js()\` for a script, \`wp_kses_post()\` for the
  rich text. A value that reaches the page without an escape is a hole, and the hole is the
  defect — not the style.
- **The input is sanitized, and it is not the same thing as the escape.** The input is
  cleaned on the way in (\`sanitize_text_field()\`, \`sanitize_email()\`, \`absint()\`), the
  output is escaped on the way out. A value that is only sanitized is still a hole.
- **The query is prepared.** \`$wpdb->prepare( '... %s ...', $value )\` — a value that comes
  from the user never goes into a query as it is, not even when it looks like a number.
- **The hooks are the API.** \`add_action()\`, \`add_filter()\`, \`do_action()\`, \`apply_filters()\`.
  A plugin never calls the function of another plugin: it hooks itself and lets the other
  one answer.
- **The capability is checked and the form is protected.** \`current_user_can()\` before the
  action, \`wp_nonce_field()\` in the form and \`wp_verify_nonce()\` (or
  \`check_admin_referer()\`) on the answer. A form that does something without a nonce is a
  form that anyone may submit.
- **The strings are translatable.** \`__()\`, \`_e()\`, \`esc_html__()\`, \`esc_attr__()\` — with
  the text domain of the project as the second argument. A string written as it is is a
  string that cannot be translated.
- **The names of the project begin with its prefix.** The functions, the classes, the
  constants, the options, the meta keys and the REST routes. Two plugins live in one
  WordPress, and a name without a prefix belongs to both of them.
- **The classes live in their own files, one class in one file**, named after the class, and
  the namespace of the project is on them. The file that loads them uses \`require_once\`, and
  the paths of the \`require\` are built from \`__DIR__\` — a path that depends on the working
  directory breaks on another host.
- **The style is the style of WordPress.** The indentation is a tab, the spaces stand inside
  the parentheses, the functions are \`snake_case\`, the classes are \`Class_Name\`, and the
  comparisons and the concatenations are spaced the way the coding standards of WordPress
  space them.
- **The check is done by the machine.** \`php -l\` parses the file and says nothing when the
  file is good. Never judge the syntax of PHP by reading it — read what the parser says
  about your own file and fix that.`;

export const PHP_TOOL_RULES = `- The platform of today comes before the habit of yesterday: look the guides up with the
  \`web_guidance\` tool before you write a form, a table or a dialog, and follow what they say.
- Give the program its arguments: \`run_command\` takes the program and the arguments as a JSON array.
  A program without its arguments waits for the input and brings nothing back.
- The check of a file of PHP is \`php -l <file>\`: it parses the file and says nothing when the file is good.
  Run it on the files of your step, and read what it says about them.
- **Never count the lines of a file yourself.** The number of the line comes from \`find_line\`: it finds
  the place and tells you the number. The same holds for the code you need as it is: take it with
  \`copy_code\`, which finds the declaration by its name and gives you its text, byte for byte.`;
