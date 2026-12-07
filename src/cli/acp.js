/**
 * @file src/cli/acp.js
 * @module cli/acp
 * @purpose The `acp` command of the webdev: the web agent of the house, speaking the
 *          Agent Client Protocol over stdio.
 *
 *   The editor starts this command as a child process and talks to it over stdin and
 *   stdout. The rule of the protocol is strict: **nothing goes to stdout except the ACP
 *   messages** — so the log of the service goes to stderr.
 *
 *   The agent of the command is the webdev itself: its thirty tools, its roles and its
 *   stages. The profile carries the difference; the protocol is the file set of the house,
 *   vendored byte for byte.
 *
 * @depends acp/server, acp/session, acp/stdio, acp/profile-webdev, config
 * @usedBy cli
 * @exports commandAcp
 * @ai.tags acp, cli, webdev
 * @ai.hint io
 */

import { createAcpServer } from '@u2ai/shared/acp-server';
import { createSessionStore } from '@u2ai/shared/acp-session';
import { createAcpHouse } from '@u2ai/shared/acp-house';
import { startAcpStdio } from '@u2ai/shared/acp-stdio';
import { createWebdevProfile } from '../acp/profile-webdev.js';

/**
 * The command `acp`: the agent of the protocol over stdio.
 *
 * @param {{ config?: object|null, cwd?: string, env?: object }} ctx the context of the CLI
 * @returns {Promise<number>} the exit code
 * @exports
 * @ai.hint io
 */
export async function commandAcp(ctx = {}) {
    const cwd = ctx.cwd ?? process.cwd();
    const config = ctx.config ?? null;

    const profile = createWebdevProfile({
        config,
        root: cwd,
        model: ctx.flags?.model ?? null,
    });

    const house = createAcpHouse({ root: cwd });

    const sessions = createSessionStore({
        root: cwd,
        cwd,
        // The сессия знает свой закон дома: состояние, история и подпись контракта.
        state: async (session, { status }) => {
            await house.writeState(session, { status });
        },
        history: async (session, entry) => {
            await house.writeHistory(session, entry);
        },
        // The сессия поднимается с диска: состояние и история приходят из закона
        // проекта.
        restore: async (session) => await house.readState(session),
        readHistory: async (session) => await house.readHistory(session),
        modes: async () => profile.modes(),
    });

    const server = createAcpServer({
        profile,
        config,
        root: cwd,
        sessions,
        name: 'ai-webdev',
    });

    /** The end of the wait: the client closed the stream or a signal came. */
    let finish = null;

    // Транспорт: сообщения протокола — в stdout, всё остальное — в stderr.
    server.setTransport((message) => process.stdout.write(`${JSON.stringify(message)}\n`));

    const handle = startAcpStdio({ server, input: process.stdin, output: process.stdout });

    const stop = () => {
        handle.close();
        process.stdin.off('end', stop);
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
        finish?.();
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    // Клиент закрыл поток — агент останавливается.
    process.stdin.once('end', stop);

    // Ждём, пока поток закроется или придёт сигнал. Ничего не пишется в stdout:
    // stdout принадлежит протоколу.
    await new Promise((resolve) => {
        finish = resolve;
        process.stdin.once('close', () => finish?.());
        process.stdin.once('end', () => finish?.());
    });
    return 0;
}
