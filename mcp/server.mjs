#!/usr/bin/env node
// Model Context Protocol server over stdio: newline-delimited JSON-RPC 2.0, no dependencies.
// stdout carries protocol messages only. Logs go to stderr.
import { readFileSync } from 'node:fs';
import { TOOLS, ToolError } from './tools.mjs';
import { validate } from './validate.mjs';

const PROTOCOL_VERSION = '2025-06-18';
const SUPPORTED = [PROTOCOL_VERSION, '2024-11-05'];
const MAX_LINE = 2_000_000;
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const log = (message) => process.stderr.write(`[rehearsal-mcp] ${message}\n`);
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const fail = (id, code, message) => send({ id, error: { code, message } });

function callTool(params) {
  const found = TOOLS.find((t) => t.definition.name === params.name);
  if (!found) throw new RpcError(-32602, `Unknown tool: ${String(params.name).slice(0, 100)}`);
  const args = params.arguments ?? {};
  const problem = validate(found.definition.inputSchema, args, 'arguments');
  if (problem) throw new RpcError(-32602, problem);
  const done = (structuredContent) => ({ content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent });
  const failed = (err) => {
    if (!(err instanceof ToolError)) log(err?.stack ?? String(err));
    const text = err instanceof ToolError ? err.message : 'The tool failed. No result was produced.';
    return { content: [{ type: 'text', text }], isError: true };
  };
  try {
    const out = found.run(args);
    // Only the live tool is asynchronous; the others still answer in the order asked.
    return out instanceof Promise ? out.then(done, failed) : done(out);
  } catch (err) {
    return failed(err);
  }
}

const METHODS = {
  initialize: (params) => ({
    protocolVersion: SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOL_VERSION,
    capabilities: { tools: {} },
    serverInfo: { name: 'rehearsal', title: 'Rehearsal', version },
  }),
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS.map((t) => t.definition) }),
  'tools/call': callTool,
};

function handle(line) {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return fail(null, -32700, 'Parse error');
  }
  if (!isObject(message)) return fail(null, -32600, 'Invalid request');
  const { id, method, params } = message;
  const hasId = Object.hasOwn(message, 'id');
  const goodId = typeof id === 'string' || Number.isFinite(id);
  // A response from the client. This server sends no requests, so there is nothing to match it to.
  if (method === undefined && hasId && ('result' in message || 'error' in message)) return;
  if (message.jsonrpc !== '2.0' || typeof method !== 'string' || (hasId && !goodId)) {
    return fail(goodId ? id : null, -32600, 'Invalid request');
  }
  // Notifications are never answered.
  if (!hasId) return;
  try {
    if (!Object.hasOwn(METHODS, method)) throw new RpcError(-32601, `Method not found: ${method.slice(0, 100)}`);
    if (params !== undefined && !isObject(params)) throw new RpcError(-32602, 'params must be an object');
    const result = METHODS[method](params ?? {});
    if (result instanceof Promise) result.then((value) => send({ id, result: value }));
    else send({ id, result });
  } catch (err) {
    if (err instanceof RpcError) return fail(id, err.code, err.message);
    log(err?.stack ?? String(err));
    fail(id, -32603, 'Internal error');
  }
}

let buffer = '';
let skipping = false; // inside a line that was too long

process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (skipping) skipping = false;
    else if (line.length > MAX_LINE) fail(null, -32600, 'Message is too large');
    else handle(line);
  }
  if (buffer.length > MAX_LINE) {
    if (!skipping) fail(null, -32600, 'Message is too large');
    skipping = true;
    buffer = '';
  }
});
// No process.exit: the process ends by itself once pending output has been written.
process.stdin.on('end', () => {
  if (!skipping) handle(buffer);
  buffer = '';
});
process.stdout.on('error', (err) => {
  log(`stdout closed: ${err.code}`);
  process.stdin.destroy();
});
