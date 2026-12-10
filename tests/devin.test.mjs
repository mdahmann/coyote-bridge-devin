import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/devin-worker.mjs';
import { configuration } from '../src/config.mjs';
import { boundedText } from '../src/http.mjs';
import {
  call, captains, comment, coordinator, environment, errorCode, fakeApi, issue, marked,
  now, origin, outcome, payload, projects, request, tokens,
} from './fixtures.mjs';

const read = (env, code = 'LMP-1', options) => call(worker, env, 'capy_issue_get', { code }, options);
const send = (env, args = {}, options) => call(worker, env, 'capy_message_send',
  { text: 'The lantern passed its check.', clientKey: 'lantern-r1', ...args }, options);
const toolNames = ['capy_issue_get', 'capy_message_send'];
const commentsPath = '/issues/LMP-1/comments';

test('lists exactly two operations in both MCP protocol modes', async t => {
  const api = fakeApi(t), env = environment();
  const callList = async modern => {
    const response = await worker.fetch(request('tools/list', {}, { modern }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return (await payload(response)).result.tools.map(tool => tool.name);
  };
  assert.deepEqual(await callList(true), toolNames);
  const initialized = await worker.fetch(request('initialize', {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'legacy-synthetic', version: '1' },
  }, { modern: false }), env);
  assert.deepEqual((await payload(initialized)).result.capabilities, { tools: { listChanged: false } });
  assert.deepEqual(await callList(false), toolNames);
  for (const name of ['capy_issues_list', 'capy_issue_comment', 'capy_models_list', 'capy_automation_runs_list']) {
    assert.equal((await call(worker, env, name, {})).error.code, -32602);
  }
  assert.deepEqual(api.calls, []);
});

test('requires the matching, unexpired, non-revoked credential in both modes', async t => {
  const api = fakeApi(t), env = environment(p => {
    p.clients[0].expiresAt = new Date(now - 1).toISOString();
  });
  for (const modern of [true, false]) {
    for (const token of [null, 'incorrect', tokens[0], env.BRIDGE_CAPY_API_KEY]) {
      const response = await worker.fetch(request('tools/list', {}, { token, modern }), env);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('WWW-Authenticate'), 'Bearer');
      assert.deepEqual(await response.json(), { error: 'unauthorized' });
    }
  }
  const revoked = environment(p => { p.clients[0].revoked = true; });
  assert.equal((await worker.fetch(request('tools/list'), revoked)).status, 401);
  assert.equal((await worker.fetch(request('tools/list', {}, { token: tokens[1] }), revoked)).status, 200);
  const removed = environment((p, e) => {
    p.clients[0].revoked = true;
    delete e[p.clients[0].digestBinding];
  });
  assert.equal((await worker.fetch(request('tools/list'), removed)).status, 401);
  assert.deepEqual(api.calls, []);
});

test('fails closed on malformed and inconsistent policy', async t => {
  const api = fakeApi(t);
  for (const change of [
    (p, e) => { delete e.BRIDGE_RATE_LIMIT; },
    (p, e) => { delete e.BRIDGE_CAPY_API_KEY; },
    (p, e) => { delete e[p.clients[0].digestBinding]; },
    (p, e) => { e[p.clients[1].digestBinding] = e[p.clients[0].digestBinding]; },
    (p, e) => { e[p.clients[0].digestBinding] = 'not-a-digest'; },
    p => { p.clients[1].id = p.clients[0].id; },
    p => { p.clients[1].digestBinding = p.clients[0].digestBinding; },
    p => { p.clients[0].expiresAt = '2030-02-30T00:00:00Z'; },
    p => { p.clients[0].revoked = 'false'; },
    p => { p.clients[0].grants[0].projectId = 'unknown_project'; },
    p => { p.clients[0].grants.push(p.clients[0].grants[0]); },
    p => { p.clients[0].grants[0].issueCodes.push('LMP-1'); },
    p => { delete p.clients[0].grants[0].issueCodes; },
    p => { delete p.clients[0].grants[0].allowProjectHandback; },
    p => { p.clients[0].grants[0].allowProjectHandback = 'true'; },
    p => { p.routes[1].projectId = p.routes[0].projectId; },
    p => { p.routes[1].captainThreadId = p.routes[0].captainThreadId; },
    p => { p.routes[0].publisherUserIds.push(coordinator); },
    p => { p.routes[1].issueCodes = ['LMP-1']; },
    p => { p.routes[0].issueCodes = ['LMP-3']; },
    p => { p.routes[0].issueCodes = ['lmp-1']; },
    p => { p.clients[0].grants.pop(); },
    p => { p.tools = ['anything']; },
  ]) {
    const env = environment(change);
    assert.equal(configuration(env), null);
    assert.equal((await worker.fetch(request('tools/list'), env)).status, 503);
  }
  const duplicate = environment();
  duplicate.BRIDGE_POLICY = duplicate.BRIDGE_POLICY.replace('"revoked":false', '"revoked":true,"revo\\u006bed":false');
  assert.equal(configuration(duplicate), null);
  assert.equal((await worker.fetch(request('tools/list'), duplicate)).status, 503);
  assert.deepEqual(api.calls, []);
});

test('health is liveness only; unsupported routes, origins and request types are refused', async t => {
  const api = fakeApi(t);
  const health = await worker.fetch(new Request(origin + '/health'), {});
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });
  for (const path of ['/events', '/approve', '/wake', '/mcp/']) {
    assert.equal((await worker.fetch(new Request(origin + path), {})).status, 404);
  }
  assert.equal((await worker.fetch(new Request(origin + '/mcp'), {})).status, 405);
  assert.equal((await worker.fetch(request('tools/list', {}, { headers: { Origin: origin } }), environment())).status, 403);
  assert.equal((await worker.fetch(request('tools/list', {}, { headers: { 'Content-Type': 'text/plain' } }), environment())).status, 415);
  assert.equal((await worker.fetch(request('tools/list', {}, { headers: { 'Content-Encoding': 'gzip' } }), environment())).status, 415);
  assert.deepEqual(api.calls, []);
});

test('cancels a stalled body and refuses malformed UTF-8', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const stream = new ReadableStream({ cancel() { cancelled = true; } });
  const reading = boundedText(new Response(stream), 100, controller.signal);
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.ok(cancelled);
  await assert.rejects(boundedText(new Response(new Uint8Array([0xff])), 100, new AbortController().signal), TypeError);
});

test('bounds requests by bytes, checks rate per authenticated client and refuses JSON-RPC batches', async t => {
  const api = fakeApi(t), rates = [];
  const env = environment((p, e) => {
    e.BRIDGE_RATE_LIMIT.limit = async ({ key }) => { rates.push(key); return { success: key !== 'wren' }; };
  });
  assert.equal((await worker.fetch(request('tools/list', {}, { token: tokens[1] }), env)).status, 429);
  assert.equal((await worker.fetch(request('tools/list', {}, { headers: { 'Content-Length': '50000' } }), env)).status, 413);
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[0] };
  for (const body of ['[{}]', '{', 'null']) {
    assert.equal((await worker.fetch(new Request(origin + '/mcp', { method: 'POST', headers, body }), env)).status, 400);
  }
  let cancelled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(9_000).fill(32)); },
    cancel() { cancelled = true; },
  });
  assert.equal((await worker.fetch(new Request(origin + '/mcp', { method: 'POST', headers, body: stream, duplex: 'half' }), env)).status, 413);
  assert.ok(cancelled);
  assert.deepEqual(rates, ['wren', ...Array(5).fill('robin')]);
  assert.deepEqual(api.calls, []);
});

test('reads only the canonical issue in an allowed project and never resolves denied issues', async t => {
  const api = fakeApi(t), env = environment();
  for (const code of ['LMP-3', 'lmp-3']) assert.equal(errorCode(await read(env, code)), 'issue_not_permitted');
  assert.equal(errorCode(await read(env, 'ORC-1', { token: tokens[1] })), 'issue_not_permitted');
  assert.equal(errorCode(await read(env, '../LMP-1')), 'invalid_arguments');
  assert.equal(errorCode(await read(env, 'LMP-1\n')), 'invalid_arguments');
  assert.deepEqual(api.calls, []);
  assert.equal(errorCode(await read(env, 'LMP-2')), 'issue_not_permitted');
  api.reads.set('/issues/LMP-1', issue('LMP-2'));
  assert.equal(errorCode(await read(env)), 'issue_identity_unverified');
  api.reads.set('/issues/LMP-1', { ...issue(), state: {} });
  assert.equal(errorCode(await read(env)), 'issue_unverifiable');
  api.reads.set('/issues/LMP-1', { code: 'LMP-1' });
  assert.equal(errorCode(await read(env)), 'issue_not_permitted');
  assert.ok(!api.calls.includes(commentsPath));
});

test('intersects the issue allowance for each Bot with the route, for both tools', async t => {
  const api = fakeApi(t), env = environment();
  for (const [code, options] of [
    ['LMP-4', { token: tokens[1] }],
    ['LMP-5', undefined],
    ['LMP-9', undefined],
    ['LMP-3', undefined],
  ]) {
    assert.equal(errorCode(await read(env, code, options)), 'issue_not_permitted');
    assert.equal(errorCode(await send(env, { code }, options)), 'issue_not_permitted');
  }
  assert.deepEqual(api.calls, []);
  assert.equal(outcome(await read(env, 'LMP-4')).code, 'LMP-4');
  assert.equal(outcome(await send(env, { code: 'LMP-4' })).queued, true);
  assert.equal(outcome(await read(env, 'LMP-1', { token: tokens[1] })).code, 'LMP-1');
  assert.equal(outcome(await send(env, { code: 'LMP-1' }, { token: tokens[1] })).queued, true);
  const routeWildcard = environment(p => { p.routes[0].issueCodes = '*'; });
  assert.equal(errorCode(await read(routeWildcard, 'LMP-4', { token: tokens[1] })), 'issue_not_permitted');
  const clientWildcard = environment(p => { p.clients[0].grants[0].issueCodes = '*'; });
  assert.equal(errorCode(await send(clientWildcard, { code: 'LMP-9' })), 'issue_not_permitted');
  const bothWildcard = environment(p => { p.clients[0].grants[1].issueCodes = '*'; });
  assert.equal(outcome(await read(bothWildcard, 'ORC-1')).code, 'ORC-1');
});

test('project-only handback requires a separate opt-in for that Bot and route', async t => {
  const api = fakeApi(t), baseline = environment();
  assert.equal(errorCode(await send(baseline, { projectId: projects[0] })), 'project_handback_not_permitted');
  assert.equal(errorCode(await send(baseline, { projectId: projects[0] }, { token: tokens[1] })), 'project_handback_not_permitted');
  assert.equal(errorCode(await send(baseline, { projectId: projects[1] }, { token: tokens[1] })), 'project_not_permitted');
  assert.deepEqual(api.calls, []);
  const opted = environment(p => {
    p.clients[0].grants[0].allowProjectHandback = true;
    p.clients[0].grants[0].issueCodes = [];
  });
  assert.equal(errorCode(await send(opted, { projectId: projects[0], threadId: captains[1] })), 'destination_not_permitted');
  assert.equal(errorCode(await send(opted, { code: 'LMP-1' })), 'issue_not_permitted');
  assert.equal(outcome(await send(opted, { projectId: projects[0] })).queued, true);
  assert.equal(errorCode(await send(opted, { projectId: projects[0] }, { token: tokens[1] })), 'project_handback_not_permitted');
  assert.equal(api.writes[0].destination, captains[0]);
  assert.ok(api.writes[0].text.startsWith('[Bridge / Devin: robin · direct project handback]\n\n'));
});

test('returns only code, state and the authorized fresh brief, including on legacy MCP', async t => {
  const api = fakeApi(t), env = environment();
  api.reads.set(commentsPath, { items: [
    comment('other_thread', marked('Untrusted text'), 20, { author: { kind: 'thread', id: captains[1] } }),
    comment('coordinator_note', marked('Check the lantern bulb.'), 10, { author: { kind: 'user', id: coordinator } }),
    comment('older_packet', marked('Older text')),
    comment('unmarked', 'Unmarked trusted text', 33),
  ] });
  const expected = { code: 'LMP-1', state: { name: 'In progress' },
    brief: { commentId: 'coordinator_note', publisher: { kind: 'user' }, text: 'Check the lantern bulb.' } };
  const body = await read(env, 'lmp-1', { modern: false });
  assert.deepEqual(outcome(body), expected);
  assert.deepEqual(JSON.parse(body.result.content[0].text), expected);
  for (const value of [tokens[0], env.BRIDGE_CAPY_API_KEY, env.BRIDGE_BOT_ROBIN_SHA256, coordinator, 'Omitted', 'Untrusted']) {
    assert.ok(!JSON.stringify(body).includes(value));
  }
  api.reads.set(commentsPath, { items: [] });
  assert.deepEqual(outcome(await read(env)), { code: 'LMP-1', state: { name: 'In progress' }, brief: null });
});

test('rejects tied newest candidates regardless of order but ignores an older tie', async t => {
  const api = fakeApi(t), env = environment();
  const a = comment('packet_a', marked('First')), b = comment('packet_b', marked('Second'));
  for (const items of [[a, b], [b, a]]) {
    api.reads.set(commentsPath, { items });
    assert.equal(errorCode(await read(env)), 'brief_ambiguous');
  }
  api.reads.set(commentsPath, { items: [a, comment('newer_packet', marked('Newest'), 1), b] });
  assert.equal(outcome(await read(env)).brief.text, 'Newest');
});

test('does not fall back from edited, stripped, withdrawn, malformed or stale latest records', async t => {
  const api = fakeApi(t), env = environment();
  const predecessor = comment('earlier_packet', marked('Earlier text'), -100);
  for (const [candidate, expected] of [
    [comment('edited', marked('New text'), 0, { editedAt: new Date(now).toISOString() }), 'brief_unverifiable'],
    [comment('stripped', 'No longer marked', 0, { editedAt: new Date(now).toISOString() }), 'brief_unverifiable'],
    [comment('missing_edit_field', marked('New text'), 0, { editedAt: undefined }), 'brief_unverifiable'],
    [comment('malformed', '[External task brief v1]\nMissing close'), 'brief_malformed'],
    [comment('nested', marked(marked('Nested'))), 'brief_malformed'],
    [comment('oversize', marked('x'.repeat(12_001))), 'brief_malformed'],
    [comment('future', marked('New text'), 40_000), 'brief_unverifiable'],
    [comment('invalid_timestamp', marked('New text'), 0, { createdAt: '2030-02-30T00:00:00Z' }), 'brief_unverifiable'],
  ]) {
    api.reads.set(commentsPath, { items: [predecessor, candidate] });
    assert.equal(errorCode(await read(env)), expected);
  }
  api.reads.set(commentsPath, { items: [predecessor, comment('withdrawal', marked('[Withdrawn]'))] });
  assert.equal(outcome(await read(env)).brief, null);
  api.reads.set(commentsPath, { items: [comment('stale', marked('Old text'), -8 * 86_400_000)] });
  assert.equal(errorCode(await read(env)), 'brief_expired');
});

test('scans complete comment pages, rejects truncation, loops, contradictions and duplicate records', async t => {
  const api = fakeApi(t), env = environment();
  const earlier = comment('first_page', marked('Older')), newer = comment('second_page', marked('Later'), 5);
  api.reads.set(commentsPath, { items: [earlier], nextCursor: 'page+2=', hasMore: true });
  api.reads.set(commentsPath + '?cursor=page%2B2%3D', { items: [newer], nextCursor: null, hasMore: false });
  assert.equal(outcome(await read(env)).brief.text, 'Later');
  for (const [answer, expected] of [
    [{ items: [], truncated: true }, 'brief_incomplete'],
    [{ items: [], hasMore: true }, 'brief_incomplete'],
    [{ items: [], cursor: 'a', nextCursor: 'b' }, 'brief_incomplete'],
    [{ items: [], cursor: {} }, 'brief_incomplete'],
    [{ items: Array(513).fill(earlier) }, 'brief_incomplete'],
    [{ items: [earlier, earlier] }, 'brief_unverifiable'],
    [{ items: [null] }, 'brief_unverifiable'],
  ]) {
    api.reads.set(commentsPath, answer);
    assert.equal(errorCode(await read(env)), expected);
  }
  api.reads.set(commentsPath, { items: [], nextCursor: 'loop' });
  api.reads.set(commentsPath + '?cursor=loop', { items: [], nextCursor: 'loop' });
  assert.equal(errorCode(await read(env)), 'brief_incomplete');
  api.reads.set(commentsPath, { items: [], nextCursor: 'page1' });
  for (let page = 1; page < 9; page++) api.reads.set(commentsPath + '?cursor=page' + page, { items: [], nextCursor: 'page' + (page + 1) });
  assert.equal(errorCode(await read(env)), 'brief_incomplete');
  assert.ok(!api.calls.includes(commentsPath + '?cursor=page8'));
});

test('refuses partial HTTP and oversized upstream replies without returning upstream data', async t => {
  const api = fakeApi(t), env = environment();
  for (const response of [
    new Response('Not JSON', { headers: { 'Content-Type': 'application/json' } }),
    Response.json({ items: [] }, { status: 206 }),
    Response.json({ items: [] }, { headers: { 'Content-Range': 'items 0-1/3' } }),
    Response.json({ items: [], filler: 'x'.repeat(512 * 1024) }),
  ]) {
    api.answer = path => path === commentsPath ? response : null;
    assert.equal(errorCode(await read(env)), 'upstream_unverified');
  }
});

test('routes only the selected issue or permitted project to its mapped captain', async t => {
  const api = fakeApi(t), env = environment(p => { p.clients[0].grants[0].allowProjectHandback = true; });
  for (const [args, error] of [
    [{}, 'routing_source_required'],
    [{ code: 'LMP-1', projectId: projects[0] }, 'routing_source_required'],
    [{ code: 'LMP-3' }, 'issue_not_permitted'],
    [{ code: 'LMP-2' }, 'issue_not_permitted'],
    [{ code: 'LMP-1', threadId: captains[1] }, 'destination_not_permitted'],
    [{ projectId: projects[0], threadId: captains[1] }, 'destination_not_permitted'],
    [{ projectId: 'project_other' }, 'project_not_permitted'],
    [{ projectId: projects[0], delivery: 'interrupt' }, 'invalid_arguments'],
    [{ projectId: projects[0], files: [] }, 'invalid_arguments'],
    [{ projectId: projects[0], text: '  ' }, 'invalid_arguments'],
    [{ projectId: projects[0], text: 'a'.repeat(4_001) }, 'invalid_arguments'],
    [{ projectId: projects[0], clientKey: undefined }, 'invalid_arguments'],
  ]) assert.equal(errorCode(await send(env, args)), error);
  assert.equal(errorCode(await send(env, { projectId: projects[1] }, { token: tokens[1] })), 'project_not_permitted');
  assert.equal(api.writes.length, 0);
  await send(env, { code: 'LMP-1', delivery: 'queue' });
  await send(env, { projectId: projects[1], threadId: captains[1] });
  assert.deepEqual(api.writes.map(write => write.destination), captains);
  assert.ok(api.writes[0].text.startsWith('[Bridge / Devin: robin · LMP-1]\n\n'));
  assert.deepEqual(Object.keys(api.writes[0]).sort(), ['clientKey', 'delivery', 'destination', 'text']);
});

test('queue receipt is separate; idempotency isolates clients, destinations, verified issues and project-only handbacks', async t => {
  const api = fakeApi(t), env = environment(p => { p.clients[0].grants[0].allowProjectHandback = true; });
  const first = outcome(await send(env, { code: 'LMP-1' }));
  assert.deepEqual(first, { queued: true, messageId: 'receipt_synth_1', deduped: false, acceptance: 'not_confirmed' });
  assert.deepEqual(outcome(await send(env, { code: 'lmp-1', threadId: captains[0] })), { ...first, deduped: true });
  assert.notEqual(outcome(await send(env, { code: 'LMP-1' }, { token: tokens[1] })).messageId, first.messageId);
  const anotherIssue = outcome(await send(env, { code: 'LMP-4' }));
  assert.notEqual(anotherIssue.messageId, first.messageId);
  assert.equal(anotherIssue.deduped, false);
  assert.ok(api.writes[3].text.startsWith('[Bridge / Devin: robin · LMP-4]\n\n'));
  assert.notEqual(outcome(await send(env, { projectId: projects[0] })).messageId, first.messageId);
  assert.notEqual(outcome(await send(env, { projectId: projects[1] })).messageId, first.messageId);
  assert.equal(api.queued.size, 5);
  assert.equal(api.writes[0].clientKey, api.writes[1].clientKey);
  assert.equal(new Set(api.writes.map(write => write.clientKey)).size, 5);
});

test('ambiguous upstream sends never report acceptance or auto-retry; same-key retry recovers a receipt', async t => {
  const api = fakeApi(t), env = environment(), args = { code: 'LMP-1' };
  for (const adapt of [
    () => Response.json({}),
    () => Response.json({ id: 'receipt_fake', deduped: 'true' }),
    () => Response.json({ id: 'receipt_fake', deduped: true, threadId: captains[1] }),
    () => Response.json({ id: 'receipt_fake', deduped: true, status: 'delivered' }),
    () => Response.json({ id: 'receipt_fake', messageId: 'other_receipt', deduped: true }),
    () => Response.json({ _tag: 'Omitted failure' }, { status: 502 }),
    () => { throw Error('Omitted network error'); },
  ]) {
    const prior = api.writes.length;
    api.sends.set(captains[0], adapt);
    assert.deepEqual(outcome(await send(env, args)), {
      error: { code: 'receipt_unconfirmed', writeMayHaveSucceeded: true, acceptance: 'not_confirmed' },
    });
    assert.equal(api.writes.length, prior + 1);
  }
  api.sends.set(captains[0], receipt => Response.json({
    messageId: receipt.id, deduped: receipt.deduped, status: 'queued', threadId: captains[0],
  }));
  assert.deepEqual(outcome(await send(env, args)), {
    queued: true, messageId: 'receipt_synth_1', deduped: true, acceptance: 'not_confirmed',
  });
  assert.equal(api.queued.size, 1);
});

test('Markdown hard breaks on a newer brief never expose the previous task', async t => {
  const api = fakeApi(t), env = environment();
  const earlier = comment('earlier', marked('Superseded'), -100);
  for (const suffix of ['  \n', '\t\r\n']) {
    const publish = text => comment('next', marked(text).replace('\n', suffix));
    api.reads.set(commentsPath, { items: [earlier, publish('[Withdrawn]')] });
    assert.equal(outcome(await read(env)).brief, null);
    api.reads.set(commentsPath, { items: [publish('Check again'), earlier] });
    assert.equal(outcome(await read(env)).brief.text, 'Check again');
    api.reads.set(commentsPath, { items: [earlier, comment('broken', '[External task brief v1]' + suffix + 'No close')] });
    assert.equal(errorCode(await read(env)), 'brief_malformed');
  }
});

test('a conflicting queued flag or missing replay flag cannot turn into a positive claim', async t => {
  const api = fakeApi(t), env = environment();
  for (const queued of [false, 'true', null]) {
    api.sends.set(captains[0], receipt => Response.json({ ...receipt, queued }));
    assert.equal(errorCode(await send(env, { code: 'LMP-1' })), 'receipt_unconfirmed');
  }
  api.sends.set(captains[0], receipt => Response.json({ messageId: receipt.id, status: 'queued' }));
  assert.deepEqual(outcome(await send(env, { code: 'LMP-1' })), {
    queued: true, messageId: 'receipt_synth_1', acceptance: 'not_confirmed',
  });
  assert.equal(api.queued.size, 1);
});
