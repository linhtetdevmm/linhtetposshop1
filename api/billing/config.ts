import type { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

interface VercelReq extends IncomingMessage {
  body?: unknown;
}

interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
}

interface BillingConfigPayload {
  kpayAccountName: string;
  kpayNumber: string;
  kpayQrImage: string;
  waveAccountName: string;
  waveNumber: string;
  waveQrImage: string;
  viberPhone: string;
  updatedAtMs: number;
}

const DEFAULT_CONFIG: BillingConfigPayload = {
  kpayAccountName: 'Lin Pos System',
  kpayNumber: '09970340032',
  kpayQrImage: '',
  waveAccountName: 'Lin Pos System',
  waveNumber: '09970340032',
  waveQrImage: '',
  viberPhone: '09970340032',
  updatedAtMs: 0,
};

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

function sanitizeImage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (
    /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) &&
    trimmed.length <= 220000
  ) {
    return trimmed;
  }
  return '';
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

async function verifyAdmin(req: VercelReq): Promise<{ ok: boolean; email?: string; token?: string; provider?: 'supabase' | 'firebase' }> {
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
          return { ok: true, email, token, provider: 'supabase' };
        }
      } catch {
        // Try Firebase lookup fallback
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
            return { ok: true, email: first.email, token, provider: 'firebase' };
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  return { ok: false };
}

async function readBillingConfigFromFirestore(): Promise<BillingConfigPayload | null> {
  try {
    const fbCfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(fbCfgPath)) return null;
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    const projectId = (fbCfg.projectId || '').trim();
    if (!projectId) return null;
    const databaseId = (fbCfg.firestoreDatabaseId || '(default)').trim() || '(default)';
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/billingConfig/public`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(docUrl, { signal: controller.signal });
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
        updateTime?: string;
      };
      const fields = docJson.fields;
      if (!fields) return null;
      const tsRaw = fields.updatedAt?.timestampValue || docJson.updateTime || '';
      const updatedAtMs = tsRaw ? Date.parse(tsRaw) || 0 : 0;
      return {
        kpayAccountName:
          String(fields.kpayAccountName?.stringValue || '').trim().slice(0, 120) ||
          DEFAULT_CONFIG.kpayAccountName,
        kpayNumber:
          String(fields.kpayNumber?.stringValue || '').trim().slice(0, 40) ||
          DEFAULT_CONFIG.kpayNumber,
        kpayQrImage: sanitizeImage(fields.kpayQrImage?.stringValue),
        waveAccountName:
          String(fields.waveAccountName?.stringValue || '').trim().slice(0, 120) ||
          DEFAULT_CONFIG.waveAccountName,
        waveNumber:
          String(fields.waveNumber?.stringValue || '').trim().slice(0, 40) ||
          DEFAULT_CONFIG.waveNumber,
        waveQrImage: sanitizeImage(fields.waveQrImage?.stringValue),
        viberPhone:
          String(fields.viberPhone?.stringValue || '').trim().slice(0, 40) ||
          DEFAULT_CONFIG.viberPhone,
        updatedAtMs,
      };
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const { url, key, isServiceRole } = getSupabaseEnv();

  if (req.method === 'GET') {
    const candidates: BillingConfigPayload[] = [];

    const [fbConfig, sbConfig] = await Promise.all([
      readBillingConfigFromFirestore(),
      (async (): Promise<BillingConfigPayload | null> => {
        if (!url || !key) return null;
        const sb = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        try {
          const { data, error } = await sb
            .from('pos_billing_config')
            .select('*')
            .eq('id', 'public')
            .maybeSingle();
          if (!error && data) {
            return {
              kpayAccountName: String(data.kpay_account_name || DEFAULT_CONFIG.kpayAccountName),
              kpayNumber: String(data.kpay_number || DEFAULT_CONFIG.kpayNumber),
              kpayQrImage: sanitizeImage(data.kpay_qr_image),
              waveAccountName: String(data.wave_account_name || DEFAULT_CONFIG.waveAccountName),
              waveNumber: String(data.wave_number || DEFAULT_CONFIG.waveNumber),
              waveQrImage: sanitizeImage(data.wave_qr_image),
              viberPhone: String(data.viber_phone || DEFAULT_CONFIG.viberPhone),
              updatedAtMs: data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0,
            };
          }
        } catch {
          // Fallback below
        }

        try {
          const { data, error } = await sb
            .from('pos_shops')
            .select('receipt_footer,updated_at')
            .eq('owner_id', '__linpos_billing_config__')
            .maybeSingle();
          if (
            !error &&
            data &&
            typeof data.receipt_footer === 'string' &&
            data.receipt_footer.trim().startsWith('{')
          ) {
            const parsed = JSON.parse(data.receipt_footer) as Partial<BillingConfigPayload>;
            return {
              kpayAccountName: String(parsed.kpayAccountName || DEFAULT_CONFIG.kpayAccountName),
              kpayNumber: String(parsed.kpayNumber || DEFAULT_CONFIG.kpayNumber),
              kpayQrImage: sanitizeImage(parsed.kpayQrImage),
              waveAccountName: String(parsed.waveAccountName || DEFAULT_CONFIG.waveAccountName),
              waveNumber: String(parsed.waveNumber || DEFAULT_CONFIG.waveNumber),
              waveQrImage: sanitizeImage(parsed.waveQrImage),
              viberPhone: String(parsed.viberPhone || DEFAULT_CONFIG.viberPhone),
              updatedAtMs:
                Number(parsed.updatedAtMs) ||
                (data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0),
            };
          }
        } catch {
          // Ignore
        }
        return null;
      })(),
    ]);

    if (fbConfig) candidates.push(fbConfig);
    if (sbConfig) candidates.push(sbConfig);

    const best =
      candidates.length > 0
        ? candidates.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))[0]
        : DEFAULT_CONFIG;

    return res.status(200).json({ ok: true, config: best });
  }

  if (req.method === 'PUT') {
    const authCheck = await verifyAdmin(req);
    if (!authCheck.ok) {
      return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }

    const body = parseBody(req.body);
    const nowMs = Date.now();
    const nextConfig: BillingConfigPayload = {
      kpayAccountName: String(body.kpayAccountName || '').trim().slice(0, 120) || 'Lin Pos System',
      kpayNumber: String(body.kpayNumber || '').trim().slice(0, 40) || '09970340032',
      kpayQrImage: sanitizeImage(body.kpayQrImage),
      waveAccountName: String(body.waveAccountName || '').trim().slice(0, 120) || 'Lin Pos System',
      waveNumber: String(body.waveNumber || '').trim().slice(0, 40) || '09970340032',
      waveQrImage: sanitizeImage(body.waveQrImage),
      viberPhone: String(body.viberPhone || '').trim().slice(0, 40) || '09970340032',
      updatedAtMs: nowMs,
    };

    if (url && key) {
      const sb = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
        ...(authCheck.provider === 'supabase' && authCheck.token && !isServiceRole
          ? { global: { headers: { Authorization: `Bearer ${authCheck.token}` } } }
          : {}),
      });

      const { error: cfgErr } = await sb.from('pos_billing_config').upsert({
        id: 'public',
        kpay_account_name: nextConfig.kpayAccountName,
        kpay_number: nextConfig.kpayNumber,
        kpay_qr_image: nextConfig.kpayQrImage,
        wave_account_name: nextConfig.waveAccountName,
        wave_number: nextConfig.waveNumber,
        wave_qr_image: nextConfig.waveQrImage,
        viber_phone: nextConfig.viberPhone,
        updated_by: authCheck.email || 'loveking20178@gmail.com',
        updated_at: new Date(nowMs).toISOString(),
      });

      if (cfgErr) {
        const { error: fallbackErr } = await sb.from('pos_shops').upsert({
          owner_id: '__linpos_billing_config__',
          shop_name: 'Lin Pos System Billing',
          receipt_footer: JSON.stringify(nextConfig),
          updated_at: new Date(nowMs).toISOString(),
        });
        if (fallbackErr) {
          return res.status(500).json({ ok: false, error: fallbackErr.message });
        }
      }
    }

    return res.status(200).json({ ok: true, config: nextConfig });
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
