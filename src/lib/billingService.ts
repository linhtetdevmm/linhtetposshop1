import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './firebase';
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
const BILLING_CONFIG_EVENT = 'linpos:billing-config-updated';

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
  return valid.sort((a, b) => {
    const dt = (b.updatedAtMs || 0) - (a.updatedAtMs || 0);
    if (dt !== 0) return dt;
    const bHasQr = b.kpayQrImage || b.waveQrImage ? 1 : 0;
    const aHasQr = a.kpayQrImage || a.waveQrImage ? 1 : 0;
    return bHasQr - aHasQr;
  })[0];
}

function broadcastBillingConfigUpdate(cfg: BillingPaymentConfig): void {
  saveLocalBillingConfig(cfg);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent<BillingPaymentConfig>(BILLING_CONFIG_EVENT, { detail: cfg }));
    } catch {
      // Ignore event error
    }
  }
}

export async function fetchBillingPaymentConfig(): Promise<BillingPaymentConfig> {
  const localCached = loadLocalBillingConfig();

  const [apiConfig, sbConfig, fbConfig] = await Promise.all([
    (async (): Promise<BillingPaymentConfig | null> => {
      try {
        const resp = await fetch(`/api/billing/config?_t=${Date.now()}`, {
          cache: 'no-store',
        });
        if (resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
          const data = (await resp.json()) as { ok?: boolean; config?: Partial<BillingPaymentConfig> };
          if (data.ok && data.config) {
            return sanitizeConfigObject(data.config);
          }
        }
      } catch {
        // Ignore API network error
      }
      return null;
    })(),

    (async (): Promise<BillingPaymentConfig | null> => {
      const sb = getClientSupabase();
      if (!sb) return null;
      try {
        const { data, error } = await sb
          .from('pos_billing_config')
          .select('*')
          .eq('id', 'public')
          .maybeSingle();
        if (!error && data) {
          return sanitizeConfigObject({
            kpayAccountName: String(data.kpay_account_name || ''),
            kpayNumber: String(data.kpay_number || ''),
            kpayQrImage: String(data.kpay_qr_image || ''),
            waveAccountName: String(data.wave_account_name || ''),
            waveNumber: String(data.wave_number || ''),
            waveQrImage: String(data.wave_qr_image || ''),
            viberPhone: String(data.viber_phone || ''),
            updatedAtMs: data.updated_at ? Date.parse(String(data.updated_at)) || 0 : 0,
          });
        }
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
          return sanitizeConfigObject({
            ...parsed,
            updatedAtMs:
              Number(parsed.updatedAtMs) ||
              (shopSlot.updated_at ? Date.parse(String(shopSlot.updated_at)) || 0 : 0),
          });
        }
      } catch {
        // Ignore Supabase read miss
      }
      return null;
    })(),

    (async (): Promise<BillingPaymentConfig | null> => {
      const ref = doc(db, 'billingConfig', 'public');
      try {
        const snap = await Promise.race([
          getDocFromServer(ref),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500)),
        ]);
        if (snap.exists()) {
          const d = snap.data();
          return sanitizeConfigObject({
            kpayAccountName: String(d.kpayAccountName || ''),
            kpayNumber: String(d.kpayNumber || ''),
            kpayQrImage: String(d.kpayQrImage || ''),
            waveAccountName: String(d.waveAccountName || ''),
            waveNumber: String(d.waveNumber || ''),
            waveQrImage: String(d.waveQrImage || ''),
            viberPhone: String(d.viberPhone || ''),
            updatedAtMs: timestampToMs(d.updatedAt),
          });
        }
      } catch {
        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const d = snap.data();
            return sanitizeConfigObject({
              kpayAccountName: String(d.kpayAccountName || ''),
              kpayNumber: String(d.kpayNumber || ''),
              kpayQrImage: String(d.kpayQrImage || ''),
              waveAccountName: String(d.waveAccountName || ''),
              waveNumber: String(d.waveNumber || ''),
              waveQrImage: String(d.waveQrImage || ''),
              viberPhone: String(d.viberPhone || ''),
              updatedAtMs: timestampToMs(d.updatedAt),
            });
          }
        } catch {
          // Offline / blocked fallback
        }
      }
      return null;
    })(),
  ]);

  const remoteCandidates = [apiConfig, sbConfig, fbConfig].filter(
    (c): c is BillingPaymentConfig => Boolean(c && ((c.updatedAtMs || 0) > 0 || c.kpayQrImage || c.waveQrImage))
  );

  const best =
    remoteCandidates.length > 0
      ? pickNewestConfig(remoteCandidates)
      : pickNewestConfig([localCached, apiConfig, sbConfig, fbConfig]);

  if (remoteCandidates.length > 0) {
    saveLocalBillingConfig(best);
  } else if ((best.updatedAtMs || 0) > (localCached?.updatedAtMs || 0)) {
    saveLocalBillingConfig(best);
  }
  return best;
}

export function subscribeBillingPaymentConfig(
  onUpdate: (cfg: BillingPaymentConfig) => void
): () => void {
  let active = true;
  let latestMs = loadLocalBillingConfig()?.updatedAtMs || 0;

  const emitIfFresh = (cfg: BillingPaymentConfig, force = false) => {
    if (!active) return;
    if (force || (cfg.updatedAtMs || 0) >= latestMs || cfg.kpayQrImage || cfg.waveQrImage) {
      latestMs = Math.max(latestMs, cfg.updatedAtMs || 0);
      saveLocalBillingConfig(cfg);
      onUpdate(cfg);
    }
  };

  void fetchBillingPaymentConfig().then((cfg) => {
    if (active) {
      latestMs = Math.max(latestMs, cfg.updatedAtMs || 0);
      onUpdate(cfg);
    }
  });

  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<BillingPaymentConfig>;
    if (custom.detail) {
      emitIfFresh(sanitizeConfigObject(custom.detail), true);
    }
  };

  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key === LOCAL_BILLING_CONFIG_KEY && e.newValue) {
      try {
        emitIfFresh(sanitizeConfigObject(JSON.parse(e.newValue) as Partial<BillingPaymentConfig>), true);
      } catch {
        // Ignore malformed cache
      }
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(BILLING_CONFIG_EVENT, handleLocalEvent);
    window.addEventListener('storage', handleStorageEvent);
  }

  let unsubFirestore: (() => void) | null = null;
  try {
    unsubFirestore = onSnapshot(
      doc(db, 'billingConfig', 'public'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        emitIfFresh(
          sanitizeConfigObject({
            kpayAccountName: String(d.kpayAccountName || ''),
            kpayNumber: String(d.kpayNumber || ''),
            kpayQrImage: String(d.kpayQrImage || ''),
            waveAccountName: String(d.waveAccountName || ''),
            waveNumber: String(d.waveNumber || ''),
            waveQrImage: String(d.waveQrImage || ''),
            viberPhone: String(d.viberPhone || ''),
            updatedAtMs: timestampToMs(d.updatedAt),
          }),
          !snap.metadata.fromCache
        );
      },
      () => {
        // Non-fatal listener fallback (e.g. offline or blocked network)
      }
    );
  } catch {
    // Ignore Firestore snapshot error
  }

  const sb = getClientSupabase();
  let sbChannel: ReturnType<NonNullable<typeof sb>['channel']> | null = null;
  if (sb) {
    try {
      sbChannel = sb
        .channel(`billing-config-sync-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pos_billing_config', filter: 'id=eq.public' },
          (payload) => {
            const d = (payload.new || {}) as Record<string, unknown>;
            if (!d || Object.keys(d).length === 0) return;
            emitIfFresh(
              sanitizeConfigObject({
                kpayAccountName: String(d.kpay_account_name || ''),
                kpayNumber: String(d.kpay_number || ''),
                kpayQrImage: String(d.kpay_qr_image || ''),
                waveAccountName: String(d.wave_account_name || ''),
                waveNumber: String(d.wave_number || ''),
                waveQrImage: String(d.wave_qr_image || ''),
                viberPhone: String(d.viber_phone || ''),
                updatedAtMs: d.updated_at ? Date.parse(String(d.updated_at)) || Date.now() : Date.now(),
              }),
              true
            );
          }
        )
        .subscribe();
    } catch {
      // Ignore realtime channel failure
    }
  }

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener(BILLING_CONFIG_EVENT, handleLocalEvent);
      window.removeEventListener('storage', handleStorageEvent);
    }
    if (unsubFirestore) unsubFirestore();
    if (sb && sbChannel) {
      void sb.removeChannel(sbChannel);
    }
  };
}

export async function saveBillingPaymentConfig(
  cfg: BillingPaymentConfig,
  adminUid: string,
  provider: 'firebase' | 'supabase'
): Promise<{ ok: boolean; error?: string; warning?: string }> {
  const nowMs = Date.now();
  const payload = sanitizeConfigObject({ ...cfg, updatedAtMs: nowMs });
  broadcastBillingConfigUpdate(payload);

  let firestoreSaved = false;
  let firestoreError = '';

  if (auth.currentUser && auth.currentUser.emailVerified) {
    try {
      await setDoc(doc(db, 'billingConfig', 'public'), {
        kpayAccountName: payload.kpayAccountName,
        kpayNumber: payload.kpayNumber,
        kpayQrImage: payload.kpayQrImage,
        waveAccountName: payload.waveAccountName,
        waveNumber: payload.waveNumber,
        waveQrImage: payload.waveQrImage,
        viberPhone: payload.viberPhone,
        updatedBy: auth.currentUser.uid,
        updatedAt: serverTimestamp(),
      });
      firestoreSaved = true;
    } catch (err) {
      firestoreError = err instanceof Error ? err.message : 'Firestore save failed';
      if (!isFirestoreOfflineError(err)) {
        try {
          handleFirestoreError(err, OperationType.WRITE, 'billingConfig/public');
        } catch {
          // Recorded in console via handleFirestoreError; continue trying Supabase/API
        }
      }
    }
  }

  let supabaseSaved = false;
  let supabaseError = '';
  let supabaseUsedShopFallback = false;

  const sb = getClientSupabase();
  if (sb) {
    try {
      const { data: sess } = await sb.auth.getSession();
      if (sess?.session?.access_token) {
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
            supabaseUsedShopFallback = true;
          } else {
            supabaseError = fallbackErr.message || cfgErr.message;
          }
        }
      }
    } catch (err) {
      supabaseError = err instanceof Error ? err.message : 'Supabase save failed';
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

  if (firestoreSaved || supabaseSaved || serverSaved) {
    const warning =
      provider === 'supabase' && supabaseUsedShopFallback && !firestoreSaved
        ? 'pos_billing_config table not found in Supabase — please run the latest supabase_schema.sql so all devices can read QR updates.'
        : undefined;
    return { ok: true, warning };
  }

  return {
    ok: false,
    error: firestoreError || supabaseError || serverError || 'Failed to save QR payment settings.',
  };
}

const BILLING_ORDER_EVENT = 'linpos:billing-order-submitted';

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
  let serverPersisted = false;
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
        persisted?: boolean;
        dbError?: string;
        error?: string;
      };
      if (serverResp.ok && serverJson.ok && serverJson.order) {
        createdOrder = serverJson.order;
        if (serverJson.persisted !== false) {
          serverPersisted = true;
        } else if (serverJson.dbError) {
          serverErr = serverJson.dbError;
        }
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
  let sbErr = '';
  if (sb) {
    try {
      const { error } = await sb.from('pos_billing_orders').insert({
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
      } else {
        sbErr = error.message || '';
      }
    } catch (err) {
      sbErr = err instanceof Error ? err.message : 'Supabase insert failed';
    }
  }

  let fbInserted = false;
  let fbErr = '';
  if (auth.currentUser && auth.currentUser.emailVerified) {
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
      fbErr = err instanceof Error ? err.message : 'Firestore write failed';
      if (!isFirestoreOfflineError(err)) {
        try {
          handleFirestoreError(err, OperationType.CREATE, `billingOrders/${orderId}`);
        } catch {
          // Logged via handleFirestoreError; check cloud persistence flags below
        }
      }
    }
  }

  if (!serverPersisted && !sbInserted && !fbInserted) {
    return { ok: false, error: sbErr || fbErr || serverErr || 'Failed to submit payment order.' };
  }

  const finalOrder = createdOrder || fallbackOrder;
  saveLocalOrderId(orderId);
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent<BillingOrderRecord>(BILLING_ORDER_EVENT, { detail: finalOrder }));
    } catch {
      // Ignore event error
    }
  }
  return { ok: true, order: finalOrder };
}

export async function fetchMyBillingOrders(uid?: string, _provider?: 'firebase' | 'supabase'): Promise<BillingOrderRecord[]> {
  const merged = new Map<string, BillingOrderRecord>();
  const localIds = loadLocalOrderIds();

  await Promise.all([
    (async () => {
      if (localIds.length === 0) return;
      try {
        const resp = await fetch(
          `/api/billing/orders?ids=${encodeURIComponent(localIds.join(','))}&_t=${Date.now()}`,
          { cache: 'no-store' }
        );
        if (resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
          const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
          if (data.ok && Array.isArray(data.orders)) {
            data.orders.forEach((o) => merged.set(o.id, o));
          }
        }
      } catch {
        // Ignore network error
      }
    })(),

    (async () => {
      if (!uid) return;
      const sb = getClientSupabase();
      if (!sb) return;
      try {
        const { data: sess } = await sb.auth.getSession();
        if (!sess?.session?.access_token) return;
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
    })(),

    (async () => {
      if (!auth.currentUser) return;
      try {
        const q = query(
          collection(db, 'billingOrders'),
          where('ownerId', '==', auth.currentUser.uid),
          limit(25)
        );
        const snap = await getDocs(q);
        snap.docs.forEach((d) => {
          merged.set(d.id, mapDocToOrder(d.id, d.data()));
        });
      } catch {
        // Ignore cross-provider miss
      }
    })(),
  ]);

  return Array.from(merged.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

export async function fetchAdminBillingOrders(_provider?: 'firebase' | 'supabase'): Promise<BillingOrderRecord[]> {
  const merged = new Map<string, BillingOrderRecord>();

  await Promise.all([
    (async () => {
      try {
        const { headers } = await getAdminAuthHeaders();
        const resp = await fetch(`/api/billing/orders?_t=${Date.now()}`, {
          headers,
          cache: 'no-store',
        });
        if (resp.ok && (resp.headers.get('content-type') || '').includes('application/json')) {
          const data = (await resp.json()) as { ok?: boolean; orders?: BillingOrderRecord[] };
          if (data.ok && Array.isArray(data.orders)) {
            data.orders.forEach((o) => merged.set(o.id, o));
          }
        }
      } catch {
        // Ignore API failure
      }
    })(),

    (async () => {
      const sb = getClientSupabase();
      if (!sb) return;
      try {
        const { data: sess } = await sb.auth.getSession();
        if (!sess?.session?.access_token) return;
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
    })(),

    (async () => {
      if (!auth.currentUser || !auth.currentUser.emailVerified) return;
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
        if (!isFirestoreOfflineError(err)) {
          try {
            handleFirestoreError(err, OperationType.LIST, 'billingOrders');
          } catch {
            // Recorded in console
          }
        }
      }
    })(),
  ]);

  return Array.from(merged.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
}

export function subscribeAdminBillingOrders(
  onUpdate: (orders: BillingOrderRecord[]) => void,
  provider?: 'firebase' | 'supabase'
): () => void {
  let active = true;
  const orderMap = new Map<string, BillingOrderRecord>();

  const emitSorted = () => {
    if (!active) return;
    onUpdate(
      Array.from(orderMap.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
    );
  };

  const refreshFromCloud = () => {
    void fetchAdminBillingOrders(provider).then((list) => {
      if (!active) return;
      list.forEach((o) => orderMap.set(o.id, o));
      emitSorted();
    });
  };

  refreshFromCloud();

  let unsubFirestore: (() => void) | null = null;
  if (auth.currentUser && auth.currentUser.emailVerified) {
    try {
      const q = query(
        collection(db, 'billingOrders'),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
      unsubFirestore = onSnapshot(
        q,
        (snap) => {
          snap.docs.forEach((d) => {
            orderMap.set(d.id, mapDocToOrder(d.id, d.data()));
          });
          emitSorted();
        },
        () => {
          // Non-fatal listener error
        }
      );
    } catch {
      // Ignore snapshot error
    }
  }

  const sb = getClientSupabase();
  let sbChannel: ReturnType<NonNullable<typeof sb>['channel']> | null = null;
  if (sb) {
    try {
      sbChannel = sb
        .channel(`admin-billing-orders-${Math.random().toString(36).slice(2, 8)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pos_billing_orders' },
          (payload) => {
            const row = (payload.new || {}) as Record<string, unknown>;
            if (row && Object.keys(row).length > 0) {
              const mapped = mapSupabaseOrderRow(row);
              if (mapped.id) {
                orderMap.set(mapped.id, mapped);
                emitSorted();
                return;
              }
            }
            refreshFromCloud();
          }
        )
        .subscribe();
    } catch {
      // Ignore realtime channel error
    }
  }

  const onLocalOrder = (e: Event) => {
    const custom = e as CustomEvent<BillingOrderRecord>;
    if (custom.detail?.id) {
      orderMap.set(custom.detail.id, custom.detail);
      emitSorted();
    }
  };

  const onOrderUpdated = (e: Event) => {
    const custom = e as CustomEvent<{
      id: string;
      status: 'approved' | 'rejected';
      issuedPassCode?: string;
      adminNote?: string;
    }>;
    const detail = custom.detail;
    if (detail?.id) {
      const existing = orderMap.get(detail.id);
      if (existing) {
        orderMap.set(detail.id, {
          ...existing,
          status: detail.status,
          issuedPassCode: detail.issuedPassCode ?? existing.issuedPassCode,
          adminNote: detail.adminNote ?? existing.adminNote,
          updatedAtMs: Date.now(),
        });
        emitSorted();
      } else {
        refreshFromCloud();
      }
    }
  };

  const onWindowFocus = () => {
    refreshFromCloud();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(BILLING_ORDER_EVENT, onLocalOrder);
    window.addEventListener('linpos:billing-order-updated', onOrderUpdated);
    window.addEventListener('focus', onWindowFocus);
  }

  return () => {
    active = false;
    if (unsubFirestore) unsubFirestore();
    if (sb && sbChannel) {
      void sb.removeChannel(sbChannel);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener(BILLING_ORDER_EVENT, onLocalOrder);
      window.removeEventListener('linpos:billing-order-updated', onOrderUpdated);
      window.removeEventListener('focus', onWindowFocus);
    }
  };
}

export async function updateBillingOrderStatus(options: {
  order: BillingOrderRecord;
  status: 'approved' | 'rejected';
  issuedPassCode?: string;
  adminNote?: string;
  provider?: 'firebase' | 'supabase';
}): Promise<{ ok: boolean; error?: string }> {
  const { order, status, issuedPassCode = '', adminNote = '' } = options;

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

  const sb = getClientSupabase();
  if (sb) {
    try {
      const { data: sess } = await sb.auth.getSession();
      if (sess?.session?.access_token) {
        await sb
          .from('pos_billing_orders')
          .update({
            status,
            issued_pass_code: issuedPassCode.trim().toUpperCase().slice(0, 40),
            admin_note: adminNote.trim().slice(0, 240),
            updated_at: new Date().toISOString(),
          })
          .eq('id', order.id);
      }
    } catch {
      // Ignore
    }
  }

  if (auth.currentUser && auth.currentUser.emailVerified) {
    try {
      const ref = doc(db, 'billingOrders', order.id);
      let snapExists = false;
      try {
        const cachedSnap = await getDocFromCache(ref);
        snapExists = cachedSnap.exists();
      } catch {
        if (typeof navigator === 'undefined' || navigator.onLine) {
          const snap = await getDoc(ref);
          snapExists = snap.exists();
        }
      }
      if (snapExists) {
        await updateDoc(ref, {
          status,
          issuedPassCode: issuedPassCode.trim().toUpperCase().slice(0, 40),
          adminNote: adminNote.trim().slice(0, 240),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      if (!isFirestoreOfflineError(err)) {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `billingOrders/${order.id}`);
        } catch {
          // Logged
        }
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('linpos:billing-order-updated', {
        detail: { id: order.id, status, issuedPassCode, adminNote },
      })
    );
  }

  return { ok: true };
}
