---
name: machine
description: This skill should be used when the work needs the machine itself — the debug ports of Node.js, Deno and Bun, the browsers with the debugging port (Chrome, Chromium, Edge, Ego), the DevTools MCP by a port, Playwright, the processes in the background (pm2, psmux, screen), the static checks before the run (tsconfig, jsconfig, eslint, stylelint, phpcs, phpstan, postcss, the AST) and the search of the web. Read it before you start a server, a browser, a long process or a check.
---

# The tools of the machine

The house has programs on the machine that the agent may use. This pack names them, their
ports and their commands — so the agent does not guess and does not run the same thing twice.

## The debug ports

| What | How | Where the answer comes |
|---|---|---|
| Node.js | `node --inspect=9229 app.js` | `http://127.0.0.1:9229/json/list` |
| Node.js, paused at the first line | `node --inspect-brk=9229 app.js` | the same, the process waits |
| Deno | `deno run --inspect-brk=9229 app.ts` | the same |
| Bun | `bun --inspect=9229 run app.ts` | the same |
| A browser | `--remote-debugging-port=9222` | `http://127.0.0.1:9222/json/version` |

The inspector of Node speaks the Chrome DevTools Protocol — the same protocol, the same
ports, the same tools. A page of the inspector is at `http://127.0.0.1:9229/json/list`, and
the WebSocket of the target is in the `webSocketDebuggerUrl` of the answer.

**The port 9229 is the port of the inspector of Node**, and 9222 is the port of the browser.
9223 is the port of the browser when 9222 is taken.

**Attach to a running Node.** On Unix the signal opens the inspector of a process that is
already running: `kill -USR1 <pid>`, and the port is 9229. On Windows there is no such
signal: the inspector has to be opened at the start (`node --inspect=9229`), or the process
has to be started under the debugger of the editor.

**The inspector of Node is not the debugger of the editor.** The debugger of VS Code is
better: it has the breakpoints, the call stack and the watch. See the section on the
debugger below.

## The browsers with the debugging port

Every Chromium browser takes the same flags, and every one of them may be started with the
port open:

```sh
chrome.exe --remote-debugging-port=9222 --user-data-dir=<a fresh profile>
```

The browsers of the machine:

| The browser | Where it is |
|---|---|
| Chrome | `C:\Program Files\Google\Chrome\Application\chrome.exe` |
| Edge | `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` |
| Ego (the browser of the house) | `C:\Program Files\Citro Labs\ego lite\Application\ego.exe` |

Ego is a Chromium build: it takes the same flags, and it is the browser of the house — it
keeps the session and the logins of the user.

**The port 9222 is taken.** Take 9223, and say which port was used: the tools of the
protocol need the address, and a guess costs a round trip and an error.

**A fresh profile.** `--user-data-dir=<a folder of its own>` keeps the browser from
fighting the browser of the user over the profile, and it keeps the run reproducible. The
profile of the user is never touched by a run.

**Check the port before the work:**

```sh
curl -s http://127.0.0.1:9222/json/version
```

The answer is the version of the browser and the WebSocket of it. An empty answer means the
port is free.

**The tool of the house.** `browser_open` opens the page in the browser of the user with the
port open and **leaves it open**: the answer names the port it took (9222, or 9223 when
9222 was taken) and the address of the protocol. Use the tool, and not the command: the tool
knows, which browsers are on the machine, and it starts the browser detached — a browser
started in the foreground of the terminal never returns.

## The DevTools MCP by a port

`chrome-devtools-mcp` is the MCP server of the browser, and it knows how to **attach to a
browser that is already running**:

```json
{
  "mcpServers": {
    "chrome": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp", "--browserUrl", "http://127.0.0.1:9222"]
    }
  }
}
```

`--browserUrl` takes the address of the browser, `--wsEndpoint` takes the WebSocket of it,
and `--executablePath` names the browser when the server starts one itself. The server is
installed on the machine: `chrome-devtools-mcp` (the global one) or `npx -y chrome-devtools-mcp`.

The tools of it are the eyes and the hands of the agent: the console, the network, the
performance, the DOM, the screenshot, the click.

## Playwright

The browsers of Playwright are already on the machine (`chromium-1248`).

```sh
npx playwright install chromium     # the browser of Playwright, when it is not there
npx playwright screenshot <url> <file>
```

The MCP of Playwright is the other way to drive a browser: `npx -y @playwright/mcp@latest`.
It starts its own browser and answers with the tools of the page — the click, the fill, the
snapshot.

**Playwright and the browser with the port are two different things.** Playwright starts
and owns its browser; the browser with the port is yours and the agent attaches to it. Use
the second when the page has to be the page the user sees (the logins, the extensions, the
window).

## The processes in the background

A command that never ends must not be run in the foreground of the terminal: the agent
waits for it, and the budget of the turns is gone before the program has said anything.

| The tool | How | How to see it |
|---|---|---|
| **pm2** | `pm2 start app.js --name web` | `pm2 list`, `pm2 logs web` |
| **psmux** (tmux for Windows) | `psmux new -s web -d -- npm run dev` | `psmux ls`, `psmux attach -t web` |
| **screen** (Linux) | `screen -dmS web npm run dev` | `screen -ls`, `screen -r web` |

pm2 is the manager of the processes: it keeps them alive, it remembers the logs, and it
restarts the ones that die. `pm2 save` remembers the list between the reboots, and
`pm2 resurrect` brings it back.

psmux is the multiplexer: the process lives in a session, the session may be attached to
and detached from, and the shell of the session survives the death of the client. It is the
way to keep a dev server alive while the agent does something else.

screen is the same idea on Linux.

**The terminal of the editor is visible.** The commands of the agent run in a terminal the
user sees, and the commands of the user run beside them. A long process started there is
visible too — but the agent waits for the terminal, so a server that never ends has to go
through pm2 or psmux.

**The tool of the house.** `run_background` starts the process and does not wait for it: the
answer says how to see it (`pm2 logs <name>`) and how to stop it. Use the tool, and not the
command: the tool knows which manager is on the machine and it names the process.

## The static checks, before the run

The run is cheaper when the mistakes are found before it. The machine has the checkers, and
the project knows which of them it uses.

| The file of the config | The check | The command |
|---|---|---|
| `tsconfig.json` | the types | `npx tsc --noEmit` |
| `jsconfig.json` | the same, for JavaScript | `npx tsc --noEmit -p jsconfig.json` |
| `eslint.config.js` | the lint | `npx eslint .` |
| `stylelint.config.js` | the styles | `npx stylelint "**/*.css"` |
| `postcss.config.js` | the styles | `npx postcss` (the build of the project) |
| `phpcs.xml.dist` | the standard of WordPress | `vendor/bin/phpcs --standard=WordPress` |
| `phpstan.neon` | the types of PHP | `vendor/bin/phpstan analyse` |

**The configs of the project are the contract.** `tsconfig.json` and `jsconfig.json` name
the paths of the aliases (`@/components` → `src/components`), the strictness of the types
and the libraries of the types. A file that the config does not cover is a file the editor
does not understand either.

**The check of one file of PHP** needs nothing but the interpreter of the machine:
`php -l <file>` parses the file and says nothing when the file is good. The interpreter
lives in `C:\Program Files\PHP` and is on the PATH of the machine.

**The AST** is the way to find the paths and the problems before the run: the `code_mode`
tool of the house writes a program that reads the tree of the files and answers the
question — where is this function called, what does this file import, which files use this
name.

**The check before the run is cheaper than the run.** A page that does not open because of
one missing import costs a whole cycle of the agent; the same page caught by `tsc --noEmit`
costs one command.

## The debug of the extensions of the editor

The editor runs its extensions in a host of its own, and that host can be run under the
inspector of Node:

```sh
code --inspect-extensions=9229 --user-data-dir=<a fresh profile> <the folder of the extension>
```

The inspector of the host is then at `http://127.0.0.1:9229` — the same port, the same
protocol, and the extension host is the target. The breakpoint is set on the code of the
extension, and the extension host of VS Code is a Node.js process like any other.

The **debugger extension** of the editor is the other way: a `DebugConfigurationProvider`
registers a type of the launch, and `vscode.debug.startDebugging(folder, configuration)`
starts it. The type of the launch is yours, and the configuration names the port:

```ts
vscode.debug.registerDebugConfigurationProvider('node-attach', {
    resolveDebugConfiguration(folder, config) {
        return {
            type: 'node',
            request: 'attach',
            name: 'Attach to the inspector',
            port: config.port ?? 9229,
            skipFiles: ['<node_internals>/**'],
        };
    },
});
```

The `node` type and the `attach` request are the ones of the built-in JavaScript debugger,
and they attach to the inspector of Node on the port. The extension that registers the type
may also bring its own adapter (`vscode.DebugAdapterDescriptorFactory`) — the way to debug
a language of the house.

## The search of the web

The house has the tool `web_search`: it asks a search engine and answers with the links and
the snippets. Use it when the answer is **outside** the project — the version of a library,
the name of an API, the way of doing something in a framework.

Do not use it for what the project already knows: the files of the project, its
`AGENTS.md` and its skills are the truth, and they are cheaper than the network.

**The search of the house answers with the addresses, not with the redirects of the
engine.** It unwraps them: a link that is the redirect of the engine costs a round trip on
every use.

The tool `web_guidance` of the house is the other one: it is the **standards** of the
modern web (the accessibility, the CSS, the HTML, the forms, the performance), and it is
the right tool before writing a dialog, a form or a table.

## The MCP servers of the house

The house talks to the servers of MCP that are listed in `~/.ai-serve/mcp.json`. The entry
is free: **a program of the machine** or **an address**.

```json
{
  "servers": [
    { "name": "everything", "command": "npx", "args": ["-y", "@modelcontextprotocol/server-everything"], "env": {} },
    { "name": "a-service", "url": "https://host/mcp", "token": "the-bearer-token", "headers": { "X-Api-Key": "the-key" } }
  ]
}
```

- `command` + `args` — a program of the machine that speaks MCP over stdio. `npx` is the
  usual one: `npx -y @scope/server --flag value`.
- `url` + `token` + `headers` — a server over HTTP. The token goes into the header
  `Authorization: Bearer`, and the headers are the rest.
- `env` — the environment of the program (`KEY=value`).
- `cwd` — the folder of the program; empty = the folder of the run.
- `timeoutMs` — the time of one call; the default is 60000.
- `enabled: false` — the server stays in the list, and it is not connected.

The commands of the editor: **MCP: Add an arbitrary server**, **MCP: The list of the
servers**, **MCP: Remove a server**. The server is connected when the agent starts.

**The transport of the house asks for the stream of events** (`Accept: application/json,
text/event-stream`) and reads it: the servers of WordPress answer a stream, and a request
that asks for the JSON alone is refused by them.

## The packs of the skills

The house reads the layouts of the family of the agents:

| The layout | The project | The home |
|---|---|---|
| OpenCode, Codex, Cursor | `.agents/skills/` | `~/.agents/skills/` |
| OpenClaw | `skills/` | `~/.openclaw/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |

A pack is a folder with a `SKILL.md` in it: the frontmatter (the `name` and the
`description`) and the body. The pack of the project wins over the pack of the home.

**The installer of the family** is the CLI `skills`:

```sh
npx skills add WordPress/agent-skills --skill wp-plugin-development --agent openclaw --copy --yes
npx skills add @scope/package --skill '*' --agent '*' -y     # all of them
npx skills add C:\path\to\the\packs --agent opencode --copy -y
npx skills list                                               # what is installed
npx skills find                                                # the search of the directory
```

- the source is a repository of GitHub (`owner/repo`), a package of npm, or a folder;
- `--skill` takes the names or the patterns (`wp-*`), `--agent` takes the agent whose
  folders the packs go into, `-g` makes them global;
- **`--copy` and not a link**: the house reads the packs as the files of a folder, and a
  link is a folder for the reader of a directory only sometimes.

The commands of the editor: **Skills: Install the packs of a source** and **Skills: The
packs of the project and of the home**.

## The order of the work

1. **Read the project first.** The rules of the project, its skills, its configs.
2. **Check before the run.** The types, the lint, the syntax of the file.
3. **Start the long things in the background.** pm2 or psmux, and then the port.
4. **Look at the result.** The browser with the port, the DevTools MCP, the screenshot.
5. **Search only what the project cannot answer.**
