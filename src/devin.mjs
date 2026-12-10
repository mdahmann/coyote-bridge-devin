import { createMcpHandler, McpServer, ProtocolError } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';
import { CODE, ID, record, sha256hex, timestamp } from './config.mjs';
import { capyApi } from './http.mjs';

const OPEN = '[External task brief v1]', CLOSE = '[/External task brief v1]';
const MAX_AGE = 7 * 24 * 60 * 60 * 1000, MAX_PAGES = 8, MAX_COMMENTS = 512;
const MAX_MESSAGE = 4_000, MAX_BRIEF = 12_000;
const CURSOR = /^[A-Za-z0-9_.~+/=-]{1,384}$/;
const validator = new CfWorkerJsonSchemaValidator();
const isId = value => typeof value === 'string' && ID.test(value) && !/[\r\n]$/.test(value);
const result = (data, isError = false) => ({
  ...(isError ? { isError } : {}),
  content: [{ type: 'text', text: JSON.stringify(data) }],
  structuredContent: data,
});
const failure = (code, extras) => result({ error: { code, ...extras } }, true);

function issueInScope(ctx, projectId, code) {
  const grant = ctx.client.grants.get(projectId);
  if (!grant) return false;
  const route = ctx.policy.routes.get(projectId);
  const assigned = ctx.policy.assignedIssues.get(code);
  return (!assigned || assigned === projectId) &&
    (!route.issues || route.issues.has(code)) && (!grant.issues || grant.issues.has(code));
}

async function issueAllowed(ctx, code) {
  const requested = code.toUpperCase();
  const deny = { error: 'issue_not_permitted' };
  if (ctx.policy.denied.has(requested) || ![...ctx.client.grants.keys()].some(project => issueInScope(ctx, project, requested))) return deny;
  let issue;
  try { issue = await ctx.api('/issues/' + requested); } catch { return deny; }
  if (!record(issue) || !isId(issue.projectId) || !issueInScope(ctx, issue.projectId, requested)) return deny;
  if (issue.code !== requested) return { error: 'issue_identity_unverified' };
  return { issue, route: ctx.policy.routes.get(issue.projectId) };
}

async function brief(ctx, issue, route) {
  const path = '/issues/' + issue.code + '/comments';
  const seenComments = new Set(), seenCursors = new Set();
  const now = Date.now();
  let cursor = null, latest = null, tied = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = await ctx.api(path + (cursor === null ? '' : '?cursor=' + encodeURIComponent(cursor)));
    if (!record(answer) || !Array.isArray(answer.items) || seenComments.size + answer.items.length > MAX_COMMENTS ||
      (Object.hasOwn(answer, 'truncated') && answer.truncated !== false) ||
      (Object.hasOwn(answer, 'hasMore') && typeof answer.hasMore !== 'boolean')) return failure('brief_incomplete');
    if (Object.hasOwn(answer, 'nextCursor') && Object.hasOwn(answer, 'cursor') && answer.nextCursor !== answer.cursor) return failure('brief_incomplete');
    cursor = Object.hasOwn(answer, 'nextCursor') ? answer.nextCursor : Object.hasOwn(answer, 'cursor') ? answer.cursor : null;
    if (cursor !== null && (typeof cursor !== 'string' || !CURSOR.test(cursor) || /[\r\n]$/.test(cursor) || seenCursors.has(cursor))) {
      return failure('brief_incomplete');
    }
    if (Object.hasOwn(answer, 'hasMore') && answer.hasMore !== (cursor !== null)) return failure('brief_incomplete');
    for (const comment of answer.items) {
      if (!record(comment) || !isId(comment.id) || seenComments.has(comment.id) || !record(comment.author) ||
        typeof comment.author.kind !== 'string' || !isId(comment.author.id)) return failure('brief_unverifiable');
      seenComments.add(comment.id);
      const { author } = comment;
      if (author.kind === 'thread' ? author.id !== route.captain : author.kind !== 'user' || !route.publishers.has(author.id)) continue;
      if (typeof comment.body !== 'string' || !Object.hasOwn(comment, 'editedAt')) return failure('brief_unverifiable');
      const body = comment.body.replace(/\r\n?/g, '\n').trim();
      // Markdown hard breaks add spaces before the newline. A withdrawal must
      // still supersede earlier work. Keep interior formatting intact.
      const firstLine = body.split('\n', 1)[0];
      const marked = firstLine.trimEnd() === OPEN;
      if (!marked && comment.editedAt === null) continue;
      const at = timestamp(comment.createdAt);
      if (!Number.isFinite(at) || at > now) return failure('brief_unverifiable');
      if (latest?.at === at) tied = true;
      if (!latest || at > latest.at) {
        latest = { at, body, marked, start: firstLine.length + 1, edited: comment.editedAt !== null, id: comment.id, kind: author.kind };
        tied = false;
      }
    }
    if (cursor === null) break;
    if (page === MAX_PAGES - 1) return failure('brief_incomplete');
    seenCursors.add(cursor);
  }
  if (tied) return failure('brief_ambiguous');
  if (!latest) return result({ code: issue.code, state: { name: issue.state.name }, brief: null });
  if (latest.edited || !latest.marked) return failure('brief_unverifiable');
  const inner = latest.body.endsWith('\n' + CLOSE) ?
    latest.body.slice(latest.start, -(CLOSE.length + 1)).trim() : '';
  if (!inner || inner.length > MAX_BRIEF || inner.includes(OPEN) || inner.includes(CLOSE)) return failure('brief_malformed');
  if (inner !== '[Withdrawn]' && now - latest.at > MAX_AGE) return failure('brief_expired');
  return result({
    code: issue.code, state: { name: issue.state.name },
    brief: inner === '[Withdrawn]' ? null : { commentId: latest.id, publisher: { kind: latest.kind }, text: inner },
  });
}

async function readBrief(ctx, { code }) {
  const checked = await issueAllowed(ctx, code);
  if (checked.error) return failure(checked.error);
  if (typeof checked.issue.state?.name !== 'string' || !checked.issue.state.name.trim() || checked.issue.state.name.length > 128) {
    return failure('issue_unverifiable');
  }
  return brief(ctx, checked.issue, checked.route);
}

const upstreamKey = async (label, projectId, threadId, issueCode, clientKey) =>
  'bridge-' + (await sha256hex(JSON.stringify([label, projectId, threadId, issueCode, clientKey]))).slice(0, 48);

function receipt(data, destination) {
  if (!record(data) || (Object.hasOwn(data, 'status') && data.status !== 'queued') ||
    (Object.hasOwn(data, 'queued') && data.queued !== true) ||
    (Object.hasOwn(data, 'threadId') && data.threadId !== destination) ||
    (Object.hasOwn(data, 'id') && Object.hasOwn(data, 'messageId') && data.id !== data.messageId)) return null;
  if (isId(data.id) && typeof data.deduped === 'boolean') return { messageId: data.id, deduped: data.deduped };
  if (data.status === 'queued' && isId(data.messageId) &&
    (!Object.hasOwn(data, 'deduped') || typeof data.deduped === 'boolean')) {
    return Object.hasOwn(data, 'deduped') ?
      { messageId: data.messageId, deduped: data.deduped } : { messageId: data.messageId };
  }
  return null;
}

async function sendResult(ctx, { code, projectId, threadId, text, clientKey }) {
  if ((code === undefined) === (projectId === undefined)) return failure('routing_source_required');
  if (!text.trim()) return failure('invalid_arguments');
  let route, issueCode = null, project = projectId;
  if (code !== undefined) {
    const checked = await issueAllowed(ctx, code);
    if (checked.error) return failure(checked.error);
    issueCode = checked.issue.code;
    project = checked.issue.projectId;
    route = checked.route;
  } else {
    const grant = ctx.client.grants.get(projectId);
    if (!grant) return failure('project_not_permitted');
    if (!grant.allowProjectHandback) return failure('project_handback_not_permitted');
    route = ctx.policy.routes.get(projectId);
  }
  if (threadId !== undefined && threadId !== route.captain) return failure('destination_not_permitted');
  const key = await upstreamKey(ctx.client.label, project, route.captain, issueCode, clientKey);
  const context = issueCode ?? 'direct project handback';
  if (Date.now() >= ctx.client.expires) return failure('connection_expired');
  try {
    const data = await ctx.api('/threads/' + route.captain + '/message', {
      text: '[Bridge / Devin: ' + ctx.client.label + ' · ' + context + ']\n\n' + text,
      clientKey: key, delivery: 'queue',
    });
    const confirmed = receipt(data, route.captain);
    if (confirmed) return result({ queued: true, ...confirmed, acceptance: 'not_confirmed' });
  } catch {}
  return failure('receipt_unconfirmed', { writeMayHaveSucceeded: true, acceptance: 'not_confirmed' });
}

const asString = pattern => ({ type: 'string', pattern: pattern.source.replace(/\$$/, '(?![\\s\\S])') });
const toolSchema = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const tools = [
  {
    name: 'capy_issue_get',
    description: 'Read the state and latest published external task brief for a known issue. A null brief means none is available.',
    inputSchema: toolSchema({ code: asString(CODE) }, ['code']),
    annotations: { readOnlyHint: true },
    run: readBrief,
  },
  {
    name: 'capy_message_send',
    description: 'Queue a result to the mapped captain for one verified issue, or one project with direct handbacks enabled for this Bot. Reuse the same clientKey for the same result revision and routing context. A queue receipt is not acceptance.',
    inputSchema: toolSchema({
      code: asString(CODE), projectId: asString(ID), threadId: asString(ID), delivery: { const: 'queue' },
      text: { type: 'string', minLength: 1, maxLength: MAX_MESSAGE }, clientKey: asString(ID),
    }, ['text', 'clientKey']),
    annotations: { destructiveHint: false, idempotentHint: true },
    run: sendResult,
  },
];

export function handler(policy, client, apiKey, maxSize) {
  return createMcpHandler(() => {
    const mcp = new McpServer({ name: 'bridge-devin', version: '0.1.0' }, { jsonSchemaValidator: validator });
    mcp.server.registerCapabilities({ tools: { listChanged: false } });
    mcp.server.setRequestHandler('tools/list', () => ({ tools: tools.map(({ run, ...tool }) => tool) }));
    mcp.server.setRequestHandler('tools/call', async request => {
      const tool = tools.find(candidate => candidate.name === request.params?.name);
      if (!tool) throw new ProtocolError(-32602, 'Unknown tool');
      const args = request.params?.arguments ?? {};
      if (!validator.getValidator(tool.inputSchema)(args).valid) return failure('invalid_arguments');
      try {
        const api = capyApi(apiKey, AbortSignal.timeout(Math.min(8_000, Math.max(0, client.expires - Date.now()))));
        return await tool.run({ policy, client, api }, args);
      } catch {
        return failure('upstream_unverified');
      }
    });
    return mcp;
  }, { legacy: 'stateless', responseMode: 'auto', maxRequestBodySize: maxSize, maxSubscriptions: 0, keepAliveMs: 0 });
}
