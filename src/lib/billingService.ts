import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { getClientSupabase } from './supabaseSync';
import { timestampToMs } from './accessControl';
import { sanitizeProductImageUrl } from './imageUtils';
import {
  DEFAULT_BILLING_PAYMENT_CONFIG,
  type BillingOrderRecord,
  type BillingPaymentConfig,
  type BillingPaymentMethod,
} from './billingPackages';

const LOCAL_ORDER_IDS_KEY = 'linpos_my_billing_order_ids_v1';
const LOCAL_BILLING_CONFIG_KEY = 'linpos_billing_config_v1';

function loadLocalOrderIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_ORDER_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(x)).slice(0, 20)
      : [];
  } catch {
    return [];
  }
}

function saveLocalOrderId(id: string): void {
  try {
    const cur = loadLocalOrderIds().filter((x) => x !== id);
    localStorage.setItem(LOCAL_ORDER_IDS_KEY, JSON.stringify([id, ...cur].slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeConfigObject(raw: Partial<BillingPaymentConfig> | null | undefined): BillingPaymentConfig {
  return {
    kpayAccountName: String(raw?.kpayAccountName || DEFAULT_BILLING_PAYMENT_CONFIG.kpayAccountName).trim().slice(0, 120) || 'Lin Pos System',
    kpayNumber: String(raw?.kpayNumber || DEFAULT_BILLING_PAYMENT_CONFIG.kpayNumber).trim().slice(0, 40) || '09970340032',
    kpayQrImage: sanitizeProductImageUrl(raw?.kpayQrImage),
    waveAccountName: String(raw?.waveAccountName || DEFAULT_BILLING_PAYMENT_CONFIG.waveAccountName).trim().slice(0, 120) || 'Lin Pos System',
    waveNumber: String(raw?.waveNumber || DEFAULT_BILLING_PAYMENT_CONFIG.waveNumber).trim().slice(0, 40) || '09970340032',
    waveQrImage: sanitizeProductImageUrl(raw?.waveQrImage),
    viberPhone: String(raw?.viberPhone || DEFAULT_BILLING_PAYMENT_CONFIG.viberPhone).trim().slice(0, 40) || '09970340032',
    updatedAtMs: Number(raw?.updatedAtMs || 0),
  };
}

function loadLocalBillingConfig(): BillingPaymentConfig | null {
  try {
    const raw = localStorage.getItem(LOCAL_BILLING_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BillingPaymentConfig>;
    return sanitizeConfigObject(parsed);
  } catch {
    return null;
  }
}

function saveLocalBillingConfig(cfg: BillingPaymentConfig): void {
  try {
    localStorage.setItem(LOCAL_BILLING_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

async function getAdminAuthHeaders(): Promise<{ headers: Record<string, string> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const fbUser = auth.currentUser;
  if (fbUser) {
    try {
      const token = await fbUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['x-auth-provider'] = 'firebase';
        return { headers };
      }
    } catch {
      // Fallback to Supabase token
    }
  }
  const sb = getClientSupabase();
  if (sb) {
    try {
      const { data } = await sb.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers['x-auth-provider'] = 'supabase';
      }
    } catch {
      // Ignore
    }
  }
  return { headers };
}

function mapDocToOrder(id: string, d: Record<string, unknown>): BillingOrderRecord {
  const method = d.paymentMethod;
  const status = d.status;
  return {
    id,
    ownerId: String(d.ownerId || ''),
    packageId: String(d.packageId || ''),
    packageName: String(d.packageName || ''),
    durationDays: Number(d.durationDays || 30),
    amountMmk: Number(d.amountMmk || 0),
    paymentMethod:
      method === 'kbzpay' || method === 'wavepay' || method === 'free_trial'
        ? method
        : 'kbzpay',
    transactionRef: String(d.transactionRef || ''),
    screenshotUrl: sanitizeProductImageUrl(d.screenshotUrl),
    customerName: String(d.customerName || ''),
    customerPhone: String(d.customerPhone || ''),
    customerEmail: String(d.customerEmail || ''),
    currentPassCode: String(d.currentPassCode || ''),
    status: status === 'approved' || status === 'rejected' ? status : 'pending',
    issuedPassCode: String(d.issuedPassCode || ''),
    adminNote: String(d.adminNote || ''),
    createdAtMs: timestampToMs(d.createdAt) || Number(d.createdAtMs || 0),
    updatedAtMs: timestampToMs(d.updatedAt) || Number(d.updatedAtMs || 0),
  };
}

function mapSupabaseOrderRow(r: Record<string, unknown>): BillingOrderRecord {
  const method = r.payment_method;
  const status = r.status;
  return {
    id: String(r.id || ''),
    ownerId: String(r.owner_id || ''),
    packageId: String(r.package_id || ''),
    packageName: String(r.package_name || ''),
    durationDays: Number(r.duration_days || 30),
    amountMmk: Number(r.amount_mmk || 0),
    paymentMethod:
      method === 'kbzpay' || method === 'wavepay' || method === 'free_trial'
        ? method
        : 'kbzpay',
    transactionRef: String(r.transaction_ref || ''),
    screenshotUrl: sanitizeProductImageUrl(r.screenshot_url),
    customerName: String(r.customer_name || ''),
    customerPhone: String(r.customer_phone || ''),
    customerEmail: String(r.customer_email || ''),
    currentPassCode: String(r.current_pass_code || ''),
    status: status === 'approved' || status === 'rejected' ? status : 'pending',
    issuedPassCode: String(r.issued_pass_code || ''),
    adminNote: String(r.admin_note || ''),
    createdAtMs: r.created_at ? Date.parse(String(r.created_at)) || 0 : 0,
    updatedAtMs: r.updated_at ? Date.parse(String(r.updated_at)) || 0 : 0,
  };
}

function pickNewestConfig(candidates: Array<BillingPaymentConfig | null | undefined>): BillingPaymentConfig {
  const valid = candidates.filter((c): c is BillingPaymentConfig => Boolean(c));
  if (valid.length === 0) return { ...DEFAULT_BILLING_PAYMENT_CONFIG };
  return valid.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))[0];
}

export async function fetchBillingPaymentConfig(): Promise<BillingPaymentConfig> {
  const candidates: BillingPaymentConfig[] = [];
  const localCached = loadLocalBillingConfig();
  if (localCached) candidates.push(localCached);

  try {
    const resp = await fetch('/api/billing/config');
    if (resp.ok) {
      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await resp.json()) as { ok?: boolean; config?: Partial<BillingPaymentConfig> };
        if (data.ok && data.config) {
          candidates.push(sanitizeConfigObject(data.config));
        }
      }
    }
  } catch {
    // Ignore API network error
  }

  const sb = getClientSupabase();
  if (sb) {
    try {
      const { data, error } = await sb
        .from('pos_billing_config')
        .select('*')
        .eq('id', 'public')
        .maybeSingle();
      if (!error && data) {
        candidates.push(
          sanitizeConfigObject({
            kpayAccountName: String(data.kpay_account_name || ''),
            kpayNumber: String(data.kpay_number || ''),
            kpayQrImage: String(data.kpay_qr_image || ''),
            waveAccountName: String(data.wave_account_name || ''),
            waveNumber: String(data.wave_number || ''),
            waveQrImage: String(data.wave_qr_image || ''),
            viberPhone: String(data.viber_phone || ''),
            updatedAtMs: data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0,
          })
        );
      } else {
        const { data: shopSlot, error: slotErr } = await sb
          .from('pos_shops')
          .select('receipt_footer,updated_at')
          .eq('owner_id', '__linpos_billing_config__')
          .maybeSingle();
        if (
          !slotErr &&
          shopSlot &&
          typeof shopSlot.receipt_footer === 'string' &&
          shopSlot.receipt_footer.trim().startsWith('{')
        ) {
          const parsed = JSON.parse(shopSlot.receipt_footer) as Partial<BillingPaymentConfig>;
          candidates.push(
            sanitizeConfigObject({
              ...parsed,
              updatedAtMs:
                Number(parsed.updatedAtMs) ||
                (shopSlot.updated_at ? Date.parse(String(shopSlot.updated_at)) || 0 : 0),
            })
          );
        }
      }
    } catch {
      // Ignore Supabase read miss
    }
  }

  try {
    const snap = await getDoc(doc(db, 'billingConfig', 'public'));
    if (snap.exists()) {
      const d = snap.data();
      candidates.push(
        sanitizeConfigObject({
          kpayAccountName: String(d.kpayAccountName || ''),
          kpayNumber: String(d.kpayNumber || ''),
          kpayQrImage: String(d.kpayQrImage || ''),
          waveAccountName: String(d.waveAccountName || ''),
          waveNumber: String(d.waveNumber || ''),
          waveQrImage: String(d.waveQrImage || ''),
          viberPhone: String(d.viberPhone || ''),
          updatedAtMs: timestampToMs(d.updatedAt),
        })
      );
    }
  } catch {
    // Fallback cleanly
  }

  const best = pickNewestConfig(candidates);
  if ((best.updatedAtMs || 0) > (localCached?.updatedAtMs || 0)) {
    saveLocalBillingConfig(best);
  }
  return best;
}

export async function saveBillingPaymentConfig(
  cfg: BillingPaymentConfig,
  adminUid: string,
  provider: 'firebase' | 'supabase'
): Promise<{ ok: boolean; error?: string }> {
  const nowMs = Date.now();
  const payload = sanitizeConfigObject({ ...cfg, updatedAtMs: nowMs });
  saveLocalBillingConfig(payload);

  if (provider === 'firebase' && auth.currentUser) {
    try {
      await setDoc(doc(db, 'billingConfig', 'public'), {
        kpayAccountName: payload.kpayAccountName,
        kpayNumber: payload.kpayNumber,
        kpayQrImage: payload.kpayQrImage,
        waveAccountName: payload.waveAccountName,
        waveNumber: payload.waveNumber,
        waveQrImage: payload.waveQrImage,
        viberPhone: payload.viberPhone,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'billingConfig/public');
    }
  }

  let supabaseSaved = false;
  let supabaseError = '';

  if (provider === 'supabase') {
    const sb = getClientSupabase();
    if (sb) {
      const nowIso = new Date(nowMs).toISOString();
      const { error: cfgErr } = await sb.from('pos_billing_config').upsert({
        id: 'public',
        kpay_account_name: payload.kpayAccountName,
        kpay_number: payload.kpayNumber,
        kpay_qr_image: payload.kpayQrImage,
        wave_account_name: payload.waveAccountName,
        wave_number: payload.waveNumber,
        wave_qr_image: payload.waveQrImage,
        viber_phone: payload.viberPhone,
        updated_by: adminUid,
        updated_at: nowIso,
      });
      if (!cfgErr) {
        supabaseSaved = true;
      } else {
        const { error: fallbackErr } = await sb.from('pos_shops').upsert({
          owner_id: '__linpos_billing_config__',
          shop_name: 'Lin Pos System Billing',
          receipt_footer: JSON.stringify(payload),
          updated_at: nowIso,
        });
        if (!fallbackErr) {
          supabaseSaved = true;
        } else {
          supabaseError = fallbackErr.message || cfgErr.message;
        }
      }
    }
  }

  let serverSaved = false;
  let serverError = '';

  try {
    const { headers } = await getAdminAuthHeaders();
    const resp = await fetch('/api/billing/config', {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.includes('application/json')) {
      serverSaved = true;
    } else if (contentType.includes('application/json')) {
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      serverError = data.error || `HTTP ${resp.status}`;
    } else {
      serverError = `HTTP ${resp.status}`;
    }
  } catch (err) {
    serverError = err instanceof Error ? err.message : 'Network error';
  }

  if (provider === 'firebase') {
    return { ok: true };
  }

  if (supabaseSaved || serverSaved) {
    return { ok: true };
  }

  return {
    ok: false,
    error: supabaseError || serverError || 'Failed to save QR payment settings.',
  };
}

export async function submitBillingOrder(input: {
  ownerId?: string;
  provider?: 'firebase' | 'supabase';
  packageId: string;
  packageName: string;
  durationDays: number;
  amountMmk: number;
  paymentMethod: BillingPaymentMethod;
  transactionRef: string;
  screenshotUrl: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  currentPassCode: string;
}): Promise<{ ok: boolean; order?: BillingOrderRecord; error?: string }> {
  const nowMs = Date.now();
  const orderId = `ord_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
  const safeShot = sanitizeProductImageUrl(input.screenshotUrl);

  const fallbackOrder: BillingOrderRecord = {
    id: orderId,
    ownerId: input.ownerId || 'guest',
    packageId: input.packageId.slice(0, 48),
    packageName: input.packageName.slice(0, 120),
    durationDays: Math.min(3650, Math.max(1, Math.round(input.durationDays))),
    amountMmk: Math.max(0, Math.round(input.amountMmk)),
    paymentMethod: input.paymentMethod,
    transactionRef: input.transactionRef.slice(0, 20),
    screenshotUrl: safeShot,
    customerName: input.customerName.slice(0, 120),
    customerPhone: input.customerPhone.slice(0, 40),
    customerEmail: input.customerEmail.slice(0, 160),
    currentPassCode: input.currentPassCode.slice(0, 40),
    status: 'pending',
    issuedPassCode: '',
    adminNote: '',
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  let createdOrder: BillingOrderRecord | null = null;
  let serverErr = '';

  try {
    const serverResp = await fetch('/api/billing/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fallbackOrder),
    });
    const contentType = serverResp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const serverJson = (await serverResp.json().catch(() => ({}))) as {
        ok?: boolean;
        order?: BillingOrderRecord;
        error?: string;
      };
      if (serverResp.ok && serverJson.ok && serverJson.order) {
        createdOrder = serverJson.order;
      } else if (!serverResp.ok) {
        serverErr = serverJson.error || `HTTP ${serverResp.status}`;
        if (serverResp.status === 400) {
          return { ok: false, error: serverErr };
        }
      }
    }
  } catch (err) {
    serverErr = err instanceof Error ? err.message : 'Network error';
  }

  const sb = getClientSupabase();
  let sbInserted = false;
  if (sb) {
    try {
      const { error } = await sb.from('pos_billing_orders').upsert({
        id: orderId,
        owner_id: fallbackOrder.ownerId,
        package_id: fallbackOrder.packageId,
        package_name: fallbackOrder.packageName,
        duration_days: fallbackOrder.durationDays,
        amount_mmk: fallbackOrder.amountMmk,
        payment_method: fallbackOrder.paymentMethod,
        transaction_ref: fallbackOrder.transactionRef,
        screenshot_url: fallbackOrder.screenshotUrl,
        customer_name: fallbackOrder.customerName,
        customer_phone: fallbackOrder.customerPhone,
        customer_email: fallbackOrder.customerEmail,
        current_pass_code: fallbackOrder.currentPassCode,
        status: 'pending',
        issued_pass_code: '',
        admin_note: '',
        created_at: new Date(nowMs).toISOString(),
        updated_at: new Date(nowMs).toISOString(),
      });
      if (!error) {
        sbInserted = true;
      }
    } catch {
      // Non-fatal
    }
  }

  let fbInserted = false;
  if (input.provider === 'firebase' && auth.currentUser && auth.currentUser.emailVerified) {
    const uid = auth.currentUser.uid;
    try {
      await setDoc(doc(db, 'billingOrders', orderId), {
        ownerId: uid,
        packageId: fallbackOrder.packageId,
        packageName: fallbackOrder.packageName,
        durationDays: fallbackOrder.durationDays,
        amountMmk: fallbackOrder.amountMmk,
        paymentMethod: fallbackOrder.paymentMethod,
        transactionRef: fallbackOrder.transactionRef,
        screenshotUrl: safeShot,
        customerName: fallbackOrder.customerName,
        customerPhone: fallbackOrder.customerPhone,
        customerEmail: fallbackOrder.customerEmail,
        currentPassCode: fallbackOrder.currentPassCode,
        status: 'pending',
        issuedPassCode: '',
        adminNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      fbInserted = true;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `billingOrders/${orderId}`);
    }
  }

  if (!createdOrder && !sbInserted && !fbInserted) {
    return { ok: false, error: serverErr || 'Failed to submit payment order.' };
  }

  saveLocalOrderId(orderId);
  return { ok: true, order: createdOrder || fallbackOrder };
}

export async function fetchMyBillingOrders(uid?: string, provider?: 'firebase' | 'supabase'): Promise<BillingOrderRecord[]> {
  const merged = new Map<string, BillingOrderRecord>();
  const localIds = loadLocalOrderIds();

  if (localIds.length > 0) {
    try {
      const resp = await fetch(`/api/billing/orders?ids=${encodeURIComponent(localIds.join(','))}`);
      if (resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
        const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
        if (data.ok && Array.isArray(data.orders)) {
          data.orders.forEach((o) => merged.set(o.id, o));
        }
      }
    } catch {
      // Ignore network error
    }
  }

  if (provider === 'supabase' && uid) {
    const sb = getClientSupabase();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('pos_billing_orders')
          .select('*')
          .eq('owner_id', uid)
          .order('created_at', { ascending: false })
          .limit(25);
        if (!error && Array.isArray(data)) {
          data.forEach((r) => {
            const mapped = mapSupabaseOrderRow(r as Record<string, unknown>);
            if (mapped.id) merged.set(mapped.id, mapped);
          });
        }
      } catch {
        // Ignore
      }
    }
  }

  if (provider === 'firebase' && uid && auth.currentUser) {
    try {
      const q = query(
        collection(db, 'billingOrders'),
        where('ownerId', '==', uid),
        limit(25)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        merged.set(d.id, mapDocToOrder(d.id, d.data()));
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'billingOrders');
    }
  }

  return Array.from(merged.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

export async function fetchAdminBillingOrders(provider?: 'firebase' | 'supabase'): Promise<BillingOrderRecord[]> {
  const merged = new Map<string, BillingOrderRecord>();

  try {
    const { headers } = await getAdminAuthHeaders();
    const resp = await fetch('/api/billing/orders', { headers });
    if (resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
      const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
      if (data.ok && Array.isArray(data.orders)) {
        data.orders.forEach((o) => merged.set(o.id, o));
      }
    }
  } catch {
    // Ignore
  }

  if (provider === 'supabase') {
    const sb = getClientSupabase();
    if (sb) {
      try {
        const { data, error } = await sb
          .from('pos_billing_orders')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);
        if (!error && Array.isArray(data)) {
          data.forEach((r) => {
            const mapped = mapSupabaseOrderRow(r as Record<string, unknown>);
            if (mapped.id) merged.set(mapped.id, mapped);
          });
        }
      } catch {
        // Ignore
      }
    }
  }

  if (provider === 'firebase' && auth.currentUser) {
    try {
      const q = query(
        collection(db, 'billingOrders'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      const snap = await getDocs(q);
      snap.docs.forEach((d) => {
        merged.set(d.id, mapDocToOrder(d.id, d.data()));
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'billingOrders');
    }
  }

  return Array.from(merged.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

export async function updateBillingOrderStatus(options: {
  order: BillingOrderRecord;
  status: 'approved' | 'rejected';
  issuedPassCode?: string;
  adminNote?: string;
  provider?: 'firebase' | 'supabase';
}): Promise<{ ok: boolean; error?: string }> {
  const { order, status, issuedPassCode = '', adminNote = '', provider } = options;

  try {
    const { headers } = await getAdminAuthHeaders();
    await fetch(`/api/billing/orders/${encodeURIComponent(order.id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ status, issuedPassCode, adminNote }),
    });
  } catch {
    // Continue to cloud DB update
  }

  if (provider === 'supabase') {
    const sb = getClientSupabase();
    if (sb) {
      try {
        await sb
          .from('pos_billing_orders')
          .update({
            status,
            issued_pass_code: issuedPassCode.trim().toUpperCase().slice(0, 40),
            admin_note: adminNote.trim().slice(0, 240),
            updated_at: new Date().toISOString(),
          })
          .eq('id', order.id);
      } catch {
        // Ignore
      }
    }
  }

  if (provider === 'firebase' && auth.currentUser) {
    try {
      const ref = doc(db, 'billingOrders', order.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          status,
          issuedPassCode: issuedPassCode.trim().toUpperCase().slice(0, 40),
          adminNote: adminNote.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `billingOrders/${order.id}`);
    }
  }

  return { ok: true };
}
