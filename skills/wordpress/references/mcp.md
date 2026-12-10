# The MCP of WordPress

Two ways to give the agent a live WordPress. Both are in the config of the house under
`mcp.servers` — the same shape as any other server of MCP:

```json
{ "name": "<name>", "command": "<program>", "args": ["..."], "env": { "...": "..." } }
```

A server with a `url` instead of a `command` is an HTTP server.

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
	"mcp": {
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
	"mcp": {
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
