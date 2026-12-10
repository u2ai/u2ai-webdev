/**
 * @file src/generate/wordpress.js
 * @module generate/wordpress
 * @purpose The scaffold of WordPress: a theme, a plugin and a block plugin.
 *
 *   WordPress is not a website builder. A theme is a set of PHP templates that WordPress
 *   calls, and a plugin is a set of hooks that WordPress fires. The three kinds of this
 *   module are the three things the house can build:
 *
 *   - `wordpress-theme` — the templates of a theme and the design tokens of `theme.json`;
 *   - `wordpress-plugin` — the hooks of a plugin, with the header WordPress reads;
 *   - `wordpress-block` — a block plugin: `block.json`, the editor script and the render.
 *
 *   The scaffold writes the **frame**, not the work: the header of the theme, the entry of
 *   the plugin, the templates WordPress expects to find. The roles of the writing extend
 *   them. The frame is what makes the rest possible: a theme without `style.css` and its
 *   header is not a theme, and a plugin without its header is never loaded.
 *
 *   The guidance of the house stands inside the files, the way it stands in the skeleton of
 *   a web project: a rule about escaping is worth much more in the file it concerns than in
 *   a prompt the model read once and forgot.
 *
 *   **The tokens of the design land in `theme.json`.** The house reads the palette and the
 *   type scale of `DESIGN.md` and of the references, and a theme has exactly one place to
 *   put them: the `theme.json` of the block theme. The colours of the theme are therefore
 *   the colours of the design and not a second set of hexes.
 *
 * @depends generate/skeleton
 * @usedBy generate/scaffold, generate/brief
 * @exports WORDPRESS_KINDS, isWordPressKind, wordpressSlug, wordpressFiles,
 *          wordpressScaffoldFiles, wordpressStackText, wordpressRules
 * @ai.tags generate, wordpress, scaffold
 * @ai.hint pure
 * @changed 2026-12-10 Виды WordPress: тема, плагин и плагин блока.
 */

import { HOUSE_MARK } from './skeleton.js';

/** The kinds of WordPress the house builds. */
export const WORDPRESS_KINDS = Object.freeze(['wordpress-theme', 'wordpress-plugin', 'wordpress-block']);

/**
 * The versions the scaffold of WordPress pins.
 *
 * The versions of the tools of the quality are pinned to a known-good range, so the install
 * of a project is repeatable: a version of `*` is not a version, npm takes the newest one
 * of the registry, and the newest one changes under the feet of the project.
 * @type {Readonly<Record<string, string>>}
 * @exports
 * @ai.hint pure
 */
export const WORDPRESS_VERSIONS = Object.freeze({
    '@wordpress/scripts': '^30.0.0',
    phpcompatibility: '^2.1',
    phpstan: '^1.11',
    'php_codesniffer': '^3.9',
    'phpstan-wordpress': '^1.3',
    wpcs: '^3.1',
});

/**
 * Is this kind a kind of WordPress?
 * @param {string|null} kind
 * @returns {boolean}
 * @exports
 * @ai.hint pure
 */
export function isWordPressKind(kind) {
    return WORDPRESS_KINDS.includes(String(kind ?? '').trim().toLowerCase());
}

/**
 * The slug of a WordPress project: the name the directories, the domains and the text
 * domains carry.
 *
 * The slug is the name of the project in the form WordPress understands: lower case, words
 * joined by a dash, nothing else. It is the name of the directory of a theme, the prefix of
 * the text domain and the prefix of the functions of a plugin — so it has to be stable.
 * @param {string} name
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function wordpressSlug(name) {
    const slug = String(name ?? '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || 'wordpress-project';
}

/**
 * The prefix of the names of PHP: the functions, the classes and the constants.
 *
 * The prefix of a plugin is the slug with the underscores: WordPress names the functions of
 * a plugin this way for years, and the prefix is what keeps two plugins apart.
 * @param {string} slug
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function phpPrefix(slug) {
    return String(slug ?? '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'wp_project';
}

/**
 * The name of the project as it is shown: the title case of the slug.
 * @param {string} slug
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function displayName(slug) {
    return String(slug ?? '')
        .split('-')
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

/**
 * The files of a kind of WordPress: the frame, without the content.
 * @param {string|null} kind
 * @param {{ slug?: string }} [options]
 * @returns {string[]}
 * @exports
 * @ai.hint pure
 */
export function wordpressFiles(kind, { slug = 'wordpress-project' } = {}) {
    const key = String(kind ?? '').trim().toLowerCase();
    if (key === 'wordpress-theme') {
        return [
            'style.css',
            'functions.php',
            'index.php',
            'header.php',
            'footer.php',
            'page.php',
            'single.php',
            '404.php',
            'theme.json',
            'readme.txt',
            'composer.json',
        ];
    }
    if (key === 'wordpress-plugin') {
        return [
            `${slug}.php`,
            'uninstall.php',
            'readme.txt',
            'composer.json',
        ];
    }
    if (key === 'wordpress-block') {
        return [
            'block.json',
            'src/index.js',
            'src/block/edit.js',
            'src/block/save.js',
            'src/block/render.php',
            'package.json',
            'readme.txt',
        ];
    }
    return [];
}

/**
 * The header of a theme: the comment WordPress reads to know the theme.
 * @param {{ slug: string, title: string }} request
 * @returns {string}
 * @ai.hint pure
 */
function themeHeader({ slug, title }) {
    return `/*
Theme Name: ${title}
Theme URI: https://example.com/${slug}
Author: U2AI
Author URI: https://u2re.space
Description: The theme ${title}.
Version: 0.1.0
Requires at least: 6.7
Tested up to: 6.7
Requires PHP: 7.4
License: GNU General Public License v2 or later
License URI: http://www.gnu.org/licenses/gpl-2.0.html
Text Domain: ${slug}
Tags: custom-colors, custom-logo, custom-menu, featured-images, translation-ready

${title} is distributed under the terms of the GNU GPL v2 or later.

${HOUSE_MARK} the header above is the contract with WordPress: the keys of it are read from this
comment, and a key that is missing is a theme WordPress cannot describe. Do not rename the keys
and do not take the header out of the file.
*/`;
}

/**
 * The header of a plugin: the comment WordPress reads to load the plugin.
 * @param {{ slug: string, title: string }} request
 * @returns {string}
 * @ai.hint pure
 */
function pluginHeader({ slug, title }) {
    return `<?php
/**
 * Plugin Name:       ${title}
 * Plugin URI:        https://example.com/${slug}
 * Description:       The plugin ${title}.
 * Version:           0.1.0
 * Requires at least: 6.7
 * Requires PHP:      7.4
 * Author:            U2AI
 * Author URI:        https://u2re.space
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       ${slug}
 * Domain Path:       /languages
 *
 * @package ${slug}
 */

if ( ! defined( 'WPINC' ) ) {
	exit;
}

${HOUSE_MARK} this is the file WordPress loads. The header above is the contract with
WordPress: the keys of it are read from this comment, and a key that is missing is a plugin
WordPress cannot describe. The guard below stops the file from running outside of WordPress.

The name of every function, class and constant of the plugin begins with the prefix
\`${phpPrefix(slug).toUpperCase()}_\`: two plugins may live in one WordPress, and a name
without a prefix belongs to both of them.
*/`;
}

/**
 * The `composer.json` of a theme or a plugin: the tools of the quality, not the runtime.
 *
 * WordPress loads PHP; the composer of a theme carries the tools that check it. The
 * dependencies of the runtime are not here: WordPress is the runtime.
 * @param {{ slug: string, title: string, type: string }} request
 * @returns {string}
 * @ai.hint pure
 */
function composerManifest({ slug, title, type }) {
    const manifest = {
        name: `u2ai/${slug}`,
        description: `${title} — a WordPress ${type}.`,
        type: `wordpress-${type}`,
        license: 'GPL-2.0-or-later',
        require: { php: '>=7.4' },
        'require-dev': {
            'phpcompatibility/phpcompatibility-wp': WORDPRESS_VERSIONS.phpcompatibility,
            phpstan: WORDPRESS_VERSIONS.phpstan,
            'squizlabs/php_codesniffer': WORDPRESS_VERSIONS.php_codesniffer,
            'szepeviktor/phpstan-wordpress': WORDPRESS_VERSIONS['phpstan-wordpress'],
            'wp-coding-standards/wpcs': WORDPRESS_VERSIONS.wpcs,
        },
        config: {
            'allow-plugins': { 'dealerdirect/phpcodesniffer-composer-installer': true },
        },
        scripts: {
            lint: 'phpcs',
            phpstan: 'phpstan analyse',
        },
    };
    return `${JSON.stringify(manifest, null, 4)}\n`;
}

/**
 * The `theme.json` of a theme: the design tokens of the block theme.
 *
 * The palette comes from the tokens of the run: the colours of `DESIGN.md` and of the
 * references land here, and the theme has one place to keep them.
 * @param {{ slug: string, tokens?: object[] }} request
 * @returns {string}
 * @ai.hint pure
 */
function themeJson({ tokens = [] }) {
    const palette = [];
    for (const token of Array.isArray(tokens) ? tokens : []) {
        const name = String(token?.name ?? '').trim();
        const value = String(token?.value ?? '').trim();
        if (!name || !value) continue;
        palette.push({ slug: name.replace(/^--/, ''), color: value, name });
    }
    const theme = {
        $schema: 'https://schemas.wp.org/wp/6.7/theme.json',
        version: 3,
        settings: {
            appearanceTools: true,
            useRootPaddingAwareAlignments: true,
            layout: { contentSize: '720px', wideSize: '1200px' },
            color: {
                custom: true,
                defaultPalette: false,
                defaultGradients: false,
                palette,
            },
            spacing: {
                units: ['px', 'em', 'rem', '%', 'vw'],
                defaultSpacingSizes: false,
            },
            typography: { fluid: true },
        },
        styles: {
            color: { background: '#ffffff', text: '#1a1a1a' },
            typography: { fontSize: '1rem', lineHeight: '1.6' },
            elements: {
                link: { color: { text: '#0b5fff' } },
                heading: { typography: { fontWeight: '600' } },
            },
        },
    };
    return `${JSON.stringify(theme, null, 4)}\n`;
}

/**
 * The `readme.txt` of a theme or a plugin: the readme of the directory of WordPress.
 * @param {{ slug: string, title: string, kind: string }} request
 * @returns {string}
 * @ai.hint pure
 */
function readme({ title, kind }) {
    return `=== ${title} ===
Contributors: u2ai
Tags: 
Requires at least: 6.7
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

The ${kind} ${title}.

== Description ==

${title} is a WordPress ${kind}. It uses the modern APIs of WordPress and follows the coding
standards of the project directory.

== Installation ==

1. Upload the folder of the ${kind} to \`/wp-content/${kind === 'theme' ? 'themes' : 'plugins'}/\`.
2. Activate it in the admin of WordPress.

== Frequently Asked Questions ==

= Where do the translations come from? =

The text domain is \`${title.toLowerCase().replace(/\s+/g, '-')}\`. The translations live in
\`/languages\`.

== Changelog ==

= 0.1.0 =
* The first release.
`;
}

/**
 * The `block.json` of a block: the contract between the editor and the render.
 * @param {{ slug: string, title: string }} request
 * @returns {string}
 * @ai.hint pure
 */
function blockJson({ slug, title }) {
    const block = {
        $schema: 'https://schemas.wp.org/trunk/block.json',
        apiVersion: 3,
        name: `${slug}/${slug}`,
        version: '0.1.0',
        title,
        category: 'widgets',
        icon: 'screenoptions',
        description: `The block ${title}.`,
        textdomain: slug,
        attributes: {
            title: { type: 'string', default: '' },
        },
        supports: {
            align: ['wide', 'full'],
            html: false,
        },
        editorScript: 'file:./build/index.js',
        editorStyle: 'file:./build/index.css',
        render: 'file:./src/block/render.php',
        style: 'file:./build/style-index.css',
    };
    return `${JSON.stringify(block, null, 4)}\n`;
}

/**
 * The scaffold of WordPress: the files and their content.
 *
 * The content is the frame: the headers WordPress reads, the entry of the plugin, the
 * templates it calls, the `theme.json` of the design. The roles of the writing fill it.
 *
 * @param {{ kind: string, name?: string, slug?: string, tokens?: object[] }} request
 * @returns {Record<string, string>}
 * @exports
 * @ai.hint pure
 */
export function wordpressScaffoldFiles({ kind, name = '', slug = '', tokens = [] } = {}) {
    const key = String(kind ?? '').trim().toLowerCase();
    const projectSlug = slug || wordpressSlug(name || 'wordpress-project');
    const title = displayName(projectSlug);
    const prefix = phpPrefix(projectSlug);
    const files = {};

    if (key === 'wordpress-theme') {
        files['style.css'] = `${themeHeader({ slug: projectSlug, title })}\n\n${HOUSE_MARK} the tokens of the design live in theme.json — the colours, the type and the spacing of the
theme are named there and nowhere else. The rules of this file use those names.
`;
        files['functions.php'] = `<?php
/**
 * The functions and the setup of the theme ${title}.
 *
 * @package ${projectSlug}
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

${HOUSE_MARK} this file is loaded on every request, before the templates. It is the place of the
setup of the theme: the supports, the menus, the scripts and the styles.

The names of the functions begin with the prefix \`${prefix}\` — a theme and a plugin may live in
one WordPress, and a name without a prefix belongs to both of them.
*/

/**
 * The supports of the theme.
 *
 * @return void
 */
function ${prefix}_setup() {
	load_theme_textdomain( '${projectSlug}', get_template_directory() . '/languages' );

	add_theme_support( 'title-tag' );
	add_theme_support( 'post-thumbnails' );
	add_theme_support( 'automatic-feed-links' );
	add_theme_support( 'custom-logo' );
	add_theme_support( 'align-wide' );
	add_theme_support( 'wp-block-styles' );
	add_theme_support( 'responsive-embeds' );
	add_theme_support(
		'html5',
		array( 'search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script' )
	);

	register_nav_menus(
		array(
			'primary' => __( 'Primary Menu', '${projectSlug}' ),
			'footer'  => __( 'Footer Menu', '${projectSlug}' ),
		)
	);
}
add_action( 'after_setup_theme', '${prefix}_setup' );

/**
 * The scripts and the styles of the theme.
 *
 * @return void
 */
function ${prefix}_assets() {
	$version = wp_get_theme()->get( 'Version' );

	wp_enqueue_style( '${projectSlug}-style', get_stylesheet_uri(), array(), $version );
	wp_enqueue_script(
		'${projectSlug}-script',
		get_template_directory_uri() . '/assets/js/main.js',
		array(),
		$version,
		true
	);
}
add_action( 'wp_enqueue_scripts', '${prefix}_assets' );
`;
        files['index.php'] = `<?php
/**
 * The main template of the theme.
 *
 * It is the last resort of WordPress: every query that no other template answers comes
 * here.
 *
 * @package ${projectSlug}
 */

get_header();
?>

<main id="primary" class="site-main">
	<?php
	if ( have_posts() ) :
		while ( have_posts() ) :
			the_post();
			?>
			<article <?php post_class(); ?>>
				<header class="entry-header">
					<?php the_title( '<h1 class="entry-title">', '</h1>' ); ?>
				</header>
				<div class="entry-content">
					<?php the_content(); ?>
				</div>
			</article>
			<?php
		endwhile;

		the_posts_navigation();
	else :
		?>
		<p><?php esc_html_e( 'Nothing found.', '${projectSlug}' ); ?></p>
		<?php
	endif;
	?>
</main>

<?php
get_footer();
`;
        files['header.php'] = `<?php
/**
 * The header of every page of the theme.
 *
 * @package ${projectSlug}
 */

?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
	<meta charset="<?php bloginfo( 'charset' ); ?>">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<?php wp_head(); ?>
</head>

<body <?php body_class(); ?>>
<?php wp_body_open(); ?>

<div id="page" class="site">
	<header id="masthead" class="site-header">
		<div class="site-branding">
			<?php the_custom_logo(); ?>
			<h1 class="site-title">
				<a href="<?php echo esc_url( home_url( '/' ) ); ?>" rel="home"><?php bloginfo( 'name' ); ?></a>
			</h1>
			<?php $description = get_bloginfo( 'description', 'display' ); ?>
			<?php if ( $description || is_customize_preview() ) : ?>
				<p class="site-description"><?php echo $description; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?></p>
			<?php endif; ?>
		</div>

		<nav id="site-navigation" class="site-navigation">
			<?php
			wp_nav_menu(
				array(
					'theme_location' => 'primary',
					'menu_id'        => 'primary-menu',
				)
			);
			?>
		</nav>
	</header>
`;
        files['footer.php'] = `<?php
/**
 * The footer of every page of the theme.
 *
 * @package ${projectSlug}
 */

?>
	<footer id="colophon" class="site-footer">
		<div class="site-info">
			<?php
			printf(
				/* translators: %s: the name of the theme. */
				esc_html__( 'Theme: %s', '${projectSlug}' ),
				esc_html( wp_get_theme()->get( 'Name' ) )
			);
			?>
		</div>
	</footer>
</div><!-- #page -->

<?php wp_footer(); ?>
</body>
</html>
`;
        files['page.php'] = `<?php
/**
 * The template of a page.
 *
 * @package ${projectSlug}
 */

get_header();
?>

<main id="primary" class="site-main">
	<?php
	while ( have_posts() ) :
		the_post();
		?>
		<article <?php post_class(); ?>>
			<header class="entry-header">
				<?php the_title( '<h1 class="entry-title">', '</h1>' ); ?>
			</header>
			<div class="entry-content">
				<?php the_content(); ?>
			</div>
		</article>
		<?php
	endwhile;
	?>
</main>

<?php
get_footer();
`;
        files['single.php'] = `<?php
/**
 * The template of a single post.
 *
 * @package ${projectSlug}
 */

get_header();
?>

<main id="primary" class="site-main">
	<?php
	while ( have_posts() ) :
		the_post();
		?>
		<article <?php post_class(); ?>>
			<header class="entry-header">
				<?php the_title( '<h1 class="entry-title">', '</h1>' ); ?>
				<?php if ( has_post_thumbnail() ) : ?>
					<figure class="entry-thumbnail">
						<?php the_post_thumbnail( 'large' ); ?>
					</figure>
				<?php endif; ?>
			</header>
			<div class="entry-content">
				<?php the_content(); ?>
			</div>
			<footer class="entry-footer">
				<?php
				the_post_meta();
				the_post_navigation(
					array(
						'prev_text' => '<span class="nav-subtitle">' . esc_html__( 'Previous:', '${projectSlug}' ) . '</span> %title',
						'next_text' => '<span class="nav-subtitle">' . esc_html__( 'Next:', '${projectSlug}' ) . '</span> %title',
					)
				);
				?>
			</footer>
		</article>
		<?php
	endwhile;
	?>
</main>

<?php
get_footer();
`;
        files['404.php'] = `<?php
/**
 * The template of the page that was not found.
 *
 * @package ${projectSlug}
 */

get_header();
?>

<main id="primary" class="site-main">
	<section class="error-404 not-found">
		<header class="page-header">
			<h1 class="page-title"><?php esc_html_e( 'Page not found', '${projectSlug}' ); ?></h1>
		</header>
		<div class="page-content">
			<p><?php esc_html_e( 'The page does not exist. It may have moved.', '${projectSlug}' ); ?></p>
			<?php get_search_form(); ?>
		</div>
	</section>
</main>

<?php
get_footer();
`;
        files['theme.json'] = themeJson({ tokens });
        files['readme.txt'] = readme({ slug: projectSlug, title, kind: 'theme' });
        files['composer.json'] = composerManifest({ slug: projectSlug, title, type: 'theme' });
        return files;
    }

    if (key === 'wordpress-plugin') {
        files[`${projectSlug}.php`] = `${pluginHeader({ slug: projectSlug, title })}
define( '${prefix.toUpperCase()}_VERSION', '0.1.0' );
define( '${prefix.toUpperCase()}_FILE', __FILE__ );
define( '${prefix.toUpperCase()}_PATH', plugin_dir_path( __FILE__ ) );
define( '${prefix.toUpperCase()}_URL', plugin_dir_url( __FILE__ ) );

/**
 * What the plugin does when it is switched on.
 *
 * @return void
 */
function ${prefix}_activate() {
}
register_activation_hook( __FILE__, '${prefix}_activate' );

/**
 * What the plugin does when it is switched off.
 *
 * The data of the plugin stays: the switch off is not the uninstall.
 *
 * @return void
 */
function ${prefix}_deactivate() {
}
register_deactivation_hook( __FILE__, '${prefix}_deactivate' );
`;
        files['uninstall.php'] = `<?php
/**
 * The uninstall of the plugin.
 *
 * WordPress runs this file when the plugin is deleted. It removes what the plugin has
 * stored — and only that: the data of other plugins and the data of WordPress stay.
 *
 * @package ${projectSlug}
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}
`;
        files['readme.txt'] = readme({ slug: projectSlug, title, kind: 'plugin' });
        files['composer.json'] = composerManifest({ slug: projectSlug, title, type: 'plugin' });
        return files;
    }

    if (key === 'wordpress-block') {
        files['block.json'] = blockJson({ slug: projectSlug, title });
        files['src/index.js'] = `/**
 * The registration of the block ${title}.
 */

import { registerBlockType } from '@wordpress/blocks';
import metadata from '../block.json';
import { Edit } from './block/edit';
import { save } from './block/save';

registerBlockType( metadata.name, {
	edit: Edit,
	save,
} );
`;
        files['src/block/edit.js'] = `/**
 * The editor of the block ${title}.
 */

import { useBlockProps, InnerBlocks } from '@wordpress/block-editor';
import { PanelBody, TextControl } from '@wordpress/components';
import { __ } from '@wordpress/i18n';

export function Edit( { attributes, setAttributes } ) {
	const { title } = attributes;

	return (
		<div { ...useBlockProps() }>
			<PanelBody title={ __( 'Settings', '${projectSlug}' ) }>
				<TextControl
					label={ __( 'Title', '${projectSlug}' ) }
					value={ title }
					onChange={ ( next ) => setAttributes( { title: next } ) }
				/>
			</PanelBody>
			<InnerBlocks />
		</div>
	);
}
`;
        files['src/block/save.js'] = `/**
 * The saved markup of the block ${title}.
 *
 * The markup of a block is the contract with the content of the database: a change here
 * changes every post that carries the block, and the old posts need a deprecation.
 */

export function save( { attributes } ) {
	const { title } = attributes;

	return (
		<div className="wp-block-${projectSlug}-${projectSlug}">
			{ title && <h2>{ title }</h2> }
		</div>
	);
}
`;
        files['src/block/render.php'] = `<?php
/**
 * The server render of the block ${title}.
 *
 * The render runs on the server, on every request: it is the place of the data of the
 * block, and the place where the markup of the block is escaped.
 *
 * @package ${projectSlug}
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Renders the block.
 *
 * @param array  $attributes The attributes of the block.
 * @param string $content    The content of the block.
 * @param mixed  $block      The block itself.
 * @return string
 */
function ${prefix}_render_block( $attributes, $content, $block ) {
	$title = isset( $attributes['title'] ) ? $attributes['title'] : '';

	return sprintf(
		'<div %1$s><h2>%2$s</h2></div>',
		get_block_wrapper_attributes(),
		esc_html( $title )
	);
}
`;
        files['package.json'] = `${JSON.stringify({
            name: projectSlug,
            version: '0.1.0',
            private: true,
            scripts: {
                build: 'wp-scripts build',
                start: 'wp-scripts start',
                'lint:js': 'wp-scripts lint-js',
                'lint:css': 'wp-scripts lint-style',
            },
            devDependencies: {
                '@wordpress/scripts': WORDPRESS_VERSIONS['@wordpress/scripts'],
            },
        }, null, 4)}\n`;
        files['readme.txt'] = readme({ slug: projectSlug, title, kind: 'plugin' });
        return files;
    }

    return files;
}

/**
 * The stack of a project of WordPress: the platform the result runs on.
 * @param {string|null} kind
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function wordpressStackText(kind) {
    const key = String(kind ?? '').trim().toLowerCase();
    if (key === 'wordpress-theme') {
        return 'WordPress 6.7 or newer, PHP 7.4 or newer, the templates of PHP, the design tokens of theme.json. No bundler: the theme is loaded by WordPress as it is.';
    }
    if (key === 'wordpress-plugin') {
        return 'WordPress 6.7 or newer, PHP 7.4 or newer, the hooks of the WordPress API, the escaping of the WordPress API. No bundler: the plugin is loaded by WordPress as it is.';
    }
    if (key === 'wordpress-block') {
        return 'WordPress 6.7 or newer, PHP 7.4 or newer, the editor script of @wordpress/scripts, the render on the server in PHP.';
    }
    return 'WordPress 6.7 or newer, PHP 7.4 or newer.';
}

/**
 * The rules of WordPress for the model.
 *
 * These are the rules of the **project**: the platform it runs on, the names it uses and
 * the files the kind consists of. The craft of a file of PHP — the guard, the escaping,
 * the hooks, the capabilities and the check — comes at the write gate, next to the file
 * that is about to be written.
 * @param {string|null} kind
 * @returns {string}
 * @exports
 * @ai.hint pure
 */
export function wordpressRules(kind) {
    const key = String(kind ?? '').trim().toLowerCase();
    const lines = [
        '#### The rules of the project of WordPress',
        '- The project runs **inside** WordPress: the code is loaded by WordPress, it calls the API of WordPress, and it lives with every WordPress it meets. A file of the project never runs alone.',
        '- The craft of a file of PHP comes at the write gate, right before the file is written: the guard, the escaping, the hooks, the capabilities, the translation and the check are all there.',
        '- The names of the project begin with its prefix: the functions, the classes, the constants, the options, the meta keys and the routes. The prefix is the slug of the project with the underscores. Two plugins may live in one WordPress, and a name without a prefix belongs to both of them.',
        '- The text domain of the project is its slug, and every translatable string names it.',
        '- The platform is named in the headers of the theme or of the plugin: `Requires at least`, `Requires PHP` and `Version`. A version that is not named is a version nobody can check.',
        '- The project is not a website: there is no `index.html`, no bundler and no `package.json` — unless the project is a plugin of a block, and then the manifest is the one of `@wordpress/scripts`.',
    ];
    if (key === 'wordpress-theme') {
        lines.push(
            '- The theme declares its supports in `functions.php` and loads its scripts with `wp_enqueue_script()`. A script written into the markup with a `<script>` tag is a script that loads on every page.',
            '- The templates are the ones WordPress calls: `index.php`, `header.php`, `footer.php`, `page.php`, `single.php`, `404.php`. The names are the contract with WordPress, and a template with another name is never called.',
            '- The colours, the type and the spacing of the theme live in `theme.json` and nowhere else. The rules of the stylesheet use those names.',
        );
    }
    if (key === 'wordpress-plugin') {
        lines.push(
            '- The plugin is one file that loads the rest: the header, the constants and the `require_once` of the files of `includes/`. The classes live in their own files, one class in one file, named after the class.',
            '- The activation and the deactivation are hooks of WordPress, and the uninstall is a file of its own: `uninstall.php`, which removes only what the plugin has stored.',
        );
    }
    if (key === 'wordpress-block') {
        lines.push(
            '- The block is described by `block.json`: the name, the attributes, the supports and the scripts. The editor script and the render are named there and nowhere else.',
            '- The markup of a block is the contract with the posts that carry it. A change of the saved markup needs a deprecation, and the deprecation is a separate file.',
            '- The render happens on the server: the data is read there and the markup is escaped there.',
        );
    }
    return lines.join('\n');
}
