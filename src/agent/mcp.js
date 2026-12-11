/**
 * @file src/agent/mcp.js
 * @module agent/mcp
 * @purpose The MCP servers of a run: connect to them and call their tools.
 *
 *   The client itself lives in the shared package (`@u2ai/shared/mcp`): the server of the
 *   house, the webdev and the editor speak the same protocol with the same code, so a
 *   server that works in one of them works in all of them. This module is the door of the
 *   webdev to it, and it keeps the names the roles know.
 *
 *   A server is either a program (`npx -y @scope/server --flag value`) or an address
 *   (`https://host/mcp` with a token and the headers). A server that cannot be started is
 *   a warning, not a crash: the run simply has one tool less.
 *
 * @depends @u2ai/shared/mcp
 * @usedBy agent/tools, agent/devtools, roles/index, stages/collect, pipeline
 * @exports PROTOCOL_VERSION, connectMcp, connectMcpServers, mcpToolSpecs, parseRpcBody,
 *          mcpToolName, splitMcpToolName
 * @ai.tags mcp, tools, jsonrpc
 * @ai.hint io
 */

export {
    PROTOCOL_VERSION,
    parseRpcBody,
    connectMcp,
    connectMcpServers,
    mcpToolSpecs,
    mcpToolName,
    splitMcpToolName,
} from '@u2ai/shared/mcp';
