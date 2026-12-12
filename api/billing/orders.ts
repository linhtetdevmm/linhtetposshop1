import type { IncomingMessage, ServerResponse } from 'http';
import crypto from 'crypto';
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

function mapRowToOrder(r: Record<string, unknown>) {
  return {
    id: String(r.id || ''),
    ownerId: String(r.owner_id || 'guest'),
    packageId: String(r.package_id || ''),
    packageName: String(r.package_name || ''),
    durationDays: Number(r.duration_days || 30),
    amountMmk: Number(r.amount_mmk || 0),
    paymentMethod:
      r.payment_method === 'free_trial' ||
      r.payment_method === 'kbzpay' ||
      r.payment_method === 'wavepay'
        ? r.payment_method
        : 'kbzpay',
    transactionRef: String(r.transaction_ref || ''),
    screenshotUrl: sanitizeImage(r.screenshot_url),
    customerName: String(r.customer_name || ''),
    customerPhone: String(r.customer_phone || ''),
    customerEmail: String(r.customer_email || ''),
    currentPassCode: String(r.current_pass_code || ''),
    status: r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending',
    issuedPassCode: String(r.issued_pass_code || ''),
    adminNote: String(r.admin_note || ''),
    createdAtMs: r.created_at ? Date.parse(String(r.created_at)) || 0 : 0,
    updatedAtMs: r.updated_at ? Date.parse(String(r.updated_at)) || 0 : 0,
  };
}

async function notifyTelegram(order: ReturnType<typeof mapRowToOrder>) {
  const token = (process.env.TELEGRAM_BOT_TOKEN || process.env.VITE_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || process.env.VITE_TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return;

  const methodLabel =
    order.paymentMethod === 'kbzpay'
      ? 'KBZPay'
      : order.paymentMethod === 'wavepay'
      ? 'WavePay'
      : 'First Month FREE Trial';

  const text = [
    `<b>Lin Pos System — New Billing Order</b>`,
    `Package: <b>${order.packageName}</b> (${order.durationDays} days)`,
    `Amount: <b>${order.amountMmk.toLocaleString('en-US')} MMK</b>`,
    `Payment: ${methodLabel}`,
    order.transactionRef ? `Tx Ref (6-digit): <code>${order.transactionRef}</code>` : null,
    order.customerName ? `Shop / Name: ${order.customerName}` : null,
    order.customerPhone ? `Phone / Viber: ${order.customerPhone}` : null,
    order.customerEmail ? `Email: ${order.customerEmail}` : null,
    order.currentPassCode ? `Current Pass: <code>${order.currentPassCode}</code>` : null,
    `Order ID: <code>${order.id}</code>`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1000);

  try {
    if (order.screenshotUrl.startsWith('data:image/')) {
      const match = /^data:image\/([a-zA-Z0-9]+);base64,(.+)$/.exec(order.screenshotUrl);
      if (match) {
        const ext = match[1] === 'png' ? 'png' : 'jpg';
        const buf = Buffer.from(match[2], 'base64');
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('caption', text);
        form.append('parse_mode', 'HTML');
        form.append('photo', new Blob([buf], { type: `image/${ext}` }), `receipt-${order.id}.${ext}`);
        await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`, {
          method: 'POST',
          body: form,
        });
        return;
      }
    }
    await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
  } catch {
    // Non-fatal
  }
}

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const { url, key, isServiceRole } = getSupabaseEnv();

  if (req.method === 'GET') {
    const authCheck = await verifyAdmin(req);
    if (!url || !key) {
      return authCheck.ok
        ? res.status(200).json({ ok: true, orders: [] })
        : res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }

    if (authCheck.ok) {
      const sb = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
        ...(authCheck.provider === 'supabase' && authCheck.token && !isServiceRole
          ? { global: { headers: { Authorization: `Bearer ${authCheck.token}` } } }
          : {}),
      });
      const { data, error } = await sb
        .from('pos_billing_orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error || !Array.isArray(data)) {
        return res.status(200).json({
          ok: true,
          orders: [],
          dbError: error?.message || '',
        });
      }
      return res.status(200).json({ ok: true, orders: data.map((r) => mapRowToOrder(r as Record<string, unknown>)) });
    }

    const rawIds = req.query?.ids;
    const idsParam = Array.isArray(rawIds) ? rawIds.join(',') : String(rawIds || '');
    const ids = idsParam
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-zA-Z0-9_-]{6,64}$/.test(s))
      .slice(0, 20);
    if (ids.length === 0) {
      return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }
    const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await sb
      .from('pos_billing_orders')
      .select('*')
      .in('id', ids)
      .order('created_at', { ascending: false });
    if (error || !Array.isArray(data)) {
      return res.status(200).json({ ok: true, orders: [] });
    }
    return res.status(200).json({ ok: true, orders: data.map((r) => mapRowToOrder(r as Record<string, unknown>)) });
  }

  if (req.method === 'POST') {
    const body = parseBody(req.body);
    const packageId = String(body.packageId || '').trim().slice(0, 48);
    const packageName = String(body.packageName || '').trim().slice(0, 120);
    const durationDays = Math.min(3650, Math.max(1, Math.round(Number(body.durationDays) || 30)));
    const amountMmk = Math.min(100000000, Math.max(0, Math.round(Number(body.amountMmk) || 0)));
    const paymentMethod = String(body.paymentMethod || '').trim() as 'free_trial' | 'kbzpay' | 'wavepay';
    const transactionRef = String(body.transactionRef || '').trim().slice(0, 20);
    const screenshotUrl = sanitizeImage(body.screenshotUrl);
    const customerName = String(body.customerName || '').trim().slice(0, 120);
    const customerPhone = String(body.customerPhone || '').trim().slice(0, 40);
    const customerEmail = String(body.customerEmail || '').trim().slice(0, 160);
    const currentPassCode = String(body.currentPassCode || '').trim().toUpperCase().slice(0, 40);
    const ownerId = String(body.ownerId || 'guest').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) || 'guest';

    if (!packageId || !packageName) {
      return res.status(400).json({ ok: false, error: 'Package selection is required.' });
    }
    if (!['free_trial', 'kbzpay', 'wavepay'].includes(paymentMethod)) {
      return res.status(400).json({ ok: false, error: 'Invalid payment method.' });
    }
    if (paymentMethod !== 'free_trial') {
      if (!/^\d{6}$/.test(transactionRef)) {
        return res.status(400).json({ ok: false, error: 'Transaction Reference must be exactly 6 digits.' });
      }
      if (!screenshotUrl) {
        return res.status(400).json({ ok: false, error: 'Payment screenshot image is required.' });
      }
    }
    if (!customerName && !customerPhone && !customerEmail) {
      return res.status(400).json({ ok: false, error: 'Please enter your Shop Name, Phone/Viber, or Email.' });
    }

    const nowMs = Date.now();
    const rawId = typeof body.id === 'string' ? body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const id = rawId || `ord_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const order = {
      id,
      ownerId,
      packageId,
      packageName,
      durationDays,
      amountMmk,
      paymentMethod,
      transactionRef,
      screenshotUrl,
      customerName,
      customerPhone,
      customerEmail,
      currentPassCode,
      status: 'pending' as const,
      issuedPassCode: '',
      adminNote: '',
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    let persisted = false;
    let dbError = '';
    if (url && key) {
      const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: insertErr } = await sb.from('pos_billing_orders').insert({
        id,
        owner_id: ownerId,
        package_id: packageId,
        package_name: packageName,
        duration_days: durationDays,
        amount_mmk: amountMmk,
        payment_method: paymentMethod,
        transaction_ref: transactionRef,
        screenshot_url: screenshotUrl,
        customer_name: customerName,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        current_pass_code: currentPassCode,
        status: 'pending',
        issued_pass_code: '',
        admin_note: '',
        created_at: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
      });
      if (!insertErr) {
        persisted = true;
      } else {
        dbError = insertErr.message || 'Could not insert order into Supabase';
      }
    }

    await notifyTelegram(order);
    return res.status(200).json({ ok: true, order, persisted, dbError });
  }

  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
