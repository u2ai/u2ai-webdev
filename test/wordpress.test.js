/**
 * @file test/wordpress.test.js
 * @module test/wordpress
 * @purpose The tests of WordPress: the kinds, the frame of a theme, of a plugin and of a
 *          block, the rules that come with them and the check of a file of PHP.
 * @depends node:test, node:path, node:fs/promises, generate/wordpress, generate/scaffold,
 *          generate/brief, roles/chunks, roles/purpose, agent/syntax, stages/roles
 * @ai.tags test, wordpress
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';

import {
    WORDPRESS_KINDS,
    isWordPressKind,
    wordpressFiles,
    wordpressSlug,
    wordpressScaffoldFiles,
    wordpressStackText,
    wordpressRules,
} from '../src/generate/wordpress.js';
import { filesForKind, filesForStack, preparedScaffoldFiles, stackText } from '../src/generate/scaffold.js';
import { buildGenerationBrief } from '../src/generate/brief.js';
import { skeletonFiles } from '../src/generate/skeleton.js';
import { chunksFor, kindOf, KINDS } from '../src/roles/chunks.js';
import { purposeFor, guidesForPurpose } from '../src/roles/purpose.js';
import { checkFile, checkPhp, findPhp, PHP_EXTENSIONS } from '../src/agent/syntax.js';
import { roleForFiles } from '../src/stages/roles.js';

test('the kinds of WordPress are known', () => {
    assert.deepEqual([...WORDPRESS_KINDS], ['wordpress-theme', 'wordpress-plugin', 'wordpress-block']);
    assert.equal(isWordPressKind('wordpress-theme'), true);
    assert.equal(isWordPressKind('wordpress-plugin'), true);
    assert.equal(isWordPressKind('wordpress-block'), true);
    assert.equal(isWordPressKind('landing'), false);
    assert.equal(isWordPressKind(''), false);
});

test('the slug of a project is the name WordPress understands', () => {
    assert.equal(wordpressSlug('Coffee Shop'), 'coffee-shop');
    assert.equal(wordpressSlug('  My_Theme 2  '), 'my-theme-2');
    assert.equal(wordpressSlug('!!!'), 'wordpress-project');
});

test('the files of a theme are the templates WordPress calls', () => {
    const files = filesForKind('wordpress-theme');
    for (const name of ['style.css', 'functions.php', 'index.php', 'header.php', 'footer.php', 'theme.json']) {
        assert.ok(files.includes(name), `the theme has ${name}`);
    }
    assert.equal(files.includes('index.html'), false);
    assert.equal(files.includes('src/main.js'), false);
});

test('the files of a plugin are the header, the uninstall and the readme', () => {
    const files = filesForKind('wordpress-plugin');
    assert.ok(files.includes('uninstall.php'));
    assert.ok(files.includes('readme.txt'));
    assert.ok(files.includes('composer.json'));
    assert.equal(files.some((name) => name.endsWith('.php') && name.includes('/')), false);
});

test('the files of a block are the contract of the block', () => {
    const files = filesForKind('wordpress-block');
    assert.ok(files.includes('block.json'));
    assert.ok(files.includes('src/index.js'));
    assert.ok(files.includes('src/block/render.php'));
    assert.ok(files.includes('package.json'));
});

test('the stack of WordPress does not change the files of the frame', () => {
    const files = filesForStack({ kind: 'wordpress-theme', framework: 'react', scriptLanguage: 'typescript' });
    assert.deepEqual(files, filesForKind('wordpress-theme'));
    assert.equal(files.includes('src/main.tsx'), false);
});

test('the frame of a theme carries the header WordPress reads', () => {
    const files = wordpressScaffoldFiles({ kind: 'wordpress-theme', name: 'Coffee Shop' });
    const style = files['style.css'];
    assert.match(style, /Theme Name: Coffee Shop/);
    assert.match(style, /Text Domain: coffee-shop/);
    assert.match(style, /Requires at least: 6\.7/);
    assert.match(style, /Requires PHP: 7\.4/);
    assert.match(style, /HOUSE:/);
});

test('the frame of a theme opens with the guard and loads the scripts', () => {
    const files = wordpressScaffoldFiles({ kind: 'wordpress-theme', name: 'Coffee Shop' });
    const functions = files['functions.php'];
    assert.match(functions, /^<\?php/);
    assert.match(functions, /defined\( 'ABSPATH' \)/);
    assert.match(functions, /add_action\( 'after_setup_theme', 'coffee_shop_setup' \)/);
    assert.match(functions, /wp_enqueue_style\(/);
    assert.match(functions, /function coffee_shop_setup\(\)/);
});

test('the tokens of the design land in the theme.json', () => {
    const files = wordpressScaffoldFiles({
        kind: 'wordpress-theme',
        name: 'Coffee Shop',
        tokens: [{ name: 'color-brand', value: '#0b5fff' }],
    });
    const theme = JSON.parse(files['theme.json']);
    assert.equal(theme.version, 3);
    assert.deepEqual(theme.settings.color.palette, [
        { slug: 'color-brand', color: '#0b5fff', name: 'color-brand' },
    ]);
});

test('the frame of a plugin carries the header WordPress reads', () => {
    const files = wordpressScaffoldFiles({ kind: 'wordpress-plugin', name: 'Coffee Shop' });
    const main = files['coffee-shop.php'];
    assert.match(main, /Plugin Name:\s+Coffee Shop/);
    assert.match(main, /defined\( 'WPINC' \)/);
    assert.match(main, /COFFEE_SHOP_VERSION/);
    assert.match(main, /register_activation_hook/);
    assert.match(files['uninstall.php'], /defined\( 'WP_UNINSTALL_PLUGIN' \)/);
});

test('the frame of a block describes the block and registers it', () => {
    const files = wordpressScaffoldFiles({ kind: 'wordpress-block', name: 'Coffee Shop' });
    const block = JSON.parse(files['block.json']);
    assert.equal(block.apiVersion, 3);
    assert.equal(block.name, 'coffee-shop/coffee-shop');
    assert.equal(block.textdomain, 'coffee-shop');
    assert.match(files['src/index.js'], /registerBlockType\( metadata\.name/);
    assert.match(files['src/block/render.php'], /defined\( 'ABSPATH' \)/);
    assert.match(files['src/block/render.php'], /esc_html\( \$title \)/);
    assert.match(files['package.json'], /@wordpress\/scripts/);
});

test('a project of WordPress has no skeleton of the web', () => {
    assert.deepEqual(skeletonFiles({ kind: 'wordpress-theme' }), {});
    assert.deepEqual(skeletonFiles({ kind: 'wordpress-plugin' }), {});
    assert.deepEqual(skeletonFiles({ kind: 'wordpress-block' }), {});
});

test('the scaffold of WordPress writes no manifest of npm for a theme', () => {
    const files = preparedScaffoldFiles({ kind: 'wordpress-theme', name: 'Coffee Shop' });
    assert.equal(files['package.json'], undefined);
    assert.equal(files['vite.config.js'], undefined);
    assert.ok(files['style.css']);
    assert.ok(files['.rules/wordpress.md']);
    assert.match(files['.rules/stack.md'], /WordPress 6\.7/);
});

test('the stack of a kind of WordPress is PHP, and not a bundler', () => {
    const text = stackText('wordpress-theme', { id: 'chromium', ecma: { edition: 2026 } }, [], {});
    assert.match(text, /WordPress 6\.7/);
    assert.match(text, /PHP 7\.4/);
    assert.equal(text.includes('Vite'), false);
    assert.match(wordpressStackText('wordpress-block'), /@wordpress\/scripts/);
});

test('the rules of the project name the guard, the escaping and the prefix', () => {
    const rules = wordpressRules('wordpress-plugin');
    assert.match(rules, /prefix/);
    assert.match(rules, /text domain/);
    assert.match(rules, /the write gate/);
});

test('the brief of a project of WordPress names the kind and the files', () => {
    const { task, instructions, manifest } = buildGenerationBrief({
        kind: 'wordpress-theme',
        prompt: 'A theme for a coffee shop.',
        name: 'Coffee Shop',
    });
    assert.match(task, /Task: wordpress-theme/);
    assert.match(task, /style\.css/);
    assert.ok(manifest.outputs.includes('theme.json'));
    assert.match(instructions, /The rules of the project of WordPress/);
});

test('a file of PHP is the craft of the coder', () => {
    assert.equal(kindOf('functions.php'), KINDS.PHP);
    assert.equal(kindOf('src/block/render.php'), KINDS.PHP);
    assert.equal(roleForFiles(['functions.php']), 'coder');
});

test('the craft of PHP comes at the write gate', () => {
    const write = chunksFor({ role: 'coder', phase: 'write', files: ['functions.php'] });
    const ids = write.map((chunk) => chunk.id);
    assert.ok(ids.includes('php'));
    const text = write.find((chunk) => chunk.id === 'php').text;
    assert.match(text, /esc_html\(\)/);
    assert.match(text, /wpdb->prepare/);
    assert.match(text, /current_user_can\(\)/);
    assert.match(text, /php -l/);

    // A step of the web does not get the craft of PHP.
    const web = chunksFor({ role: 'coder', phase: 'write', files: ['src/main.js'] });
    assert.equal(web.some((chunk) => chunk.id === 'php'), false);
});

test('the purpose of a file of PHP is the standard of WordPress', () => {
    assert.equal(purposeFor('', ['functions.php']), 'php');
    assert.match(guidesForPurpose('php'), /WordPress/);
    assert.match(guidesForPurpose('wordpress'), /WordPress/);
});

test('the check of a file of PHP is the parser of the machine', async () => {
    assert.ok(PHP_EXTENSIONS.includes('.php'));
    const root = await mkdtemp(path.join(os.tmpdir(), 'ai-webdev-php-'));
    try {
        await writeFile(path.join(root, 'good.php'), '<?php\nfunction a() { return 1; }\n', 'utf8');
        await writeFile(path.join(root, 'bad.php'), '<?php\nfunction a( { return 1; }\n', 'utf8');

        const php = await findPhp();
        assert.ok(php, 'the machine has PHP: the check of a file of PHP is possible');

        const good = await checkFile(root, 'good.php');
        assert.equal(good.ok, true, good.errors.join(' '));

        const bad = await checkFile(root, 'bad.php');
        assert.equal(bad.ok, false);
        assert.match(bad.errors[0], /bad\.php/);

        // A file that is not there is not a broken file.
        const missing = await checkPhp(root, 'nothing.php');
        assert.equal(missing.ok, true);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
