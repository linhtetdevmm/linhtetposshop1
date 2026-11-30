import type { IncomingMessage, ServerResponse } from 'http';

interface VercelReq extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_SUPABASE_PREFIXES = [
  'auth/v1',
  'rest/v1',
  'storage/v1',
  'functions/v1',
  'graphql/v1',
];

const FORWARDED_REQUEST_HEADERS = [
  'apikey',
  'authorization',
  'content-type',
  'accept',
  'accept-profile',
  'content-profile',
  'prefer',
  'range',
  'x-client-info',
  'x-supabase-api-version',
  'if-match',
  'if-none-match',
  'cache-control',
  'x-upsert',
];

const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-range',
  'preference-applied',
  'x-total-count',
  'cache-control',
  'etag',
  'location',
];

function cleanEnvUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isDisallowedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '[::1]' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^169\.254\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) {
    return true;
  }
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getValidatedSupabaseBaseUrl(): URL | null {
  const raw = [
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  ]
    .map(cleanEnvUrl)
    .find(Boolean);

  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isDisallowedHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveSameOriginCors(req: VercelReq): string | null {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (!origin) return null;
  const hostHeader =
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
    (typeof req.headers.host === 'string' && req.headers.host) ||
    '';
  if (!hostHeader) return null;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = hostHeader.split(',')[0].trim().toLowerCase();
    return originHost === requestHost ? origin : null;
  } catch {
    return null;
  }
}

function buildTargetUrl(baseUrl: URL, req: VercelReq): URL | null {
  const reqUrl = new URL(req.url || '/', 'http://localhost');

  let rawSubPath = '';
  const queryPath =
    req.query?.__sb_path ??
    req.query?.__sb_sub ??
    req.query?.path ??
    reqUrl.searchParams.get('__sb_path') ??
    reqUrl.searchParams.get('__sb_sub');
  if (Array.isArray(queryPath)) {
    rawSubPath = queryPath.join('/');
  } else if (typeof queryPath === 'string' && queryPath.trim()) {
    rawSubPath = queryPath;
  } else if (reqUrl.pathname.startsWith('/api/sb/')) {
    rawSubPath = reqUrl.pathname.slice('/api/sb/'.length);
  } else if (reqUrl.pathname === '/api/sb') {
    rawSubPath = '';
  }

  const cleanedPath = rawSubPath.replace(/^\/+|\/+$/g, '');
  if (!cleanedPath) return null;
  if (
    cleanedPath.includes('..') ||
    cleanedPath.includes('\\') ||
    cleanedPath.includes('@') ||
    /^[a-zA-Z]+:\/\//.test(cleanedPath)
  ) {
    return null;
  }

  const allowed = ALLOWED_SUPABASE_PREFIXES.some(
    (prefix) => cleanedPath === prefix || cleanedPath.startsWith(`${prefix}/`)
  );
  if (!allowed) return null;

  reqUrl.searchParams.delete('__sb_path');
  reqUrl.searchParams.delete('__sb_sub');
  reqUrl.searchParams.delete('nxtP__sb_sub');

  const pathVals = reqUrl.searchParams.getAll('path');
  if (
    pathVals.length > 0 &&
    (reqUrl.pathname.startsWith('/api/sb-proxy') ||
      pathVals.some((v) => {
        const norm = v.replace(/^\/+|\/+$/g, '');
        return (
          norm === cleanedPath ||
          ALLOWED_SUPABASE_PREFIXES.some((pfx) => norm === pfx || norm.startsWith(`${pfx}/`))
        );
      }))
  ) {
    reqUrl.searchParams.delete('path');
  }

  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const target = new URL(baseUrl.origin);
  target.pathname = `${basePath}/${cleanedPath}`;
  reqUrl.searchParams.forEach((value, key) => {
    if (key.startsWith('__sb_') || key.startsWith('nxtP')) return;
    target.searchParams.append(key, value);
  });

  if (target.origin !== baseUrl.origin) return null;
  return target;
}

async function readRequestBody(req: VercelReq): Promise<Buffer | undefined> {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return undefined;

  if (req.body !== undefined) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('Payload too large');
    }
    chunks.push(buf);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  const allowedOrigin = resolveSameOriginCors(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
  }

  if ((req.method || '').toUpperCase() === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'apikey, authorization, content-type, accept, accept-profile, content-profile, prefer, range, x-client-info, x-supabase-api-version, if-match, if-none-match, x-upsert'
    );
    res.statusCode = 204;
    return res.end();
  }

  const baseUrl = getValidatedSupabaseBaseUrl();
  if (!baseUrl) {
    return res.status(503).json({
      ok: false,
      error: 'Supabase proxy is not configured on the server.',
    });
  }

  const targetUrl = buildTargetUrl(baseUrl, req);
  if (!targetUrl) {
    return res.status(400).json({
      ok: false,
      error: 'Invalid Supabase proxy endpoint path.',
    });
  }

  try {
    const method = (req.method || 'GET').toUpperCase();
    const body = await readRequestBody(req);

    const headers = new Headers();
    for (const headerName of FORWARDED_REQUEST_HEADERS) {
      const val = req.headers[headerName];
      if (typeof val === 'string' && val.length > 0) {
        headers.set(headerName, val);
      } else if (Array.isArray(val) && val.length > 0) {
        headers.set(headerName, val.join(', '));
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);

    try {
      const upstream = await fetch(targetUrl.toString(), {
        method,
        headers,
        body: body ? new Uint8Array(body) : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      res.statusCode = upstream.status;
      for (const hName of FORWARDED_RESPONSE_HEADERS) {
        const hVal = upstream.headers.get(hName);
        if (hVal !== null) {
          res.setHeader(hName, hVal);
        }
      }

      if (method === 'HEAD') {
        return res.end();
      }

      const arrayBuf = await upstream.arrayBuffer();
      return res.end(Buffer.from(arrayBuf));
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Supabase proxy request failed.';
    if (msg === 'Payload too large') {
      return res.status(413).json({ ok: false, error: msg });
    }
    console.error('Supabase proxy error:', err);
    return res.status(502).json({
      ok: false,
      error: msg.includes('abort') ? 'Supabase upstream timed out.' : msg,
    });
  }
}
