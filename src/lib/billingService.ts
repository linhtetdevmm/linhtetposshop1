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

export async function fetchBillingPaymentConfig(): Promise<BillingPaymentConfig> {
  let serverConfig: BillingPaymentConfig | null = null;
  try {
    const resp = await fetch('/api/billing/config');
    if (resp.ok) {
      const data = (await resp.json()) as { ok?: boolean; config?: Partial<BillingPaymentConfig> };
      if (data.ok && data.config) {
        serverConfig = {
          ...DEFAULT_BILLING_PAYMENT_CONFIG,
          ...data.config,
          kpayQrImage: sanitizeProductImageUrl(data.config.kpayQrImage),
          waveQrImage: sanitizeProductImageUrl(data.config.waveQrImage),
        };
      }
    }
  } catch {
    // Ignore network error, try Firestore or defaults
  }

  try {
    const snap = await getDoc(doc(db, 'billingConfig', 'public'));
    if (snap.exists()) {
      const d = snap.data();
      const fbConfig: BillingPaymentConfig = {
        kpayAccountName: String(d.kpayAccountName || DEFAULT_BILLING_PAYMENT_CONFIG.kpayAccountName),
        kpayNumber: String(d.kpayNumber || DEFAULT_BILLING_PAYMENT_CONFIG.kpayNumber),
        kpayQrImage: sanitizeProductImageUrl(d.kpayQrImage),
        waveAccountName: String(d.waveAccountName || DEFAULT_BILLING_PAYMENT_CONFIG.waveAccountName),
        waveNumber: String(d.waveNumber || DEFAULT_BILLING_PAYMENT_CONFIG.waveNumber),
        waveQrImage: sanitizeProductImageUrl(d.waveQrImage),
        viberPhone: String(d.viberPhone || DEFAULT_BILLING_PAYMENT_CONFIG.viberPhone),
        updatedAtMs: timestampToMs(d.updatedAt),
      };
      if (!serverConfig || (fbConfig.updatedAtMs || 0) >= (serverConfig.updatedAtMs || 0)) {
        return fbConfig;
      }
    }
  } catch {
    // Fallback cleanly to server config or default config
  }

  return serverConfig || { ...DEFAULT_BILLING_PAYMENT_CONFIG };
}

export async function saveBillingPaymentConfig(
  cfg: BillingPaymentConfig,
  adminUid: string,
  provider: 'firebase' | 'supabase'
): Promise<{ ok: boolean; error?: string }> {
  const payload = {
    kpayAccountName: cfg.kpayAccountName.trim().slice(0, 120) || 'Lin Pos System',
    kpayNumber: cfg.kpayNumber.trim().slice(0, 40) || '09970340032',
    kpayQrImage: sanitizeProductImageUrl(cfg.kpayQrImage),
    waveAccountName: cfg.waveAccountName.trim().slice(0, 120) || 'Lin Pos System',
    waveNumber: cfg.waveNumber.trim().slice(0, 40) || '09970340032',
    waveQrImage: sanitizeProductImageUrl(cfg.waveQrImage),
    viberPhone: cfg.viberPhone.trim().slice(0, 40) || '09970340032',
  };

  if (provider === 'firebase' && auth.currentUser) {
    try {
      await setDoc(doc(db, 'billingConfig', 'public'), {
        ...payload,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'billingConfig/public');
    }
  }

  try {
    const { headers } = await getAdminAuthHeaders();
    const resp = await fetch('/api/billing/config', {
      method: 'PUT',
      headers,
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (provider === 'supabase') {
        return { ok: false, error: data.error || 'Failed to save QR payment settings.' };
      }
    }
  } catch {
    if (provider === 'supabase') {
      return { ok: false, error: 'Network error saving payment settings.' };
    }
  }

  return { ok: true };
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
  const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const safeShot = sanitizeProductImageUrl(input.screenshotUrl);

  const serverResp = await fetch('/api/billing/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: orderId,
      ownerId: input.ownerId || 'guest',
      packageId: input.packageId,
      packageName: input.packageName,
      durationDays: input.durationDays,
      amountMmk: input.amountMmk,
      paymentMethod: input.paymentMethod,
      transactionRef: input.transactionRef,
      screenshotUrl: safeShot,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      customerEmail: input.customerEmail,
      currentPassCode: input.currentPassCode,
    }),
  });

  const serverJson = (await serverResp.json().catch(() => ({}))) as {
    ok?: boolean;
    order?: BillingOrderRecord;
    error?: string;
  };

  if (!serverResp.ok || !serverJson.ok || !serverJson.order) {
    return {
      ok: false,
      error: serverJson.error || 'Failed to submit payment order.',
    };
  }

  saveLocalOrderId(orderId);

  if (input.provider === 'firebase' && auth.currentUser && auth.currentUser.emailVerified) {
    const uid = auth.currentUser.uid;
    try {
      await setDoc(doc(db, 'billingOrders', orderId), {
        ownerId: uid,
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `billingOrders/${orderId}`);
    }
  }

  return { ok: true, order: serverJson.order };
}

export async function fetchMyBillingOrders(uid?: string, provider?: 'firebase' | 'supabase'): Promise<BillingOrderRecord[]> {
  const merged = new Map<string, BillingOrderRecord>();
  const localIds = loadLocalOrderIds();

  if (localIds.length > 0) {
    try {
      const resp = await fetch(`/api/billing/orders?ids=${encodeURIComponent(localIds.join(','))}`);
      if (resp.ok) {
        const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
        if (data.ok && Array.isArray(data.orders)) {
          data.orders.forEach((o) => merged.set(o.id, o));
        }
      }
    } catch {
      // Ignore network error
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
    if (resp.ok) {
      const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
      if (data.ok && Array.isArray(data.orders)) {
        data.orders.forEach((o) => merged.set(o.id, o));
      }
    }
  } catch {
    // Ignore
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
    // Continue to Firestore update if Firebase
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
