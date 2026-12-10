import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

export const projects = ['project_lantern', 'project_orchard'];
export const captains = ['thread_lantern_keeper', 'thread_orchard_keeper'];
export const coordinator = 'actor_lantern_coordinator';
export const origin = 'https://bridge.example.invalid';
const bindings = ['BRIDGE_BOT_ROBIN_SHA256', 'BRIDGE_BOT_WREN_SHA256'];
export const tokens = bindings.map(() => randomBytes(32).toString('base64url'));
const upstreamKey = randomBytes(32).toString('base64url');
export const now = Date.now();
export const policy = {
  clients: [
    { id: 'robin', digestBinding: bindings[0], expiresAt: new Date(now + 60 * 60 * 1000).toISOString(), revoked: false, grants: [
      { projectId: projects[0], issueCodes: ['LMP-1', 'LMP-2', 'LMP-4', 'LMP-9'], allowProjectHandback: false },
      { projectId: projects[1], issueCodes: ['ORC-1'], allowProjectHandback: true },
    ] },
    { id: 'wren', digestBinding: bindings[1], expiresAt: new Date(now + 60 * 60 * 1000).toISOString(), revoked: false, grants: [
      { projectId: projects[0], issueCodes: ['LMP-1'], allowProjectHandback: false },
    ] },
  ],
  routes: [
    { projectId: projects[0], captainThreadId: captains[0], publisherUserIds: [coordinator], issueCodes: ['LMP-1', 'LMP-2', 'LMP-4', 'LMP-5'] },
    { projectId: projects[1], captainThreadId: captains[1], publisherUserIds: [], issueCodes: '*' },
  ],
  deniedIssues: ['LMP-3'],
};

export function environment(change = () => {}) {
  const draft = structuredClone(policy);
  const env = {
    BRIDGE_CAPY_API_KEY: upstreamKey,
    BRIDGE_RATE_LIMIT: { async limit() { return { success: true }; } },
    ...Object.fromEntries(bindings.map((name, i) => [name, createHash('sha256').update(tokens[i]).digest('hex')])),
  };
  change(draft, env);
  env.BRIDGE_POLICY = JSON.stringify(draft);
  return env;
}

export function issue(code = 'LMP-1', projectId = projects[0]) {
  return { code, projectId, title: 'Omitted title', description: 'Omitted description', files: ['Omitted file'], state: { name: 'In progress', id: 'Omitted state ID' } };
}

export function marked(text) {
  return '[External task brief v1]\n' + text + '\n[/External task brief v1]';
}

export function comment(id, body, offset = 0, attributes = {}) {
  return {
    id, body, author: { kind: 'thread', id: captains[0] }, createdAt: new Date(now - 30_000 + offset).toISOString(),
    editedAt: null, ...attributes,
  };
}

export function fakeApi(t) {
  const api = { calls: [], reads: new Map(), sends: new Map(), queued: new Map(), answer: null, writes: [] };
  api.reads.set('/issues/LMP-1', issue());
  api.reads.set('/issues/LMP-1/comments', { items: [] });
  api.reads.set('/issues/LMP-2', issue('LMP-2', projects[1]));
  api.reads.set('/issues/LMP-4', issue('LMP-4'));
  api.reads.set('/issues/LMP-4/comments', { items: [] });
  api.reads.set('/issues/ORC-1', issue('ORC-1', projects[1]));
  api.reads.set('/issues/ORC-1/comments', { items: [] });
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.capy.ai');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.get('Authorization'), 'Bearer ' + upstreamKey);
    assert.ok(init.signal instanceof AbortSignal);
    const path = url.pathname.slice('/api/v1'.length) + url.search;
    assert.ok(url.pathname.startsWith('/api/v1/'));
    api.calls.push(path);
    if (api.answer) {
      const response = api.answer(path, init);
      if (response) return response;
    }
    if (init.method === 'GET') return api.reads.has(path) ?
      Response.json(api.reads.get(path)) : Response.json({ internal: 'Omitted error details' }, { status: 404 });
    const match = /^\/threads\/([^/]+)\/message$/.exec(path);
    assert.ok(match);
    const body = JSON.parse(init.body);
    assert.equal(body.delivery, 'queue');
    const digest = match[1] + '/' + body.clientKey, deduped = api.queued.has(digest);
    if (!deduped) api.queued.set(digest, 'receipt_synth_' + (api.queued.size + 1));
    api.writes.push({ destination: match[1], ...body });
    const receipt = { id: api.queued.get(digest), deduped };
    return api.sends.has(match[1]) ? api.sends.get(match[1])(receipt) : Response.json(receipt);
  });
  return api;
}

const modernVersion = '2026-07-28';
const meta = {
  'io.modelcontextprotocol/protocolVersion': modernVersion,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'synthetic-client', version: '1' },
};

export function request(method, params = {}, options = {}) {
  const { token = tokens[0], modern = true, headers = {} } = options;
  const postHeaders = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (token) postHeaders.Authorization = 'Bearer ' + token;
  if (modern) {
    postHeaders['MCP-Protocol-Version'] = modernVersion;
    postHeaders['MCP-Method'] = method;
    if (method === 'tools/call') postHeaders['MCP-Name'] = params.name;
  }
  return new Request(origin + '/mcp', {
    method: 'POST', headers: { ...postHeaders, ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: modern ? { ...params, _meta: meta } : params }),
  });
}

export async function payload(response) {
  const text = await response.text();
  return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text);
}

export async function call(worker, env, name, args, options) {
  const response = await worker.fetch(request('tools/call', { name, arguments: args }, options), env);
  assert.equal(response.status, 200);
  return payload(response);
}

export const outcome = response => response.result?.structuredContent;
export const errorCode = response => outcome(response)?.error?.code;
