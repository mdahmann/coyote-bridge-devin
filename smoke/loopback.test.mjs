import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import test from 'node:test';
import worker from '../dist/worker.js';
import { comment, environment, fakeApi, marked, outcome, payload, request } from '../tests/fixtures.mjs';

test('built Worker serves a full brief-to-queue handoff over loopback with no remote traffic', async t => {
  const loopbackFetch = globalThis.fetch.bind(globalThis);
  const api = fakeApi(t), env = environment(), diagnostics = [];
  t.mock.method(console, 'warn', (...args) => diagnostics.push(args));
  t.mock.method(console, 'error', (...args) => diagnostics.push(args));
  t.mock.method(console, 'log', (...args) => diagnostics.push(args));
  api.reads.set('/issues/LMP-1/comments', { items: [comment('lamp_brief', marked('Check the lantern bulb.'))] });
  const server = createServer(async (incoming, outgoing) => {
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) headers.set(name, value);
      const response = await worker.fetch(new Request('http://127.0.0.1' + incoming.url, {
        method: incoming.method, headers, ...(incoming.method === 'POST' ?
          { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
      }), env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = async (method, params) => {
    const wire = request(method, params);
    const response = await loopbackFetch(new Request(base + '/mcp', wire));
    assert.equal(response.status, 200);
    return payload(response);
  };
  const call = (name, args) => post('tools/call', { name, arguments: args });

  assert.deepEqual(await (await loopbackFetch(base + '/health')).json(), { status: 'ok' });
  assert.deepEqual((await post('tools/list')).result.tools.map(tool => tool.name), ['capy_issue_get', 'capy_message_send']);
  assert.deepEqual(outcome(await call('capy_issue_get', { code: 'LMP-1' })), {
    code: 'LMP-1', state: { name: 'In progress' },
    brief: { commentId: 'lamp_brief', publisher: { kind: 'thread' }, text: 'Check the lantern bulb.' },
  });
  const args = { code: 'LMP-1', text: 'The lantern bulb works.', clientKey: 'lamp-smoke-r1' };
  const result = outcome(await call('capy_message_send', args));
  assert.deepEqual(result, { queued: true, messageId: 'receipt_synth_1', deduped: false, acceptance: 'not_confirmed' });
  assert.deepEqual(outcome(await call('capy_message_send', args)), { ...result, deduped: true });
  assert.equal(api.queued.size, 1);
  assert.ok(api.writes[0].text.startsWith('[Bridge / Devin: robin · LMP-1]\n\n'));
  assert.deepEqual(diagnostics, []);
});
