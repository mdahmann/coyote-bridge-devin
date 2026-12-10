export class BodyLimit extends Error {}

export async function boundedText(message, max, signal) {
  const length = message.headers.get('Content-Length');
  if (length !== null && (!/^\d{1,12}$/.test(length) || Number(length) > max)) {
    void message.body?.cancel().catch(() => {});
    throw new BodyLimit();
  }
  if (!message.body) return '';
  const reader = message.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', abort, { once: true });
  let size = 0, text = '';
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > max) throw new BodyLimit();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => {});
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }
}

export function json(data, status = 200, headers) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export function capyApi(key, signal) {
  return async (path, body) => {
    const headers = new Headers({ Authorization: 'Bearer ' + key, Accept: 'application/json' });
    if (body !== undefined) headers.set('Content-Type', 'application/json');
    const response = await fetch('https://api.capy.ai/api/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
      headers,
      redirect: 'error',
      signal,
    });
    if (!response.ok || !/^application\/json\b/i.test(response.headers.get('Content-Type') ?? '') ||
      response.headers.has('Content-Range') || response.status === 206) {
      void response.body?.cancel().catch(() => {});
      throw Error();
    }
    return JSON.parse(await boundedText(response, 512 * 1024, signal));
  };
}
