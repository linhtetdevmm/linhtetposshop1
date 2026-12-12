import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getTelegramConfig() {
  const token = (
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.VITE_TELEGRAM_BOT_TOKEN ||
    ''
  ).trim();
  const chatId = (
    process.env.TELEGRAM_CHAT_ID ||
    process.env.VITE_TELEGRAM_CHAT_ID ||
    ''
  ).trim();
  return { token, chatId };
}

function isSafePublicSupabaseKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed || trimmed.startsWith('sb_secret_')) return false;
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const json = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
        role?: string;
      };
      if (json.role && json.role !== 'anon') return false;
    } catch {
      // Allow publishable keys
    }
  }
  return true;
}

function getSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  ).trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const publicAnonCandidates = [
    process.env.SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  ].map((v) => (v || '').trim());
  const publicAnonKey = publicAnonCandidates.find(isSafePublicSupabaseKey) || '';
  return { url, key, publicAnonKey };
}

const SB_PROXY_ALLOWED_PREFIXES = [
  'auth/v1',
  'rest/v1',
  'storage/v1',
  'functions/v1',
  'graphql/v1',
];

const SB_PROXY_REQ_HEADERS = [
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

const SB_PROXY_RES_HEADERS = [
  'content-type',
  'content-range',
  'preference-applied',
  'x-total-count',
  'cache-control',
  'etag',
  'location',
];

function isDisallowedProxyHost(hostname: string): boolean {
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

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Same-origin Supabase Reverse Proxy (allows Myanmar users to access Supabase without VPN)
  app.use('/api/sb', express.raw({ type: '*/*', limit: '10mb' }), async (req, res) => {
    const { url } = getSupabaseConfig();
    if (!url) {
      return res.status(503).json({
        ok: false,
        error: 'Supabase proxy is not configured on the server.',
      });
    }

    let baseUrl: URL;
    try {
      baseUrl = new URL(url);
      if (
        (baseUrl.protocol !== 'https:' && baseUrl.protocol !== 'http:') ||
        isDisallowedProxyHost(baseUrl.hostname)
      ) {
        return res.status(503).json({ ok: false, error: 'Invalid Supabase target configuration.' });
      }
    } catch {
      return res.status(503).json({ ok: false, error: 'Invalid Supabase target URL.' });
    }

    const reqUrl = new URL(req.originalUrl || req.url, 'http://localhost');
    const rawSubPath = reqUrl.pathname.startsWith('/api/sb/')
      ? reqUrl.pathname.slice('/api/sb/'.length)
      : '';
    const cleanedPath = rawSubPath.replace(/^\/+|\/+$/g, '');

    if (
      !cleanedPath ||
      cleanedPath.includes('..') ||
      cleanedPath.includes('\\') ||
      cleanedPath.includes('@') ||
      /^[a-zA-Z]+:\/\//.test(cleanedPath) ||
      !SB_PROXY_ALLOWED_PREFIXES.some((p) => cleanedPath === p || cleanedPath.startsWith(`${p}/`))
    ) {
      return res.status(400).json({ ok: false, error: 'Invalid Supabase proxy endpoint path.' });
    }

    const basePath = baseUrl.pathname.replace(/\/+$/, '');
    const targetUrl = new URL(baseUrl.origin);
    targetUrl.pathname = `${basePath}/${cleanedPath}`;
    reqUrl.searchParams.forEach((value, key) => {
      targetUrl.searchParams.append(key, value);
    });
    if (targetUrl.origin !== baseUrl.origin) {
      return res.status(400).json({ ok: false, error: 'Invalid target origin.' });
    }

    const method = req.method.toUpperCase();
    const headers = new Headers();
    for (const hName of SB_PROXY_REQ_HEADERS) {
      const val = req.headers[hName];
      if (typeof val === 'string' && val.length > 0) {
        headers.set(hName, val);
      } else if (Array.isArray(val) && val.length > 0) {
        headers.set(hName, val.join(', '));
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000);
    try {
      const bodyBuf =
        method !== 'GET' && method !== 'HEAD' && Buffer.isBuffer(req.body) && req.body.length > 0
          ? new Uint8Array(req.body)
          : undefined;
      const upstream = await fetch(targetUrl.toString(), {
        method,
        headers,
        body: bodyBuf,
        redirect: 'manual',
        signal: controller.signal,
      });

      res.status(upstream.status);
      for (const hName of SB_PROXY_RES_HEADERS) {
        const hVal = upstream.headers.get(hName);
        if (hVal !== null) res.setHeader(hName, hVal);
      }
      if (method === 'HEAD') return res.end();
      const buf = Buffer.from(await upstream.arrayBuffer());
      return res.send(buf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Supabase proxy failed.';
      return res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // Same-origin Firebase Auth Proxy for self-hosted Node deployments
  app.use(['/__/auth', '/__/firebase/init.json'], async (req, res) => {
    const firebaseAuthOrigin = 'https://spring-reference-27cvm.firebaseapp.com';
    const cleanPath = (req.originalUrl || req.url).replace(/^\/+/, '');
    if (cleanPath.includes('..') || cleanPath.includes('@')) {
      return res.status(400).send('Invalid path');
    }
    try {
      const upstream = await fetch(`${firebaseAuthOrigin}/${cleanPath}`, {
        method: req.method,
      });
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);
      const buf = Buffer.from(await upstream.arrayBuffer());
      return res.send(buf);
    } catch {
      return res.status(502).send('Auth proxy unavailable');
    }
  });

  app.use(express.json({ limit: '10mb' }));

  let lastSupabaseProbe: {
    reachable: boolean;
    error: string | null;
    checkedAt: number;
  } | null = null;

  async function probeSupabaseHealth(
    url: string,
    key: string,
    force = false
  ): Promise<{ reachable: boolean; error: string | null; checkedAt: string }> {
    const now = Date.now();
    if (!force && lastSupabaseProbe && now - lastSupabaseProbe.checkedAt < 15000) {
      return {
        reachable: lastSupabaseProbe.reachable,
        error: lastSupabaseProbe.error,
        checkedAt: new Date(lastSupabaseProbe.checkedAt).toISOString(),
      };
    }

    try {
      const supabase = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const probePromise = supabase
        .from('pos_shops')
        .select('owner_id', { count: 'exact', head: true })
        .limit(1);
      const timeoutPromise = new Promise<{ error: { message: string } }>((resolve) =>
        setTimeout(() => resolve({ error: { message: 'Connection timed out' } }), 3500)
      );
      const result = await Promise.race([probePromise, timeoutPromise]);
      const reachable = !result.error;
      const errorMsg = result.error ? result.error.message : null;
      lastSupabaseProbe = { reachable, error: errorMsg, checkedAt: now };
      return { reachable, error: errorMsg, checkedAt: new Date(now).toISOString() };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Unable to reach Supabase';
      lastSupabaseProbe = { reachable: false, error: errorMsg, checkedAt: now };
      return { reachable: false, error: errorMsg, checkedAt: new Date(now).toISOString() };
    }
  }

  // Check configured server-side integrations and backend health without exposing secrets
  app.get('/api/integrations/status', async (req, res) => {
    const { token, chatId } = getTelegramConfig();
    const { url, key, publicAnonKey } = getSupabaseConfig();
    const supabaseConfigured = Boolean(url && key);
    const force = req.query.force === '1' || req.query.force === 'true';

    let supabaseReachable: boolean | null = null;
    let supabaseError: string | null = null;
    let checkedAt = new Date().toISOString();

    if (supabaseConfigured) {
      const health = await probeSupabaseHealth(url, key, force);
      supabaseReachable = health.reachable;
      supabaseError = health.error;
      checkedAt = health.checkedAt;
    }

    res.json({
      telegramConfigured: Boolean(token && chatId),
      supabaseConfigured,
      supabaseProxyReady: Boolean(url),
      supabasePublicAnonKey: publicAnonKey || undefined,
      supabaseReachable,
      supabaseError,
      checkedAt,
    });
  });

  // Telegram Bot Proxy Endpoint (supports per-shop user credentials with server env fallback)
  app.post('/api/telegram/send', async (req, res) => {
    const envCfg = getTelegramConfig();
    const { message, botToken, chatId: reqChatId } = req.body as {
      message?: string;
      botToken?: string;
      chatId?: string;
    };

    const userToken = typeof botToken === 'string' ? botToken.trim() : '';
    const userChatId = typeof reqChatId === 'string' ? reqChatId.trim() : '';
    const token = userToken || envCfg.token;
    const chatId = userChatId || envCfg.chatId;

    if (!token || !chatId) {
      return res.status(400).json({
        ok: false,
        error:
          'Telegram Bot Token and Chat ID are required. Please configure your own Bot Token & Chat ID in Shop Profile.',
      });
    }

    if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
      return res.status(400).json({ ok: false, error: 'Invalid Telegram Bot Token format.' });
    }
    if (!/^[-a-zA-Z0-9_@]{2,64}$/.test(chatId)) {
      return res.status(400).json({ ok: false, error: 'Invalid Telegram Chat ID format.' });
    }

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({ ok: false, error: 'Message text is required.' });
    }

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: message.slice(0, 4000),
            parse_mode: 'HTML',
          }),
        }
      );

      const data = (await response.json()) as { ok?: boolean; description?: string };
      if (!response.ok || !data.ok) {
        return res.status(502).json({
          ok: false,
          error: data.description || 'Failed to deliver Telegram message.',
        });
      }

      return res.json({ ok: true });
    } catch (err) {
      console.error('Telegram API proxy error:', err);
      return res.status(500).json({ ok: false, error: 'Network error sending Telegram alert.' });
    }
  });

  // Admin-Only Customer Account Creation + Direct Key Binding (Supabase)
  app.post('/api/admin/create-user', async (req, res) => {
    const { url } = getSupabaseConfig();
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

    if (!url || !serviceRoleKey) {
      return res.status(501).json({
        ok: false,
        code: 'service_role_missing',
        error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
      });
    }

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token.' });
    }

    try {
      const supabaseAdmin = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data: callerData, error: callerErr } = await supabaseAdmin.auth.getUser(token);
      const caller = callerData?.user;
      if (callerErr || !caller || (caller.email || '').trim().toLowerCase() !== 'loveking20178@gmail.com') {
        return res.status(403).json({ ok: false, error: 'Administrator privileges required.' });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
      const label = (rawLabel || 'Customer Shop').slice(0, 120);
      const note = (typeof body.note === 'string' ? body.note.trim() : '').slice(0, 240);
      const rawCode = typeof body.passCode === 'string' ? body.passCode : '';
      const passCode = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
      const durationDays = Math.min(3650, Math.max(1, Math.round(Number(body.durationDays) || 30)));
      const expiresAtMs = Number(body.expiresAtMs);
      const maxDevices = Math.min(50, Math.max(1, Math.round(Number(body.maxDevices) || 1)));

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
        return res.status(400).json({ ok: false, error: 'Invalid customer email address.' });
      }
      if (password.length < 6 || password.length > 128) {
        return res.status(400).json({ ok: false, error: 'Password must be between 6 and 128 characters.' });
      }
      if (passCode.length < 6) {
        return res.status(400).json({ ok: false, error: 'Access pass code must be at least 6 characters.' });
      }
      if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
        return res.status(400).json({ ok: false, error: 'Expiry date must be in the future.' });
      }

      const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: label },
      });

      if (createErr || !createdData?.user) {
        const msg = createErr?.message || 'Failed to create user account.';
        const isDup = /already|exists|registered/i.test(msg);
        return res.status(isDup ? 409 : 400).json({
          ok: false,
          code: isDup ? 'email_exists' : 'create_failed',
          error: msg,
        });
      }

      const newUid = createdData.user.id;
      const expIso = new Date(expiresAtMs).toISOString();
      const nowIso = new Date().toISOString();

      const { error: passErr } = await supabaseAdmin.from('pos_access_passes').upsert({
        code: passCode,
        label,
        note,
        status: 'active',
        duration_days: durationDays,
        expires_at: expIso,
        subscription_expiry: expIso,
        max_devices: maxDevices,
        bound_devices: [],
        assigned_uid: newUid,
        assigned_email: email,
        created_by: caller.id,
        updated_at: nowIso,
      });
      if (passErr) throw new Error(`pos_access_passes: ${passErr.message}`);

      const { error: licErr } = await supabaseAdmin.from('pos_user_licenses').upsert({
        user_id: newUid,
        email,
        display_name: label,
        pass_code: passCode,
        label,
        status: 'active',
        expires_at: expIso,
        subscription_expiry: expIso,
        max_devices: maxDevices,
        updated_at: nowIso,
      });
      if (licErr) throw new Error(`pos_user_licenses: ${licErr.message}`);

      const { error: shopErr } = await supabaseAdmin.from('pos_shops').upsert({
        owner_id: newUid,
        shop_name: label,
        shop_subtitle: 'POS & Inventory Management',
        phone: '',
        address: '',
        receipt_footer: 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
        currency: 'MMK',
        default_margin_percent: 25,
        telegram_enabled: false,
        updated_at: nowIso,
      });
      if (shopErr) throw new Error(`pos_shops: ${shopErr.message}`);

      return res.json({
        ok: true,
        userId: newUid,
        email,
        passCode,
      });
    } catch (err) {
      console.error('Admin create-user error:', err);
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to create customer account.',
      });
    }
  });

  // One-Click Access Pass Link Authentication (validates pass & device limit, mints Supabase magiclink OTP)
  const passLoginAttempts = new Map<string, { count: number; resetAt: number }>();
  app.post('/api/auth/pass-login', async (req, res) => {
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
    const nowMs = Date.now();
    if (passLoginAttempts.size > 500) {
      for (const [k, v] of passLoginAttempts.entries()) {
        if (v.resetAt <= nowMs) passLoginAttempts.delete(k);
      }
    }
    const curRate = passLoginAttempts.get(clientIp);
    if (curRate && curRate.resetAt > nowMs) {
      if (curRate.count >= 25) {
        return res.status(429).json({
          ok: false,
          code: 'rate_limited',
          error: 'Too many login link attempts. Please wait a few minutes.',
        });
      }
      curRate.count += 1;
    } else {
      passLoginAttempts.set(clientIp, { count: 1, resetAt: nowMs + 10 * 60 * 1000 });
    }

    const { url } = getSupabaseConfig();
    const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!url || !serviceRoleKey) {
      return res.status(501).json({
        ok: false,
        code: 'service_role_missing',
        error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
      });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawCode = typeof body.passCode === 'string' ? body.passCode : '';
    const passCode = rawCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 40);
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 64) : '';

    if (passCode.length < 6) {
      return res.status(400).json({ ok: false, code: 'invalid_format', error: 'Invalid access pass.' });
    }
    if (!/^[a-zA-Z0-9_-]{8,64}$/.test(deviceId)) {
      return res.status(400).json({ ok: false, code: 'invalid_device', error: 'Invalid device ID.' });
    }

    try {
      const supabaseAdmin = createClient(url, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data: passRow, error: passErr } = await supabaseAdmin
        .from('pos_access_passes')
        .select('*')
        .eq('code', passCode)
        .maybeSingle();

      if (passErr) {
        throw new Error(`pos_access_passes: ${passErr.message}`);
      }
      if (!passRow) {
        return res.status(404).json({ ok: false, code: 'not_found', error: 'Access pass not found.' });
      }
      if (passRow.status !== 'active') {
        return res.status(403).json({ ok: false, code: 'revoked', error: 'Access pass is revoked.' });
      }

      const expA = Date.parse(String(passRow.expires_at || ''));
      const expB = Date.parse(String(passRow.subscription_expiry || ''));
      const effectiveExpMs = Math.min(
        Number.isFinite(expA) ? expA : Infinity,
        Number.isFinite(expB) ? expB : Infinity
      );
      if (!Number.isFinite(effectiveExpMs) || effectiveExpMs <= nowMs) {
        return res.status(403).json({ ok: false, code: 'expired', error: 'Access pass has expired.' });
      }

      const existingEmail = String(passRow.assigned_email || '').trim().toLowerCase();
      if (existingEmail === 'loveking20178@gmail.com') {
        return res.status(403).json({
          ok: false,
          code: 'admin_restricted',
          error: 'Admin accounts cannot sign in via pass link.',
        });
      }

      const maxDevices = Math.max(1, Number(passRow.max_devices || 1));
      const existingDevices: string[] = Array.isArray(passRow.bound_devices)
        ? passRow.bound_devices.map(String)
        : [];
      const nextDevices = existingDevices.includes(deviceId)
        ? existingDevices
        : [...existingDevices, deviceId];

      if (nextDevices.length > maxDevices) {
        return res.status(403).json({
          ok: false,
          code: 'device_limit',
          maxDevices,
          error: `Device limit (${maxDevices}) reached.`,
        });
      }

      let targetUid = String(passRow.assigned_uid || '').trim();
      let targetEmail = existingEmail;

      if (targetUid) {
        const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(targetUid);
        if (!userErr && userRes?.user) {
          targetEmail = (userRes.user.email || targetEmail).trim().toLowerCase();
        } else {
          targetUid = '';
        }
      }

      if (targetEmail === 'loveking20178@gmail.com') {
        return res.status(403).json({
          ok: false,
          code: 'admin_restricted',
          error: 'Admin accounts cannot sign in via pass link.',
        });
      }

      if (!targetEmail) {
        const slug = passCode.toLowerCase().replace(/[^a-z0-9]/g, '');
        targetEmail = `key.${slug}@linpos.local`;
      }

      if (!targetUid) {
        const randomPassword = crypto.randomBytes(24).toString('base64url');
        const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email: targetEmail,
          password: randomPassword,
          email_confirm: true,
          user_metadata: {
            full_name: String(passRow.label || 'Customer Shop').slice(0, 120),
          },
        });
        if (!createErr && createdData?.user?.id) {
          targetUid = createdData.user.id;
        }
      }

      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email: targetEmail,
      });

      if (linkErr || !linkData?.properties?.hashed_token || !linkData?.user?.id) {
        throw new Error(linkErr?.message || 'Unable to generate sign-in link.');
      }

      const finalUid = targetUid || linkData.user.id;
      const finalEmail = (linkData.user.email || targetEmail).trim().toLowerCase();

      if (finalEmail === 'loveking20178@gmail.com') {
        return res.status(403).json({
          ok: false,
          code: 'admin_restricted',
          error: 'Admin accounts cannot sign in via pass link.',
        });
      }

      if (!linkData.user.email_confirmed_at) {
        await supabaseAdmin.auth.admin.updateUserById(finalUid, { email_confirm: true });
      }

      const nowIso = new Date().toISOString();
      const safeLabel = String(passRow.label || 'Customer Shop').slice(0, 120);

      const { error: updatePassErr } = await supabaseAdmin
        .from('pos_access_passes')
        .update({
          assigned_uid: finalUid,
          assigned_email: finalEmail.slice(0, 160),
          bound_devices: nextDevices,
          updated_at: nowIso,
        })
        .eq('code', passCode);
      if (updatePassErr) {
        throw new Error(`pos_access_passes update: ${updatePassErr.message}`);
      }

      const { error: licErr } = await supabaseAdmin.from('pos_user_licenses').upsert({
        user_id: finalUid,
        email: finalEmail.slice(0, 160),
        display_name: safeLabel,
        pass_code: passCode,
        label: safeLabel,
        status: 'active',
        expires_at: passRow.expires_at,
        subscription_expiry: passRow.subscription_expiry,
        max_devices: maxDevices,
        updated_at: nowIso,
      });
      if (licErr) {
        throw new Error(`pos_user_licenses upsert: ${licErr.message}`);
      }

      const { data: existingShop } = await supabaseAdmin
        .from('pos_shops')
        .select('owner_id')
        .eq('owner_id', finalUid)
        .maybeSingle();

      if (!existingShop) {
        await supabaseAdmin.from('pos_shops').upsert({
          owner_id: finalUid,
          shop_name: safeLabel,
          shop_subtitle: 'POS & Inventory Management',
          phone: '',
          address: '',
          receipt_footer: 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
          currency: 'MMK',
          default_margin_percent: 25,
          telegram_enabled: false,
          updated_at: nowIso,
        });
      }

      return res.json({
        ok: true,
        tokenHash: linkData.properties.hashed_token,
        email: finalEmail,
        label: safeLabel,
      });
    } catch (err) {
      console.error('Pass-link login error:', err);
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to authenticate via access pass link.',
      });
    }
  });

  // Supabase Push Sync Proxy Endpoint
  app.post('/api/supabase/sync', async (req, res) => {
    const { url, key } = getSupabaseConfig();

    if (!url || !key) {
      return res.status(400).json({
        ok: false,
        error:
          'Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY / VITE_SUPABASE_*) to your environment secrets and run supabase_schema.sql.',
      });
    }

    const {
      action,
      ownerId,
      table,
      id: recordId,
      shop,
      products,
      sales,
      purchases,
      stockLogs,
      debts,
      expenses,
      deliveries,
    } = req.body || {};

    if (!ownerId || typeof ownerId !== 'string') {
      return res.status(400).json({ ok: false, error: 'ownerId is required for Supabase sync.' });
    }

    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ ok: false, error: 'Authentication required for cloud sync.' });
    }

    try {
      const supabase = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: callerData, error: callerErr } = await supabase.auth.getUser(token);
      const caller = callerData?.user;
      if (callerErr || !caller) {
        return res.status(401).json({ ok: false, error: 'Invalid or expired session.' });
      }
      const isAdminCaller =
        (caller.email || '').trim().toLowerCase() === 'loveking20178@gmail.com';
      const isOwnerShop = ownerId === caller.id || ownerId.startsWith(`${caller.id}__br_`);
      if (!isOwnerShop && !isAdminCaller) {
        return res.status(403).json({ ok: false, error: 'Access denied for this shop.' });
      }

      if (action === 'delete_record') {
        const allowedTables = new Set([
          'pos_products',
          'pos_sales',
          'pos_purchases',
          'pos_stock_logs',
          'pos_debts',
          'pos_expenses',
          'pos_deliveries',
          'pos_staff',
        ]);
        if (typeof table !== 'string' || !allowedTables.has(table)) {
          return res.status(400).json({ ok: false, error: 'Invalid target table.' });
        }
        if (typeof recordId !== 'string' || !recordId.trim()) {
          return res.status(400).json({ ok: false, error: 'Record id is required.' });
        }
        const { error: delErr } = await supabase
          .from(table)
          .delete()
          .eq('owner_id', ownerId)
          .eq('id', recordId.trim());
        if (delErr) throw new Error(`${table}: ${delErr.message}`);
        return res.json({ ok: true });
      }

      if (action === 'delete_branch') {
        if (!ownerId.includes('__br_')) {
          return res.status(400).json({ ok: false, error: 'Main shop cannot be deleted.' });
        }
        await Promise.all([
          supabase.from('pos_products').delete().eq('owner_id', ownerId),
          supabase.from('pos_sales').delete().eq('owner_id', ownerId),
          supabase.from('pos_purchases').delete().eq('owner_id', ownerId),
          supabase.from('pos_stock_logs').delete().eq('owner_id', ownerId),
          supabase.from('pos_debts').delete().eq('owner_id', ownerId),
          supabase.from('pos_expenses').delete().eq('owner_id', ownerId),
          supabase.from('pos_deliveries').delete().eq('owner_id', ownerId),
        ]);
        const { error: delShopErr } = await supabase.from('pos_shops').delete().eq('owner_id', ownerId);
        if (delShopErr) throw new Error(`pos_shops: ${delShopErr.message}`);
        return res.json({ ok: true });
      }

      if (shop) {
        const baseShopRow = {
          owner_id: ownerId,
          shop_name: shop.shopName,
          shop_subtitle: shop.shopSubtitle || '',
          phone: shop.phone || '',
          address: shop.address || '',
          receipt_footer: shop.receiptFooter || '',
          currency: shop.currency || 'MMK',
          default_margin_percent: Number(shop.defaultMarginPercent || 20),
          telegram_enabled: Boolean(shop.telegramEnabled),
          updated_at: new Date().toISOString(),
        };
        let { error } = await supabase.from('pos_shops').upsert({
          ...baseShopRow,
          enable_expiry_tracking: shop.enableExpiryTracking !== false,
          expiry_alert_days: Math.min(3650, Math.max(1, Math.round(Number(shop.expiryAlertDays ?? 30) || 30))),
        });
        if (error && /enable_expiry_tracking|expiry_alert_days|PGRST204/i.test(error.message)) {
          const retry = await supabase.from('pos_shops').upsert(baseShopRow);
          error = retry.error;
        }
        if (error) throw new Error(`pos_shops: ${error.message}`);
      }

      const upsertChunks = async (
        table: string,
        rows: Record<string, unknown>[],
        chunkSize: number,
        fallbackRows?: Record<string, unknown>[]
      ) => {
        for (let i = 0; i < rows.length; i += chunkSize) {
          const chunk = rows.slice(i, i + chunkSize);
          let { error } = await supabase.from(table).upsert(chunk);
          if (error && fallbackRows && /purchase_date|expiry_date|image_url|PGRST204/i.test(error.message)) {
            const retry = await supabase.from(table).upsert(fallbackRows.slice(i, i + chunkSize));
            error = retry.error;
          }
          if (error) throw new Error(`${table}: ${error.message}`);
        }
      };

      if (Array.isArray(products) && products.length > 0) {
        const baseRows = products.map((p: Record<string, unknown>) => ({
          id: String(p.id),
          owner_id: ownerId,
          sku: String(p.sku || ''),
          name: String(p.name || ''),
          category: String(p.category || ''),
          unit: String(p.unit || 'pcs'),
          cost_price: Number(p.costPrice || 0),
          margin_percent: Number(p.marginPercent || 0),
          sell_price: Number(p.sellPrice || 0),
          stock: Number(p.stock || 0),
          min_stock: Number(p.minStock || 5),
          updated_at: new Date().toISOString(),
        }));
        const rowsWithExtras = baseRows.map((row, idx) => ({
          ...row,
          image_url:
            typeof products[idx]?.imageUrl === 'string' ? String(products[idx].imageUrl) : '',
          purchase_date:
            typeof products[idx]?.purchaseDate === 'string' ? String(products[idx].purchaseDate) : '',
          expiry_date:
            typeof products[idx]?.expiryDate === 'string' ? String(products[idx].expiryDate) : '',
        }));
        await upsertChunks('pos_products', rowsWithExtras, 25, baseRows);
      }

      if (Array.isArray(sales) && sales.length > 0) {
        const rows = sales.map((s: Record<string, unknown>) => ({
          id: String(s.id),
          owner_id: ownerId,
          voucher_no: String(s.voucherNo || ''),
          date: String(s.date || ''),
          customer_name: String(s.customerName || ''),
          customer_phone: String(s.customerPhone || ''),
          payment_method: String(s.paymentMethod || 'cash'),
          items: s.items || [],
          subtotal: Number(s.subtotal || 0),
          discount: Number(s.discount || 0),
          total: Number(s.total || 0),
          total_cost: Number(s.totalCost || 0),
          profit: Number(s.profit || 0),
          paid_amount: Number(s.paidAmount || 0),
          note: String(s.note || ''),
          updated_at: new Date().toISOString(),
        }));
        await upsertChunks('pos_sales', rows, 120);
      }

      if (Array.isArray(purchases) && purchases.length > 0) {
        const rows = purchases.map((p: Record<string, unknown>) => ({
          id: String(p.id),
          owner_id: ownerId,
          ref_no: String(p.refNo || ''),
          date: String(p.date || ''),
          supplier_name: String(p.supplierName || ''),
          items: p.items || [],
          total_amount: Number(p.totalAmount || 0),
          paid_amount: Number(p.paidAmount || 0),
          status: String(p.status || 'paid'),
          note: String(p.note || ''),
          updated_at: new Date().toISOString(),
        }));
        await upsertChunks('pos_purchases', rows, 120);
      }

      if (Array.isArray(stockLogs) && stockLogs.length > 0) {
        const rows = stockLogs.map((l: Record<string, unknown>) => ({
          id: String(l.id),
          owner_id: ownerId,
          product_id: String(l.productId || ''),
          product_name: String(l.productName || ''),
          type: String(l.type || 'adjust'),
          quantity: Number(l.quantity || 0),
          previous_stock: Number(l.previousStock || 0),
          new_stock: Number(l.newStock || 0),
          reason: String(l.reason || ''),
          date: String(l.date || ''),
        }));
        await upsertChunks('pos_stock_logs', rows, 120);
      }

      if (Array.isArray(debts) && debts.length > 0) {
        const rows = debts.map((d: Record<string, unknown>) => ({
          id: String(d.id),
          owner_id: ownerId,
          type: String(d.type || 'receivable'),
          party_name: String(d.partyName || ''),
          phone: String(d.phone || ''),
          reference_no: String(d.referenceNo || ''),
          total_amount: Number(d.totalAmount || 0),
          paid_amount: Number(d.paidAmount || 0),
          remaining_amount: Number(d.remainingAmount || 0),
          due_date: String(d.dueDate || ''),
          status: String(d.status || 'pending'),
          note: String(d.note || ''),
          updated_at: new Date().toISOString(),
        }));
        await upsertChunks('pos_debts', rows, 120);
      }

      if (Array.isArray(expenses) && expenses.length > 0) {
        const rows = expenses.map((e: Record<string, unknown>) => ({
          id: String(e.id),
          owner_id: ownerId,
          date: String(e.date || ''),
          category: String(e.category || ''),
          title: String(e.title || ''),
          amount: Number(e.amount || 0),
          note: String(e.note || ''),
          updated_at: new Date().toISOString(),
        }));
        await upsertChunks('pos_expenses', rows, 120);
      }

      if (Array.isArray(deliveries) && deliveries.length > 0) {
        const rows = deliveries.map((d: Record<string, unknown>) => ({
          id: String(d.id),
          owner_id: ownerId,
          voucher_no: String(d.voucherNo || ''),
          date: String(d.date || ''),
          customer_name: String(d.customerName || ''),
          phone: String(d.phone || ''),
          address: String(d.address || ''),
          courier_name: String(d.courierName || ''),
          delivery_fee: Number(d.deliveryFee || 0),
          cod_amount: Number(d.codAmount || 0),
          status: String(d.status || 'pending'),
          note: String(d.note || ''),
          updated_at: new Date().toISOString(),
        }));
        await upsertChunks('pos_deliveries', rows, 120);
      }

      return res.json({
        ok: true,
        syncedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Supabase sync failed.';
      if (msg.toLowerCase().includes('row-level security')) {
        return res.status(403).json({
          ok: false,
          error:
            'Supabase RLS Policy Blocked: Please copy/download the updated SQL Schema from Settings and run it in Supabase SQL Editor (or add SUPABASE_SERVICE_ROLE_KEY to secrets).',
        });
      }
      console.error('Supabase sync error:', err);
      return res.status(500).json({
        ok: false,
        error: msg,
      });
    }
  });

  // Supabase Pull Sync Proxy Endpoint
  app.post('/api/supabase/pull', async (req, res) => {
    const { url, key } = getSupabaseConfig();

    if (!url || !key) {
      return res.status(400).json({
        ok: false,
        error: 'Supabase is not configured in server environment variables.',
      });
    }

    const { action, ownerId } = req.body as { action?: string; ownerId?: string };
    if (!ownerId) {
      return res.status(400).json({ ok: false, error: 'ownerId is required.' });
    }

    const authHeader = String(req.headers.authorization || '');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ ok: false, error: 'Authentication required for cloud restore.' });
    }

    try {
      const supabase = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: callerData, error: callerErr } = await supabase.auth.getUser(token);
      const caller = callerData?.user;
      if (callerErr || !caller) {
        return res.status(401).json({ ok: false, error: 'Invalid or expired session.' });
      }
      const isAdminCaller =
        (caller.email || '').trim().toLowerCase() === 'loveking20178@gmail.com';
      const isOwnerShop = ownerId === caller.id || ownerId.startsWith(`${caller.id}__br_`);
      if (!isOwnerShop && !isAdminCaller) {
        return res.status(403).json({ ok: false, error: 'Access denied for this shop.' });
      }

      if (action === 'list_branches') {
        const baseUid = ownerId.includes('__br_') ? ownerId.split('__br_')[0] : ownerId;
        const safeUid = baseUid.replace(/[^a-zA-Z0-9_-]/g, '');
        const { data: rows, error: brErr } = await supabase
          .from('pos_shops')
          .select('*')
          .or(`owner_id.eq.${safeUid},owner_id.like.${safeUid}__br_%`)
          .order('updated_at', { ascending: false });
        if (brErr) throw new Error(brErr.message);
        return res.json({
          ok: true,
          branches: (rows || []).map((r) => ({
            shopId: String(r.owner_id),
            ownerId: baseUid,
            shopName: String(r.shop_name || 'Lin Pos System Shop'),
            shopSubtitle: String(r.shop_subtitle || ''),
            phone: String(r.phone || ''),
            address: String(r.address || ''),
            defaultMarginPercent: Number(r.default_margin_percent ?? 20),
            isMain: String(r.owner_id) === baseUid,
          })),
        });
      }

      const [shopRes, prodRes, salesRes, purchRes, logsRes, debtsRes, expRes, delivRes] =
        await Promise.all([
          supabase.from('pos_shops').select('*').eq('owner_id', ownerId).maybeSingle(),
          supabase.from('pos_products').select('*').eq('owner_id', ownerId),
          supabase.from('pos_sales').select('*').eq('owner_id', ownerId),
          supabase.from('pos_purchases').select('*').eq('owner_id', ownerId),
          supabase.from('pos_stock_logs').select('*').eq('owner_id', ownerId),
          supabase.from('pos_debts').select('*').eq('owner_id', ownerId),
          supabase.from('pos_expenses').select('*').eq('owner_id', ownerId),
          supabase.from('pos_deliveries').select('*').eq('owner_id', ownerId),
        ]);

      return res.json({
        ok: true,
        data: {
          shop: shopRes.data
            ? {
                shopName: shopRes.data.shop_name,
                shopSubtitle: shopRes.data.shop_subtitle || '',
                phone: shopRes.data.phone || '',
                address: shopRes.data.address || '',
                receiptFooter: shopRes.data.receipt_footer || '',
                currency: 'MMK',
                defaultMarginPercent: Number(shopRes.data.default_margin_percent || 20),
                telegramEnabled: Boolean(shopRes.data.telegram_enabled),
                enableExpiryTracking: shopRes.data.enable_expiry_tracking !== false,
                expiryAlertDays: Number(shopRes.data.expiry_alert_days ?? 30) || 30,
              }
            : null,
          products: (prodRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            sku: r.sku,
            name: r.name,
            category: r.category,
            unit: r.unit,
            costPrice: Number(r.cost_price),
            marginPercent: Number(r.margin_percent),
            sellPrice: Number(r.sell_price),
            stock: Number(r.stock),
            minStock: Number(r.min_stock),
            imageUrl: typeof r.image_url === 'string' ? r.image_url : '',
            purchaseDate: typeof r.purchase_date === 'string' ? r.purchase_date : '',
            expiryDate: typeof r.expiry_date === 'string' ? r.expiry_date : '',
          })),
          sales: (salesRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            voucherNo: r.voucher_no,
            date: r.date,
            customerName: r.customer_name || '',
            customerPhone: r.customer_phone || '',
            paymentMethod: r.payment_method,
            items: r.items || [],
            subtotal: Number(r.subtotal),
            discount: Number(r.discount),
            total: Number(r.total),
            totalCost: Number(r.total_cost),
            profit: Number(r.profit),
            paidAmount: Number(r.paid_amount),
            note: r.note || '',
          })),
          purchases: (purchRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            refNo: r.ref_no,
            date: r.date,
            supplierName: r.supplier_name,
            items: r.items || [],
            totalAmount: Number(r.total_amount),
            paidAmount: Number(r.paid_amount),
            status: r.status,
            note: r.note || '',
          })),
          stockLogs: (logsRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            productId: r.product_id,
            productName: r.product_name,
            type: r.type,
            quantity: Number(r.quantity),
            previousStock: Number(r.previous_stock),
            newStock: Number(r.new_stock),
            reason: r.reason,
            date: r.date,
          })),
          debts: (debtsRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            type: r.type,
            partyName: r.party_name,
            phone: r.phone || '',
            referenceNo: r.reference_no || '',
            totalAmount: Number(r.total_amount),
            paidAmount: Number(r.paid_amount),
            remainingAmount: Number(r.remaining_amount),
            dueDate: r.due_date,
            status: r.status,
            note: r.note || '',
          })),
          expenses: (expRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            date: r.date,
            category: r.category,
            title: r.title,
            amount: Number(r.amount),
            note: r.note || '',
          })),
          deliveries: (delivRes.data || []).map((r) => ({
            id: r.id,
            ownerId: r.owner_id,
            voucherNo: r.voucher_no,
            date: r.date,
            customerName: r.customer_name,
            phone: r.phone || '',
            address: r.address,
            courierName: r.courier_name,
            deliveryFee: Number(r.delivery_fee),
            codAmount: Number(r.cod_amount),
            status: r.status,
            note: r.note || '',
          })),
        },
      });
    } catch (err) {
      console.error('Supabase pull error:', err);
      return res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to pull data from Supabase.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Billing QR Config & Customer Payment Submission Endpoints (KPay / WavePay)
  // ---------------------------------------------------------------------------
  interface StoredBillingConfig {
    kpayAccountName: string;
    kpayNumber: string;
    kpayQrImage: string;
    waveAccountName: string;
    waveNumber: string;
    waveQrImage: string;
    viberPhone: string;
    updatedAtMs: number;
  }

  interface StoredBillingOrder {
    id: string;
    ownerId: string;
    packageId: string;
    packageName: string;
    durationDays: number;
    amountMmk: number;
    paymentMethod: 'free_trial' | 'kbzpay' | 'wavepay';
    transactionRef: string;
    screenshotUrl: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    currentPassCode: string;
    status: 'pending' | 'approved' | 'rejected';
    issuedPassCode: string;
    adminNote: string;
    createdAtMs: number;
    updatedAtMs: number;
  }

  const billingStorePath = path.resolve(__dirname, '.data', 'billing-store.json');
  const defaultBillingConfig: StoredBillingConfig = {
    kpayAccountName: 'Lin Pos System',
    kpayNumber: '09970340032',
    kpayQrImage: '',
    waveAccountName: 'Lin Pos System',
    waveNumber: '09970340032',
    waveQrImage: '',
    viberPhone: '09970340032',
    updatedAtMs: 0,
  };

  function readBillingStore(): { config: StoredBillingConfig; orders: StoredBillingOrder[] } {
    try {
      if (fs.existsSync(billingStorePath)) {
        const raw = JSON.parse(fs.readFileSync(billingStorePath, 'utf8')) as {
          config?: Partial<StoredBillingConfig>;
          orders?: StoredBillingOrder[];
        };
        return {
          config: { ...defaultBillingConfig, ...(raw.config || {}) },
          orders: Array.isArray(raw.orders) ? raw.orders : [],
        };
      }
    } catch (err) {
      console.warn('Could not read billing store:', err);
    }
    return { config: { ...defaultBillingConfig }, orders: [] };
  }

  function writeBillingStore(data: { config: StoredBillingConfig; orders: StoredBillingOrder[] }) {
    try {
      fs.mkdirSync(path.dirname(billingStorePath), { recursive: true });
      fs.writeFileSync(billingStorePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      console.warn('Could not persist billing store:', err);
    }
  }

  async function verifyAdminBearerToken(
    req: express.Request
  ): Promise<{ ok: boolean; email?: string; token?: string; provider?: 'supabase' | 'firebase' }> {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) return { ok: false };

    const provider = String(req.headers['x-auth-provider'] || '').toLowerCase();

    if (provider !== 'firebase') {
      const { url, key } = getSupabaseConfig();
      if (url && key) {
        try {
          const sb = createClient(url, key, {
            auth: { persistSession: false, autoRefreshToken: false },
          });
          const { data } = await sb.auth.getUser(token);
          const email = (data?.user?.email || '').trim().toLowerCase();
          if (email === 'loveking20178@gmail.com') {
            return { ok: true, email, token, provider: 'supabase' };
          }
        } catch {
          // Try Firebase fallback
        }
      }
    }

    try {
      const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
      if (fs.existsSync(fbCfgPath)) {
        const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as { apiKey?: string };
        if (fbCfg.apiKey) {
          const resp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
              fbCfg.apiKey
            )}`,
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
      // Ignore Firebase lookup failure
    }

    return { ok: false };
  }

  function getServerSupabaseForBilling(userJwt?: string) {
    const { url, key } = getSupabaseConfig();
    if (!url || !key) return null;
    const isServiceRole = Boolean(
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
        key === process.env.SUPABASE_SERVICE_ROLE_KEY.trim()
    );
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      ...(userJwt && !isServiceRole
        ? { global: { headers: { Authorization: `Bearer ${userJwt}` } } }
        : {}),
    });
  }

  async function readBillingConfigFromSupabase(
    userJwt?: string
  ): Promise<StoredBillingConfig | null> {
    const sb = getServerSupabaseForBilling(userJwt);
    if (!sb) return null;
    try {
      const { data, error } = await sb
        .from('pos_billing_config')
        .select('*')
        .eq('id', 'public')
        .maybeSingle();
      if (!error && data) {
        return {
          kpayAccountName: String(data.kpay_account_name || 'Lin Pos System'),
          kpayNumber: String(data.kpay_number || '09970340032'),
          kpayQrImage: sanitizeQrOrShotDataUrl(data.kpay_qr_image),
          waveAccountName: String(data.wave_account_name || 'Lin Pos System'),
          waveNumber: String(data.wave_number || '09970340032'),
          waveQrImage: sanitizeQrOrShotDataUrl(data.wave_qr_image),
          viberPhone: String(data.viber_phone || '09970340032'),
          updatedAtMs: data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0,
        };
      }
    } catch {
      // Fallback to pos_shops config slot below
    }

    try {
      const { data, error } = await sb
        .from('pos_shops')
        .select('receipt_footer,updated_at')
        .eq('owner_id', '__linpos_billing_config__')
        .maybeSingle();
      if (!error && data && typeof data.receipt_footer === 'string' && data.receipt_footer.trim().startsWith('{')) {
        const parsed = JSON.parse(data.receipt_footer) as Partial<StoredBillingConfig>;
        return {
          kpayAccountName: String(parsed.kpayAccountName || 'Lin Pos System'),
          kpayNumber: String(parsed.kpayNumber || '09970340032'),
          kpayQrImage: sanitizeQrOrShotDataUrl(parsed.kpayQrImage),
          waveAccountName: String(parsed.waveAccountName || 'Lin Pos System'),
          waveNumber: String(parsed.waveNumber || '09970340032'),
          waveQrImage: sanitizeQrOrShotDataUrl(parsed.waveQrImage),
          viberPhone: String(parsed.viberPhone || '09970340032'),
          updatedAtMs:
            Number(parsed.updatedAtMs) ||
            (data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0),
        };
      }
    } catch {
      // Ignore fallback miss
    }

    return null;
  }

  async function writeBillingConfigToSupabase(
    cfg: StoredBillingConfig,
    adminEmail: string,
    userJwt?: string
  ): Promise<void> {
    const sb = getServerSupabaseForBilling(userJwt);
    if (!sb) return;
    try {
      const { error } = await sb.from('pos_billing_config').upsert({
        id: 'public',
        kpay_account_name: cfg.kpayAccountName,
        kpay_number: cfg.kpayNumber,
        kpay_qr_image: cfg.kpayQrImage,
        wave_account_name: cfg.waveAccountName,
        wave_number: cfg.waveNumber,
        wave_qr_image: cfg.waveQrImage,
        viber_phone: cfg.viberPhone,
        updated_by: adminEmail,
        updated_at: new Date(cfg.updatedAtMs || Date.now()).toISOString(),
      });
      if (!error) return;
    } catch {
      // Fallback below
    }

    try {
      await sb.from('pos_shops').upsert({
        owner_id: '__linpos_billing_config__',
        shop_name: 'Lin Pos System Billing',
        receipt_footer: JSON.stringify(cfg),
        updated_at: new Date(cfg.updatedAtMs || Date.now()).toISOString(),
      });
    } catch {
      // Non-fatal
    }
  }

  function sanitizeQrOrShotDataUrl(raw: unknown): string {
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

  async function notifyTelegramNewBillingOrder(order: StoredBillingOrder) {
    const { token, chatId } = getTelegramConfig();
    if (!token || !chatId) return;

    const methodLabel =
      order.paymentMethod === 'kbzpay'
        ? 'KBZPay'
        : order.paymentMethod === 'wavepay'
        ? 'WavePay'
        : 'First Month FREE Trial';

    const captionLines = [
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
    ].filter(Boolean);

    const text = captionLines.join('\n').slice(0, 1000);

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
          form.append(
            'photo',
            new Blob([buf], { type: `image/${ext}` }),
            `receipt-${order.id}.${ext}`
          );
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
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
        }),
      });
    } catch (err) {
      console.warn('Billing Telegram notification failed:', err);
    }
  }

  async function readBillingConfigFromFirestore(): Promise<StoredBillingConfig | null> {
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
            'Lin Pos System',
          kpayNumber:
            String(fields.kpayNumber?.stringValue || '').trim().slice(0, 40) || '09970340032',
          kpayQrImage: sanitizeQrOrShotDataUrl(fields.kpayQrImage?.stringValue),
          waveAccountName:
            String(fields.waveAccountName?.stringValue || '').trim().slice(0, 120) ||
            'Lin Pos System',
          waveNumber:
            String(fields.waveNumber?.stringValue || '').trim().slice(0, 40) || '09970340032',
          waveQrImage: sanitizeQrOrShotDataUrl(fields.waveQrImage?.stringValue),
          viberPhone:
            String(fields.viberPhone?.stringValue || '').trim().slice(0, 40) || '09970340032',
          updatedAtMs,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch {
      return null;
    }
  }

  app.get('/api/billing/config', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const store = readBillingStore();
    const [sbConfig, fbConfig] = await Promise.all([
      readBillingConfigFromSupabase(),
      readBillingConfigFromFirestore(),
    ]);
    const candidates = [store.config, sbConfig, fbConfig].filter(
      (c): c is StoredBillingConfig => Boolean(c)
    );
    const best = candidates.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))[0];
    return res.json({ ok: true, config: best || store.config });
  });

  app.put('/api/billing/config', async (req, res) => {
    const authCheck = await verifyAdminBearerToken(req);
    if (!authCheck.ok) {
      return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const store = readBillingStore();
    const nextConfig: StoredBillingConfig = {
      kpayAccountName:
        String(body.kpayAccountName ?? store.config.kpayAccountName).trim().slice(0, 120) ||
        'Lin Pos System',
      kpayNumber:
        String(body.kpayNumber ?? store.config.kpayNumber).trim().slice(0, 40) || '09970340032',
      kpayQrImage: sanitizeQrOrShotDataUrl(body.kpayQrImage),
      waveAccountName:
        String(body.waveAccountName ?? store.config.waveAccountName).trim().slice(0, 120) ||
        'Lin Pos System',
      waveNumber:
        String(body.waveNumber ?? store.config.waveNumber).trim().slice(0, 40) || '09970340032',
      waveQrImage: sanitizeQrOrShotDataUrl(body.waveQrImage),
      viberPhone:
        String(body.viberPhone ?? store.config.viberPhone).trim().slice(0, 40) || '09970340032',
      updatedAtMs: Date.now(),
    };
    writeBillingStore({ config: nextConfig, orders: store.orders });
    await writeBillingConfigToSupabase(
      nextConfig,
      authCheck.email || 'loveking20178@gmail.com',
      authCheck.provider === 'supabase' ? authCheck.token : undefined
    );
    return res.json({ ok: true, config: nextConfig });
  });

  app.get('/api/billing/orders', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const store = readBillingStore();
    const authCheck = await verifyAdminBearerToken(req);
    if (authCheck.ok) {
      const sb = getServerSupabaseForBilling(
        authCheck.provider === 'supabase' ? authCheck.token : undefined
      );
      if (sb) {
        try {
          const { data, error } = await sb
            .from('pos_billing_orders')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100);
          if (!error && Array.isArray(data)) {
            const merged = new Map<string, StoredBillingOrder>();
            store.orders.forEach((o) => merged.set(o.id, o));
            data.forEach((r) => {
              const id = String(r.id || '');
              if (!id) return;
              merged.set(id, {
                id,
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
                screenshotUrl: sanitizeQrOrShotDataUrl(r.screenshot_url),
                customerName: String(r.customer_name || ''),
                customerPhone: String(r.customer_phone || ''),
                customerEmail: String(r.customer_email || ''),
                currentPassCode: String(r.current_pass_code || ''),
                status:
                  r.status === 'approved' || r.status === 'rejected' ? r.status : 'pending',
                issuedPassCode: String(r.issued_pass_code || ''),
                adminNote: String(r.admin_note || ''),
                createdAtMs: r.created_at ? Date.parse(String(r.created_at)) || 0 : 0,
                updatedAtMs: r.updated_at ? Date.parse(String(r.updated_at)) || 0 : 0,
              });
            });
            return res.json({
              ok: true,
              orders: Array.from(merged.values()).sort(
                (a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0)
              ),
            });
          }
        } catch {
          // Fallback to local store
        }
      }
      return res.json({ ok: true, orders: store.orders });
    }

    const idsParam = typeof req.query.ids === 'string' ? req.query.ids : '';
    const requestedIds = new Set(
      idsParam
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[a-zA-Z0-9_-]{6,64}$/.test(s))
        .slice(0, 20)
    );
    if (requestedIds.size === 0) {
      return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }
    const matching = store.orders.filter((o) => requestedIds.has(o.id));
    return res.json({ ok: true, orders: matching });
  });

  app.post('/api/billing/orders', async (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const packageId = String(body.packageId || '').trim().slice(0, 48);
    const packageName = String(body.packageName || '').trim().slice(0, 120);
    const durationDays = Math.min(3650, Math.max(1, Math.round(Number(body.durationDays) || 30)));
    const amountMmk = Math.min(100000000, Math.max(0, Math.round(Number(body.amountMmk) || 0)));
    const paymentMethod = String(body.paymentMethod || '').trim() as
      | 'free_trial'
      | 'kbzpay'
      | 'wavepay';
    const transactionRef = String(body.transactionRef || '').trim().slice(0, 20);
    const screenshotUrl = sanitizeQrOrShotDataUrl(body.screenshotUrl);
    const customerName = String(body.customerName || '').trim().slice(0, 120);
    const customerPhone = String(body.customerPhone || '').trim().slice(0, 40);
    const customerEmail = String(body.customerEmail || '').trim().slice(0, 160);
    const currentPassCode = String(body.currentPassCode || '').trim().toUpperCase().slice(0, 40);
    const ownerId =
      String(body.ownerId || 'guest').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) ||
      'guest';

    if (!packageId || !packageName) {
      return res.status(400).json({ ok: false, error: 'Package selection is required.' });
    }
    if (!['free_trial', 'kbzpay', 'wavepay'].includes(paymentMethod)) {
      return res.status(400).json({ ok: false, error: 'Invalid payment method.' });
    }
    if (paymentMethod !== 'free_trial') {
      if (!/^\d{6}$/.test(transactionRef)) {
        return res.status(400).json({
          ok: false,
          error: 'Transaction Reference must be exactly 6 digits.',
        });
      }
      if (!screenshotUrl) {
        return res.status(400).json({
          ok: false,
          error: 'Payment screenshot image is required.',
        });
      }
    }
    if (!customerName && !customerPhone && !customerEmail) {
      return res.status(400).json({
        ok: false,
        error: 'Please enter your Shop Name, Phone/Viber, or Email.',
      });
    }

    const nowMs = Date.now();
    const rawId = typeof body.id === 'string' ? body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const id = rawId || `ord_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;

    const order: StoredBillingOrder = {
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
      status: 'pending',
      issuedPassCode: '',
      adminNote: '',
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };

    const store = readBillingStore();
    const filtered = store.orders.filter((o) => o.id !== id);
    const nextOrders = [order, ...filtered].slice(0, 250);
    writeBillingStore({ config: store.config, orders: nextOrders });

    const sb = getServerSupabaseForBilling();
    if (sb) {
      try {
        await sb.from('pos_billing_orders').insert({
          id: order.id,
          owner_id: order.ownerId,
          package_id: order.packageId,
          package_name: order.packageName,
          duration_days: order.durationDays,
          amount_mmk: order.amountMmk,
          payment_method: order.paymentMethod,
          transaction_ref: order.transactionRef,
          screenshot_url: order.screenshotUrl,
          customer_name: order.customerName,
          customer_phone: order.customerPhone,
          customer_email: order.customerEmail,
          current_pass_code: order.currentPassCode,
          status: 'pending',
          issued_pass_code: '',
          admin_note: '',
          created_at: new Date(nowMs).toISOString(),
          updated_at: new Date(nowMs).toISOString(),
        });
      } catch {
        // Non-fatal
      }
    }

    void notifyTelegramNewBillingOrder(order);
    return res.json({ ok: true, order, persisted: true });
  });

  app.patch('/api/billing/orders/:id', async (req, res) => {
    const authCheck = await verifyAdminBearerToken(req);
    if (!authCheck.ok) {
      return res.status(403).json({ ok: false, error: 'Administrator verification required.' });
    }
    const id = String(req.params.id || '').trim();
    const body = (req.body || {}) as Record<string, unknown>;
    const status = String(body.status || '').trim() as 'pending' | 'approved' | 'rejected';
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      return res.status(400).json({ ok: false, error: 'Invalid status.' });
    }
    const issuedPassCode = String(body.issuedPassCode ?? '').trim().toUpperCase().slice(0, 40);
    const adminNote = String(body.adminNote ?? '').trim().slice(0, 240);

    const store = readBillingStore();
    const idx = store.orders.findIndex((o) => o.id === id);
    const nowMs = Date.now();

    const sb = getServerSupabaseForBilling(
      authCheck.provider === 'supabase' ? authCheck.token : undefined
    );
    if (sb) {
      try {
        await sb
          .from('pos_billing_orders')
          .update({
            status,
            issued_pass_code: issuedPassCode,
            admin_note: adminNote,
            updated_at: new Date(nowMs).toISOString(),
          })
          .eq('id', id);
      } catch {
        // Non-fatal
      }
    }

    if (idx === -1) {
      return res.json({
        ok: true,
        order: { id, status, issuedPassCode, adminNote, updatedAtMs: nowMs },
      });
    }

    const updated: StoredBillingOrder = {
      ...store.orders[idx],
      status,
      issuedPassCode: issuedPassCode || store.orders[idx].issuedPassCode || '',
      adminNote: adminNote || store.orders[idx].adminNote || '',
      updatedAtMs: nowMs,
    };
    const nextOrders = [...store.orders];
    nextOrders[idx] = updated;
    writeBillingStore({ config: store.config, orders: nextOrders });
    return res.json({ ok: true, order: updated });
  });

  if (process.env.NODE_ENV !== 'production') {
    // This middleware server explicitly disables Vite HMR/WebSockets below, so signal plugins (e.g. vite-plugin-pwa) not to emit import.meta.hot.send calls.
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // When HMR is disabled in middleware mode, Vite 8 still serves /@vite/client
    // with an active WebSocket transport.connect() call against port 24678.
    // Neutralize the WebSocket connection while keeping all exports (updateStyle,
    // removeStyle, createHotContext, injectQuery, ErrorOverlay) intact.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patchedCode = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'setupForwardConsoleHandler(transport, forwardConsole);',
            '/* Console forwarding disabled with HMR */'
          )
          .replace(
            'wsTransport.send(data);',
            '/* HMR send disabled */'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.status(200).send(patchedCode);
      } catch (err) {
        return next(err);
      }
    });

    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).send('export default function registerDevSW() {}\n');
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ShwePOS server running at http://localhost:${PORT}`);
  });
}

startServer();
