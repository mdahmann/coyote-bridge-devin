import { authenticate, configuration } from './config.mjs';
import { handler } from './devin.mjs';
import { BodyLimit, boundedText, json } from './http.mjs';

const MAX_BODY = 32 * 1024;
const MCP_HEADERS = ['Accept', 'Content-Type', 'MCP-Protocol-Version', 'MCP-Method', 'MCP-Name'];

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return request.method === 'GET' ? json({ status: 'ok' }) :
      json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
    if (pathname !== '/mcp') return json({ error: 'not_found' }, 404);
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' });
    if (request.headers.has('Origin')) return json({ error: 'origin_not_permitted' }, 403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '') ||
      request.headers.has('Content-Encoding')) return json({ error: 'unsupported_media_type' }, 415);
    try {
      const policy = configuration(env);
      if (!policy) return json({ error: 'service_unavailable' }, 503);
      const client = await authenticate(request, policy, env.BRIDGE_CAPY_API_KEY);
      if (!client) return json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
      const rate = await env.BRIDGE_RATE_LIMIT.limit({ key: client.label });
      if (rate?.success === false) return json({ error: 'rate_limited' }, 429);
      if (rate?.success !== true) return json({ error: 'service_unavailable' }, 503);
      let text, envelope;
      try {
        text = await boundedText(request, MAX_BODY, AbortSignal.timeout(5_000));
        envelope = JSON.parse(text);
      } catch (error) {
        if (error instanceof BodyLimit) return json({ error: 'request_too_large' }, 413);
        if (error instanceof SyntaxError || error instanceof TypeError) return json({ error: 'invalid_request' }, 400);
        if (error?.name === 'TimeoutError') return json({ error: 'request_timeout' }, 408);
        throw error;
      }
      if (envelope === null || typeof envelope !== 'object' || Array.isArray(envelope)) return json({ error: 'invalid_request' }, 400);
      if (Date.now() >= client.expires) return json({ error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
      const headers = new Headers();
      for (const name of MCP_HEADERS) if (request.headers.has(name)) headers.set(name, request.headers.get(name));
      const response = await handler(policy, client, env.BRIDGE_CAPY_API_KEY, MAX_BODY).fetch(
        new Request(request.url, { method: 'POST', headers, body: text }),
      );
      const responseHeaders = new Headers(response.headers);
      responseHeaders.set('Cache-Control', 'no-store');
      return new Response(response.body, { status: response.status, headers: responseHeaders });
    } catch {
      return json({ error: 'service_unavailable' }, 503);
    }
  },
};
