# The MCP of WordPress

There are **three** ways to give the agent a live WordPress, and they are not the same
thing: the plugin of the site, the official adapter, and the Playground.

| The way | The endpoint | The auth |
|---|---|---|
| **Easy MCP AI** (the plugin) | `/wp-json/easy-mcp-ai/v1/mcp` | OAuth 2.1 or an API token |
| **The official adapter** | `/wp-json/mcp/mcp-adapter-default-server` | the application password of the user |
| **The Playground** | a browser, a WebSocket | nothing |

The house talks to the **Easy MCP AI** over HTTP directly: the transport of the house
speaks the Streamable HTTP and sends the token in the header `Authorization: Bearer`. The
official adapter answers the Basic auth, and the proxy of Automattic knows how to say it.

The entry of a server of MCP lives in `~/.ai-serve/mcp.json` — the same shape as any other
server of MCP:

```json
{ "servers": [ { "name": "<name>", "url": "<the address>", "token": "<the token>" } ] }
```

A server with a `url` instead of a `command` is an HTTP server; a server with a `command`
is a program of the machine.

## The plugin of the site: Easy MCP AI

The plugin runs a whole MCP server **inside** the site: 280+ tools for the posts, the
pages, the media, the users, the WooCommerce, the SEO plugins and the analytics. The server
of the site is at:

```
https://your-site.com/wp-json/easy-mcp-ai/v1/mcp
```

**The steps:**

1. **Install the plugin.** Plugins → Add New → "Easy MCP AI" → Install → Activate. It needs
   WordPress 6.2+ and PHP 7.4+.
2. **Create the token.** Easy MCP AI → **Connections → API tokens** → create a token, choose
   the user and the tools, and copy the token — **it is shown once**. (The OAuth way is for
   the clients with a browser: the sign-in opens, the user approves, the token is stored.)
3. **Write the entry of the house** in `~/.ai-serve/mcp.json`:

```json
{
	"servers": [
		{
			"name": "wordpress",
			"url": "http://localhost:8080/wp-json/easy-mcp-ai/v1/mcp",
			"token": "<the token>"
		}
	]
}
```

The command of the editor does it for you: **WordPress: Set up the MCP of a live site** →
"Easy MCP AI (the plugin of the site)".

4. **Restart the agent.** The server of the house reads `mcp.json` when it starts.

**Why the route 404s.** The route of the REST API is `/wp-json/…`, and it exists only when
the permalinks are not "Plain". Save **Settings → Permalinks** once (any structure), and
the route appears. With the plain permalinks the address is
`https://your-site.com/?rest_route=/easy-mcp-ai/v1/mcp` — the proxy of Automattic knows
that form, the transport of the house does not.

**Why the answer is 401.** The client has to send `Authorization: Bearer <token>`, and the
token has to exist. Some hosts cut the header `Authorization` — the diagnostics of the
plugin (Easy MCP AI → Dashboard) name the cause.

**The site on the machine.** The built-in server of PHP serves the files of the disk and
nothing else, so the route of the REST API answers with the page of the front. The server
needs a **router**:

```php
<?php
// router.php — the router of the built-in server of PHP
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
if ($path !== '/' && file_exists(__DIR__ . $path) && !is_dir(__DIR__ . $path)) { return false; }
$_SERVER['SCRIPT_NAME'] = '/index.php';
require __DIR__ . '/index.php';
```

```sh
php -S localhost:8080 -t C:\path\to\wordpress C:\path\to\wordpress\router.php
```

The house starts it in the background: `run_background` with the program `php` and the
arguments `-S localhost:8080 -t <the site> <the router>`.

## The official adapter of WordPress

The adapter is a plugin of the site (WordPress 6.9+) or a package of composer. Its server
is at `/wp-json/mcp/mcp-adapter-default-server`, and it answers the **Basic** auth — the
user and the application password. The house reaches it through the proxy of Automattic:

```json
{
	"servers": [
		{
			"name": "wordpress-remote",
			"command": "npx",
			"args": ["-y", "@automattic/mcp-wordpress-remote"],
			"env": {
				"WP_API_URL": "https://your-site.com/wp-json/mcp/mcp-adapter-default-server",
				"WP_API_USERNAME": "<the user>",
				"WP_API_PASSWORD": "<the application password>",
				"OAUTH_ENABLED": "false"
			}
		}
	]
}
```

The adapter also speaks over **stdio** through WP-CLI — and that is the way to a site on
the machine, with no HTTP at all:

```json
{
	"name": "wordpress-local",
	"command": "wp",
	"args": ["--path=C:\\path\\to\\wordpress", "mcp-adapter", "serve", "--server=mcp-adapter-default-server", "--user=admin"]
}
```

## The local site: the Playground

The Playground is a WordPress that runs in the browser, in the tab of the user. Nothing is
installed on the machine, and the agent drives the site through it.

```json
{
	"mcp": {
		"servers": [
			{
				"name": "wordpress-playground",
				"command": "npx",
				"args": ["-y", "@wp-playground/mcp"]
			}
		]
	}
}
```

The server speaks stdio to the agent and a WebSocket to the browser: the agent asks the user
to open the Playground and to give the URL of the site, and the bridge connects itself.

A site that is already running elsewhere is reached by its URL:

```json
{
	"name": "wordpress-playground",
	"command": "npx",
	"args": ["-y", "@wp-playground/mcp", "--url=https://my.wordpress.net/"]
}
```

## The remote site: the proxy of Automattic

The proxy speaks stdio to the agent and HTTP to the site. The site must have the
**MCP Adapter** plugin, and the endpoint is its default server:

```json
{
	"servers": [
		{
			"name": "wordpress-remote",
			"command": "npx",
			"args": ["-y", "@automattic/mcp-wordpress-remote"],
			"env": {
				"WP_API_URL": "https://your-wordpress-site.com/wp-json/mcp/mcp-adapter-default-server",
				"OAUTH_ENABLED": "true"
			}
		}
	]
}
```

The authentication is one of three:

| The way | The variables |
|---|---|
| OAuth 2.1 (the recommended one) | `OAUTH_ENABLED=true` — the browser opens, the token is stored in `~/.mcp-auth` |
| A JWT token | `JWT_TOKEN=...` |
| An application password | `WP_API_USERNAME=...`, `WP_API_PASSWORD=...`, `OAUTH_ENABLED=false` |

The tokens are stored in `~/.mcp-auth/wordpress-remote-<version>/` and are renewed by the
proxy itself. Two proxies never run the OAuth at the same time: the second waits.

The headers of every request may be added with `CUSTOM_HEADERS` — a JSON object or a
comma-separated list of `Name: value`.

## The site on this machine

The proxy works against a local site as well: the same configuration with the address of
the machine.

```json
{
	"servers": [
		{
			"name": "wordpress-local",
			"command": "npx",
			"args": ["-y", "@automattic/mcp-wordpress-remote"],
			"env": {
				"WP_API_URL": "http://localhost:8080/wp-json/mcp/mcp-adapter-default-server",
				"WP_API_USERNAME": "<the user of the admin>",
				"WP_API_PASSWORD": "<the application password>",
				"OAUTH_ENABLED": "false"
			}
		}
	]
}
```

The site needs the MCP Adapter plugin in `wp-content/plugins/`, and the application
password is made in the admin: **Users → Profile → Application Passwords**. The password of
the admin itself is never the password of the proxy.

## What the tools are for

The tools of the server read and change the site: the posts, the pages, the users, the
media, the settings, the comments. They are the way to check the work of the theme or of
the plugin on a live site — to see that the page of the front end is the one that was
written, and that the block renders.

The tools of the Playground are the tools of the browser: the page is read as the user sees
it, the DOM is inspected, the console is read. They are the way to check the markup that
the theme writes.

## What not to do

- Do not put the token of the site into the code: it lives in the environment of the server
  of MCP, and the environment is not in the repository.
- Do not run the proxy and the Playground at the same time for the same task: two live
  WordPresses and one agent that confuses them is a defect of the setup, not of the agent.
- Do not let the agent change the site of production to test a change: the local site and
  the Playground are there for that.
- Do not change the **Draft mode** of the plugin for a test: with **Strict** nothing goes
  live through the agent at all, and with **New content** the new posts are drafts.
