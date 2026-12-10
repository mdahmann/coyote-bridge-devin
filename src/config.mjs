export const ID = /^[A-Za-z0-9_-]{1,128}$/;
export const CODE = /^[A-Za-z][A-Za-z0-9]{0,30}-[1-9][0-9]{0,15}$/;
const LABEL = /^[a-z][a-z0-9-]{0,39}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const BINDING = /^BRIDGE_BOT_[A-Z][A-Z0-9_]{0,39}_SHA256$/;
export const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fits = (pattern, value) => typeof value === 'string' && pattern.test(value) && !value.endsWith('\n') && !value.endsWith('\r');

export function timestamp(value) {
  if (!fits(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/, value)) return NaN;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return NaN;
  return new Date(time).toISOString() === (value.length === 20 ? value.replace('Z', '.000Z') : value) ? time : NaN;
}

function list(value, max, isValid) {
  if (!Array.isArray(value) || value.length > max || !value.every(isValid) || new Set(value).size !== value.length) throw Error();
  return value;
}

function keys(value, required) {
  return record(value) && Object.keys(value).length === required.length && required.every(key => Object.hasOwn(value, key));
}

function uniqueKeys(text) {
  const objects = [];
  for (const [token, string, colon] of text.matchAll(/("(?:\\.|[^"\\])*")\s*(:)?|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (colon) {
      const key = JSON.parse(string), current = objects.at(-1);
      if (current.has(key)) return false;
      current.add(key);
    }
  }
  return true;
}

function issueSet(value) {
  return value === '*' ? null : new Set(list(value, 128, code => fits(CODE, code) && code === code.toUpperCase()));
}

export function configuration(env) {
  try {
    if (typeof env.BRIDGE_POLICY !== 'string' || env.BRIDGE_POLICY.length > 32_768 ||
      typeof env.BRIDGE_CAPY_API_KEY !== 'string' || !/^[!-~]{1,512}$/.test(env.BRIDGE_CAPY_API_KEY) ||
      typeof env.BRIDGE_RATE_LIMIT?.limit !== 'function') return null;
    const parsed = JSON.parse(env.BRIDGE_POLICY);
    if (!keys(parsed, ['clients', 'routes', 'deniedIssues']) || !uniqueKeys(env.BRIDGE_POLICY)) return null;
    const routes = new Map(), destinations = new Set(), assignedIssues = new Map();
    const denied = new Set(list(parsed.deniedIssues, 128, v => fits(CODE, v) && v === v.toUpperCase()));
    for (const route of list(parsed.routes, 32, record)) {
      if (!keys(route, ['projectId', 'captainThreadId', 'publisherUserIds', 'issueCodes']) ||
        !fits(ID, route.projectId) || !fits(ID, route.captainThreadId) ||
        routes.has(route.projectId) || destinations.has(route.captainThreadId)) return null;
      const publishers = new Set(list(route.publisherUserIds, 16, v => fits(ID, v)));
      const issues = issueSet(route.issueCodes);
      for (const code of issues ?? []) {
        if (denied.has(code) || assignedIssues.has(code)) return null;
        assignedIssues.set(code, route.projectId);
      }
      routes.set(route.projectId, { captain: route.captainThreadId, publishers, issues });
      destinations.add(route.captainThreadId);
    }
    const clients = new Map(), bindings = new Set(), digests = new Set();
    for (const entry of list(parsed.clients, 32, record)) {
      if (!keys(entry, ['id', 'digestBinding', 'expiresAt', 'revoked', 'grants']) ||
        !fits(LABEL, entry.id) || !fits(BINDING, entry.digestBinding) ||
        clients.has(entry.id) || bindings.has(entry.digestBinding) || typeof entry.revoked !== 'boolean') return null;
      const expires = timestamp(entry.expiresAt), digest = env[entry.digestBinding];
      if (!Number.isFinite(expires) || (!entry.revoked && digest === undefined) ||
        (digest !== undefined && (!fits(DIGEST, digest) || digests.has(digest)))) return null;
      const grants = new Map();
      for (const grant of list(entry.grants, 32, record)) {
        if (!keys(grant, ['projectId', 'issueCodes', 'allowProjectHandback']) ||
          !routes.has(grant.projectId) || grants.has(grant.projectId) || typeof grant.allowProjectHandback !== 'boolean') return null;
        grants.set(grant.projectId, { issues: issueSet(grant.issueCodes), allowProjectHandback: grant.allowProjectHandback });
      }
      if (!grants.size) return null;
      clients.set(entry.id, { label: entry.id, digest, revoked: entry.revoked, expires, grants });
      bindings.add(entry.digestBinding);
      if (digest !== undefined) digests.add(digest);
    }
    for (const routeId of routes.keys()) {
      if (![...clients.values()].some(client => client.grants.has(routeId))) return null;
    }
    return routes.size && clients.size ? { routes, denied, clients, assignedIssues } : null;
  } catch {
    return null;
  }
}

export async function sha256hex(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function authenticate(request, config, apiKey) {
  const auth = request.headers.get('Authorization');
  if (auth?.length !== 50 || !/^Bearer /i.test(auth)) return null;
  const token = auth.slice(7);
  if (!fits(TOKEN, token) || token === apiKey) return null;
  const presented = await sha256hex(token);
  let match = null;
  for (const client of config.clients.values()) {
    const digest = client.digest ?? '0'.repeat(64);
    let different = 0;
    for (let i = 0; i < digest.length; i++) different |= digest.charCodeAt(i) ^ presented.charCodeAt(i);
    if (!different && !client.revoked && Date.now() < client.expires) match = client;
  }
  return match;
}
