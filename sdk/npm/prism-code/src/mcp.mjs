/**
 * A running app as one tool for an agent, over the Model Context Protocol on standard input and output: one JSON-RPC 2.0
 * message a line. The caller has judged the holo already (`prism-code run <app> --mcp`); nothing here judges it again.
 * Pure but for the streams it is given. Imports nothing.
 */

/** The protocol revisions answered, newest first. A client that asks for another is told the newest. */
export const MCP_VERSIONS = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);

const EXAMPLES_SHOWN = 5;
const EXAMPLE_LENGTH = 200;
const decoder = () => new TextDecoder('utf-8', { fatal: true });

/** The bytes as text, or null when they are not text, or not bytes. */
function textOf(bytes) {
  if (!(bytes instanceof Uint8Array)) return null;
  try {
    return decoder().decode(bytes);
  } catch {
    return null;
  }
}

/** The app as a tool. Its examples are the model's own, so an agent sees what a request looks like before it asks. */
export function appTool(app, { checked = false } = {}) {
  const name = String(app.name ?? 'app').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'app';
  const examples = (app.vectors ?? [])
    .map((v) => [textOf(v.request), textOf(v.response)])
    .filter(([request, response]) => request !== null && response !== null && request.length <= EXAMPLE_LENGTH && response.length <= EXAMPLE_LENGTH)
    .slice(0, EXAMPLES_SHOWN)
    .map(([request, response]) => `${JSON.stringify(request)} answers ${JSON.stringify(response)}`);
  const said = [`Ask the Prism app ${JSON.stringify(name)} one request and get its answer.`];
  said.push(checked ? 'The app passed its check before this tool started.' : 'The app did not pass a check: it runs unverified.');
  if (examples.length > 0) said.push(`Examples from its model: ${examples.join('; ')}.`);
  const limit = app.limits?.request;
  return {
    name,
    description: said.join(' '),
    inputSchema: {
      type: 'object',
      properties: { request: { type: 'string', description: `The request, as text${limit ? `, at most ${limit} bytes` : ''}` } },
      required: ['request'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: app.world?.pure === true, openWorldHint: app.world?.pure !== true },
  };
}

/** Answer one message. Resolves the response to send, or null for a notification. */
export function answerer(app, { version, checked = false }) {
  const tool = appTool(app, { checked });
  const calls = {
    initialize: (params) => ({
      protocolVersion: MCP_VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : MCP_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: `prism-${tool.name}`, version },
    }),
    ping: () => ({}),
    'tools/list': () => ({ tools: [tool] }),
    'tools/call': async (params) => {
      if (params?.name !== tool.name) throw Object.assign(new Error(`there is no tool ${JSON.stringify(params?.name ?? null)}; the one tool is ${tool.name}`), { rpc: -32602 });
      const given = params.arguments;
      const told = (text, isError) => ({ content: [{ type: 'text', text }], isError });
      if (typeof given?.request !== 'string' || Object.keys(given).length !== 1) return told('give one argument, "request", as text', true);
      try {
        const text = textOf(await app.dispatch(new TextEncoder().encode(given.request)));
        return text === null ? told('the app answered with bytes that are not text', true) : told(text, false);
      } catch (error) {
        return told(`${error.code ?? error.name}: ${error.message}`, true);
      }
    },
  };
  return async (message) => {
    const id = message?.id;
    const refused = (code, text) => ({ jsonrpc: '2.0', id: typeof id === 'string' || typeof id === 'number' ? id : null, error: { code, message: text } });
    if (message === null || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return refused(-32600, 'not a JSON-RPC 2.0 request');
    if (id === undefined) return null;
    if (!Object.hasOwn(calls, message.method)) return refused(-32601, `this server has no method ${message.method}`);
    try {
      return { jsonrpc: '2.0', id, result: await calls[message.method](message.params) };
    } catch (error) {
      return refused(error.rpc ?? -32603, error.message);
    }
  };
}

/** Longest line read, so that a client that never ends a line cannot fill this machine's memory. */
const LINE_LIMIT = 4 * 1024 * 1024;

/** Answer every line of `input` on `output`, in the order asked, until the input ends. */
export async function serveMcp(app, { input, output, version, checked = false }) {
  const answer = answerer(app, { version, checked });
  const send = (message) => new Promise((done) => { output.write(`${JSON.stringify(message)}\n`, () => done()); });
  const line = async (text) => {
    if (text.trim() === '') return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'the line is not JSON' } });
    }
    const response = await answer(message);
    if (response) await send(response);
  };
  input.setEncoding('utf8');
  let rest = '';
  for await (const chunk of input) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const text of lines) await line(text);
    if (rest.length > LINE_LIMIT) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'the line is too long' } });
  }
  await line(rest);
}
