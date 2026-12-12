import type { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

interface VercelReq extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

function parseBody(body: unknown): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof body === 'object' ? (body as Record<string, unknown>) : {};
}

function getSupabaseEnv() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const key = (
    serviceRoleKey ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, key, isServiceRole: Boolean(serviceRoleKey && key === serviceRoleKey) };
}

async function verifyAdmin(req: VercelReq): Promise<{ ok: boolean; token?: string; provider?: 'supabase' | 'firebase' }> {
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return { ok: false };

  const provider = String(req.headers['x-auth-provider'] || '').toLowerCase();
  if (provider !== 'firebase') {
    const { url, key } = getSupabaseEnv();
    if (url && key) {
      try {
        const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data } = await sb.auth.getUser(token);
        const email = (data?.user?.email || '').trim().toLowerCase();
        if (email === 'loveking20178@gmail.com') {
          return { ok: true, token, provider: 'supabase' };
        }
      } catch {
        // Fallback
      }
    }
  }

  try {
    const fbCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as { apiKey?: string };
      if (fbCfg.apiKey) {
        const resp = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbCfg.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: token }),
          }
        );
        if (resp.ok) {
          const payload = (await resp.json()) as {
            users?: Array<{ email?: string; emailVerified?: boolean }>;
          };
          const first = payload.users?.[0];
          if (
            first &&
            first.emailVerified === true &&
            (first.email || '').trim().toLowerCase() === 'loveking20178@gmail.com'
          ) {
            return { ok: true, token, provider: 'firebase' };
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  return { ok: false };
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'PATCH') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  const authCheck = await verifyAdmin(req);
  if (!authCheck.ok) {
    return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
  }

  const rawId = req.query?.id;
  const id = (Array.isArray(rawId) ? rawId[0] : rawId || '').trim();
  if (!id) {
    return res.status(400).json({ ok: false, error: 'Missing order id.' });
  }

  const body = parseBody(req.body);
  const status = String(body.status || '').trim() as 'pending' | 'approved' | 'rejected';
  if (!['pending', 'approved', 'rejected'].includes(status)) {
    return res.status(400).json({ ok: false, error: 'Invalid status.' });
  }

  const issuedPassCode = String(body.issuedPassCode ?? '').trim().toUpperCase().slice(0, 40);
  const adminNote = String(body.adminNote ?? '').trim().slice(0, 240);
  const nowMs = Date.now();

  const { url, key, isServiceRole } = getSupabaseEnv();
  if (url && key) {
    const sb = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(authCheck.provider === 'supabase' && authCheck.token && !isServiceRole
        ? { global: { headers: { Authorization: `Bearer ${authCheck.token}` } } }
        : {}),
    });
    await sb
      .from('pos_billing_orders')
      .update({
        status,
        issued_pass_code: issuedPassCode,
        admin_note: adminNote,
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq('id', id);
  }

  return res.status(200).json({
    ok: true,
    order: { id, status, issuedPassCode, adminNote, updatedAtMs: nowMs },
  });
}
