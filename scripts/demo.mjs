// The real bundled Worker handles the MCP calls. Only the Bot and Capy are simulated.
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import worker from '../dist/worker.js';
import { call, captains, comment, environment, errorCode, fakeApi, marked, outcome } from '../tests/fixtures.mjs';

const api = fakeApi({ mock });
const env = environment();
const code = 'LMP-1';
const path = '/issues/' + code + '/comments';
const brief = comment('review', marked('The limit is 3 attempts. Does attempts > 3 block a fourth try?'));
const read = () => call(worker, env, 'capy_issue_get', { code });
const send = args => call(worker, env, 'capy_message_send', args);

try {
  console.log('\n002 / Bridge / Devin     Local simulation\n');
  api.reads.set(path, { items: [brief] });
  const issue = outcome(await read());
  assert.equal(issue.code, code);
  assert.equal(issue.brief.commentId, brief.id);
  console.log('01  Captain  ', issue.code, '·', issue.brief.text);

  // A scripted answer stands in for the Bot. No model or account is involved.
  const args = { code, clientKey: 'review-r1', text: 'No. After 3 attempts, 3 > 3 is false. Use >= 3 before retrying.' };
  const first = outcome(await send(args));
  assert.equal(first.queued, true);
  assert.equal(first.deduped, false);
  assert.equal(first.acceptance, 'not_confirmed');
  assert.equal(api.writes[0].destination, captains[0]);
  assert.ok(api.writes[0].text.endsWith(args.text));
  console.log('02  Bot      ', args.text);
  console.log('03  Queue    ', first.messageId, '· captain review pending');

  const retry = outcome(await send(args));
  assert.deepEqual(retry, { ...first, deduped: true });
  assert.equal(api.queued.size, 1);
  console.log('04  Retry    ', retry.messageId, '· still one message');

  const denied = await send({ ...args, code: 'LMP-3' });
  assert.equal(errorCode(denied), 'issue_not_permitted');
  assert.equal(api.writes.length, 2);
  console.log('05  Denied    LMP-3 · outside this Bot’s scope');

  api.reads.set(path, { items: [brief, comment('stop', marked('[Withdrawn]'), 1000)] });
  assert.equal(outcome(await read()).brief, null);
  console.log('06  Withdraw ', code, '· no active brief. The queued result stays in the inbox.\n');
} finally {
  mock.restoreAll();
}
