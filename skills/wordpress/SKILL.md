---
name: wordpress
description: This skill should be used when the work touches WordPress — a theme, a plugin, a block, or the core of a site. It routes the repository to the right workflow, names the official WordPress agent-skills and how to install them, and carries the standards that every file of WordPress has to follow: the guard, the escaping, the hooks, the capabilities and the text domain.
---

# WordPress

WordPress is not a framework you write against — it is a runtime you write **inside**. The
code is loaded by a WordPress that somebody else installed, it calls the API of that
WordPress, and it has to live with every WordPress it meets.

Read this pack before the first file of PHP. The craft of the file itself — the guard, the
escaping, the hooks, the capabilities, the check of the parser — comes at the write gate.

## Route: what kind of project is this?

Look at the files before you write anything, and route by what is there:

| What is on the disk | What it is | Where to go |
|---|---|---|
| `style.css` with a `Theme Name:` header, `functions.php`, `templates/`, `parts/` | a **theme** | the workflow of the theme: `theme.json`, the templates, the setup |
| a PHP file with a `Plugin Name:` header | a **plugin** | the workflow of the plugin: the hooks, the settings, the uninstall |
| `block.json` | a **block plugin** | the workflow of the block: the attributes, the editor script, the render, the deprecations |
| `wp-includes/version.php`, `wp-load.php` | the **core** of a site | do not touch the core; change the theme or the plugin instead |
| `wp-content/themes/<name>/` | the themes of a site | the workflow of the theme, per theme |
| `wp-content/plugins/<name>/` | the plugins of a site | the workflow of the plugin, per plugin |

A site directory is not a project to build: it is a place where things are installed. The
work goes into a theme or into a plugin, and the site loads them.

## The official skills

The official WordPress agent-skills are the deep reference: the blocks, the themes, the
plugins, the REST API, the Interactivity API, the Abilities API, WP-CLI, the performance,
PHPStan, the Playground and the `wp-env`. They are not in this package — they are
installed into the project:

```sh
npx skills add WordPress/agent-skills --skill wp-plugin-development
npx skills add WordPress/agent-skills --skill wp-block-development wp-block-themes
npx skills add WordPress/agent-skills --list
```

Install them into the project when the task is deep: a block with deprecations, a theme with
`theme.json`, a REST route, a permission model. Read the installed pack with the
`read_skill` tool before the work — it carries the procedures and the checklists that this
pack only points at.

## The standards that hold for every file

### The guard

Every file of PHP opens with a guard, and the guard is the first thing in the file:

```php
if ( ! defined( 'ABSPATH' ) ) {   // a theme
	exit;
}
```

```php
if ( ! defined( 'WPINC' ) ) {     // a plugin
	exit;
}
```

A file that WordPress may load from the outside is a file that anyone may call.

### The escaping

The output is escaped, every time:

| The value goes into | The function |
|---|---|
| the text of the page | `esc_html()` |
| an attribute | `esc_attr()` |
| a link | `esc_url()` |
| a script | `esc_js()` |
| the rich text of a post | `wp_kses_post()` |

The input is sanitized, and that is a different thing: `sanitize_text_field()`,
`sanitize_email()`, `absint()` on the way **in**; the escape on the way **out**. A value
that is only sanitized is still a hole.

### The query is prepared

```php
$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d", $id ) );
```

A value that comes from the user never goes into a query as it is, not even when it looks
like a number.

### The hooks are the API

`add_action()`, `add_filter()`, `do_action()`, `apply_filters()`. A plugin never calls the
function of another plugin: it hooks itself and lets the other one answer. The hooks of the
core are the ones that are documented; the hooks of the core that are not documented do not
exist.

### The capability and the nonce

```php
if ( ! current_user_can( 'manage_options' ) ) {
	return;
}
```

A form that does something carries a nonce: `wp_nonce_field()` in the form, and
`wp_verify_nonce()` or `check_admin_referer()` on the answer. A form that does something
without a nonce is a form that anyone may submit.

### The names and the text domain

Every function, class, constant, option, meta key and route begins with the prefix of the
project — the slug with the underscores. Two plugins live in one WordPress, and a name
without a prefix belongs to both of them.

Every string that a reader sees is translatable: `__()`, `_e()`, `esc_html__()`,
`esc_attr__()`, with the text domain of the project as the second argument.

## The theme

- `style.css` carries the header WordPress reads: `Theme Name`, `Version`,
  `Requires at least`, `Requires PHP`, `License`, `Text Domain`, `Tags`. A key that is
  missing is a theme WordPress cannot describe.
- `theme.json` is where the design lives: the palette, the type, the spacing. The rules of
  the stylesheet use those names. `theme.json` version 3 is the current one.
- `functions.php` is the setup: the supports, the menus, the widgets, the scripts. The
  scripts are loaded with `wp_enqueue_script()`, never with a `<script>` tag in the markup.
- The templates are the ones WordPress calls: `index.php`, `header.php`, `footer.php`,
  `page.php`, `single.php`, `404.php`, `search.php`, `archive.php`, `comments.php`. The
  names are the contract; a template with another name is never called.
- A block theme adds `templates/` and `parts/` — the templates of the block editor — and the
  `template.html` of the whole site.

## The plugin

- One file loads the rest: the header, the constants, the `require_once` of the files of
  `includes/`. The paths of the `require` are built from `__DIR__` — a path that depends on
  the working directory breaks on another host.
- The classes live in their own files, one class in one file, named after the class, and
  they are namespaced.
- `uninstall.php` is a file of its own. It removes what the plugin has stored, and only
  that.
- The activation and the deactivation are hooks of WordPress. The deactivation is not the
  uninstall: the data stays.

## The block

- `block.json` is the contract: the name, the title, the attributes, the supports, the
  scripts and the render. `apiVersion` 3 is the current one.
- The editor script is JavaScript with `@wordpress/scripts`; the render is PHP on the
  server. The data is read there and the markup is escaped there.
- The saved markup is the contract with the posts that carry the block. A change of it
  needs a **deprecation**, and the deprecation is a separate file in `deprecated/`.
- The attributes are declared in `block.json` and nowhere else.

## The tools

- `php -l <file>` parses a file of PHP and says nothing when the file is good. Never judge
  the syntax of PHP by reading it.
- `wp-env` runs a WordPress locally: `wp-env start`, `wp-env run cli wp ...`.
- `wp` is WP-CLI: the plugins, the themes, the users, the database, the search-replace.
- `phpcs` with the standards of WordPress is the linter: `phpcs --standard=WordPress`.
- `phpstan` with the extension of WordPress is the analyser.

## The live WordPress

The agent can work against a **live** WordPress through MCP: the local site in the browser
through the Playground, and the remote site through the proxy of Automattic. The
configurations — the local, the remote and the site on this machine — are in
`references/mcp.md`. Read it before the first call of an MCP tool.

## What not to do

- Do not edit the core of WordPress. The core is updated by the update of WordPress, and
  the change is lost.
- Do not write the markup of a page as one string of HTML: the templates, the blocks and
  the escaping of the API are the way.
- Do not put a secret into the code: the constants of `wp-config.php` and the API of the
  settings.
- Do not trust the data of a request: it is sanitized on the way in and escaped on the way
  out, and the second is not optional.
