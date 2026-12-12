import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import {
  ADMIN_ALL_PERMISSIONS,
  RESTRICTED_FALLBACK_PERMISSIONS,
  clampNumber,
  clampString,
  createBranchShopId,
  getShopOwnerUid,
  isBranchShopId,
  isOwnedShopId,
  sanitizeDate,
  sanitizeId,
  sanitizeOptionalDate,
  type AccessGateStatus,
  type AccessPass,
  type AuthUser,
  type Debt,
  type Delivery,
  type DeliveryStatus,
  type Expense,
  type FontScaleLevel,
  type Language,
  type OperatorRole,
  type PaymentMethod,
  type PosBackupPayload,
  type Product,
  type Purchase,
  type PurchaseItem,
  type Sale,
  type SaleItem,
  type ShopBranch,
  type ShopSettings,
  type ShopStaffMember,
  type StaffPermissions,
  type StockLog,
  type UserLicense,
} from '../types/pos';
import { createSeedDataset } from '../data/seedData';
import {
  buildTelegramReceiptMessage,
  generateDocId,
  generateVoucherNo,
  getTodayISO,
} from '../lib/format';
import {
  getOrCreateDeviceId,
  getRemainingDays,
  hashPin,
  isPrimaryAdminEmail,
  normalizePassCode,
  resolveSubscriptionExpiryMs,
  timestampToMs,
  verifyPinHash,
} from '../lib/accessControl';
import { sanitizeProductImageUrl } from '../lib/imageUtils';
import type { ParsedSheetProductInput } from '../lib/googleWorkspace';
import {
  checkClientSupabaseHealth,
  configureRuntimeSupabaseAnonKey,
  deleteSupabaseBranch,
  deleteSupabaseDebt,
  deleteSupabaseDelivery,
  deleteSupabaseExpense,
  deleteSupabaseProduct,
  deleteSupabasePurchase,
  deleteSupabaseSale,
  deleteSupabaseStaff,
  deleteSupabaseStockLog,
  fetchSupabaseStaff,
  fetchSupabaseUserBranches,
  fetchSupabaseUserLicense,
  getClientSupabase,
  isClientSupabaseConfigured,
  mapSupabaseUser,
  normalizeStaffPermissions,
  onSupabaseAuthChange,
  pullPosDataDirectFromSupabase,
  pushPosDataDirectToSupabase,
  redeemSupabaseAccessPass,
  setSupabaseProxyMode,
  signInWithSupabaseEmail,
  signInWithSupabasePassLink,
  signOutSupabase,
  signUpWithSupabaseEmail,
  upsertSupabaseDebt,
  upsertSupabaseDelivery,
  upsertSupabaseExpense,
  upsertSupabaseProduct,
  upsertSupabasePurchase,
  upsertSupabaseSale,
  upsertSupabaseShop,
  upsertSupabaseStaff,
  upsertSupabaseStockLog,
} from '../lib/supabaseSync';

const LOCAL_STORAGE_KEY = 'shwepos_local_state_v1';
const LOCAL_BRANCHES_KEY = 'shwepos_local_branches_v1';

interface IntegrationStatus {
  telegramConfigured: boolean;
  supabaseConfigured: boolean;
  supabaseMode: 'server' | 'client' | 'none';
}

export type CloudHealthStatus = 'checking' | 'syncing' | 'healthy' | 'degraded' | 'error';

export interface CloudHealthInfo {
  status: CloudHealthStatus;
  online: boolean;
  supabaseReachable: boolean | null;
  supabaseError: string | null;
  lastCheckedAt: string | null;
  lastSyncedAt: string | null;
}

interface ToastMessage {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface PosContextValue {
  user: AuthUser | null;
  authReady: boolean;
  supabaseAuthReady: boolean;
  signingIn: boolean;
  authError: string | null;
  isAdmin: boolean;
  accessStatus: AccessGateStatus;
  activeLicense: UserLicense | null;
  activePass: AccessPass | null;
  subscriptionExpiry: number | null;
  isSubscriptionExpired: boolean;
  subscriptionDaysRemaining: number | null;
  refreshSubscriptionStatus: () => Promise<boolean>;
  activeShopId: string;
  branches: ShopBranch[];
  selectBranch: (shopId: string) => void;
  createBranch: (input: {
    shopName: string;
    shopSubtitle?: string;
    phone?: string;
    address?: string;
    defaultMarginPercent?: number;
    copyProducts?: boolean;
  }) => Promise<string | null>;
  updateBranchInfo: (
    shopId: string,
    updates: {
      shopName: string;
      shopSubtitle?: string;
      phone?: string;
      address?: string;
      defaultMarginPercent?: number;
    }
  ) => Promise<boolean>;
  deleteBranch: (shopId: string) => Promise<boolean>;
  adminTargetShopId: string | null;
  adminTargetShopLabel: string;
  adminSelectShop: (shopId: string | null, label?: string) => void;
  redeemAccessPass: (code: string) => Promise<{ ok: boolean; error?: string }>;
  isCloudMode: boolean;
  loadingData: boolean;
  lang: Language;
  setLang: (lang: Language) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  fontScale: FontScaleLevel;
  setFontScale: (level: FontScaleLevel) => void;
  cycleFontScale: () => void;
  integrations: IntegrationStatus;
  cloudHealth: CloudHealthInfo;
  refreshCloudHealth: (force?: boolean) => Promise<void>;
  toast: ToastMessage | null;
  showToast: (text: string, type?: 'success' | 'error' | 'info') => void;

  // Core POS Data
  shop: ShopSettings;
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  stockLogs: StockLog[];
  debts: Debt[];
  expenses: Expense[];
  deliveries: Delivery[];

  // Staff Roles & Granular Permissions
  staffMembers: ShopStaffMember[];
  activeRole: OperatorRole;
  activeStaff: ShopStaffMember | null;
  effectivePermissions: StaffPermissions;
  hasAdminPin: boolean;
  setAdminPin: (pin: string) => Promise<boolean>;
  switchToStaff: (staffId: string, pin?: string) => Promise<{ ok: boolean; error?: string }>;
  switchToAdmin: (pin?: string, emergencyOverride?: boolean) => Promise<{ ok: boolean; error?: string }>;
  saveStaffMember: (
    input: {
      name: string;
      position: string;
      pin?: string;
      clearPin?: boolean;
      active: boolean;
      permissions: StaffPermissions;
    },
    existingId?: string
  ) => Promise<boolean>;
  deleteStaffMember: (id: string) => Promise<boolean>;
  toggleStaffActive: (id: string) => Promise<boolean>;

  // Auth Actions
  loginWithSupabase: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginWithPassLink: (passCode: string) => Promise<{ ok: boolean; code?: string; error?: string }>;
  registerWithSupabase: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{ ok: boolean; error?: string; needsEmailConfirm?: boolean }>;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  seedCloudWithSampleData: () => Promise<void>;

  // CRUD Operations
  updateShopSettings: (
    updates: Partial<Omit<ShopSettings, 'ownerId' | 'createdAt' | 'updatedAt'>>
  ) => Promise<void>;

  saveProduct: (
    product: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  importProductsBatch: (
    items: ParsedSheetProductInput[]
  ) => Promise<{ added: number; updated: number }>;
  deleteProduct: (id: string) => Promise<void>;

  createSale: (payload: {
    customerName: string;
    customerPhone: string;
    paymentMethod: PaymentMethod;
    items: SaleItem[];
    discount: number;
    paidAmount: number;
    note: string;
    createDelivery?: {
      address: string;
      courierName: string;
      deliveryFee: number;
    };
  }) => Promise<Sale>;
  updateSale: (
    id: string,
    payload: {
      voucherNo: string;
      date: string;
      customerName: string;
      customerPhone: string;
      paymentMethod: PaymentMethod;
      items: SaleItem[];
      discount: number;
      paidAmount: number;
      note: string;
    }
  ) => Promise<void>;
  deleteSale: (id: string) => Promise<void>;

  createPurchase: (payload: {
    supplierName: string;
    date: string;
    items: PurchaseItem[];
    paidAmount: number;
    status: 'paid' | 'credit';
    note: string;
    purchaseMode?: 'retail' | 'wholesale';
  }) => Promise<void>;
  updatePurchase: (
    id: string,
    payload: {
      refNo: string;
      date: string;
      supplierName: string;
      items: PurchaseItem[];
      paidAmount: number;
      status: 'paid' | 'credit';
      note: string;
    }
  ) => Promise<void>;
  deletePurchase: (id: string) => Promise<void>;

  adjustProductStock: (payload: {
    productId: string;
    type: 'in' | 'out' | 'adjust';
    quantity: number;
    reason: string;
  }) => Promise<void>;
  updateStockLog: (
    id: string,
    payload: {
      productName: string;
      type: 'in' | 'out' | 'adjust';
      quantity: number;
      previousStock: number;
      newStock: number;
      reason: string;
      date: string;
    }
  ) => Promise<void>;
  deleteStockLog: (id: string) => Promise<void>;

  createDebt: (
    payload: Omit<Debt, 'id' | 'ownerId' | 'remainingAmount' | 'status' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  updateDebt: (
    id: string,
    payload: {
      type: 'receivable' | 'payable';
      partyName: string;
      phone: string;
      referenceNo: string;
      totalAmount: number;
      paidAmount: number;
      dueDate: string;
      note: string;
    }
  ) => Promise<void>;
  recordDebtPayment: (debtId: string, payAmount: number) => Promise<void>;
  deleteDebt: (id: string) => Promise<void>;

  saveExpense: (
    payload: Omit<Expense, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;

  createDelivery: (
    payload: Omit<Delivery, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  updateDelivery: (
    id: string,
    payload: Omit<Delivery, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  updateDeliveryStatus: (deliveryId: string, status: DeliveryStatus) => Promise<void>;
  deleteDelivery: (id: string) => Promise<void>;

  // Backup, Restore, Telegram, Supabase
  exportBackupJson: () => void;
  restoreBackupJson: (backup: PosBackupPayload) => Promise<boolean>;
  sendTelegramMessage: (
    message: string,
    options?: { botToken?: string; chatId?: string; quiet?: boolean }
  ) => Promise<boolean>;
  pushToSupabase: () => Promise<boolean>;
  pullFromSupabase: () => Promise<boolean>;
}

const PosContext = createContext<PosContextValue | null>(null);

interface StoredTelegramPrefs {
  botToken: string;
  chatId: string;
  enabled?: boolean;
}

function loadShopTelegramPrefs(uid: string): StoredTelegramPrefs | null {
  try {
    const raw = localStorage.getItem(`shwepos_tg_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTelegramPrefs>;
    return {
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken.trim() : '',
      chatId: typeof parsed.chatId === 'string' ? parsed.chatId.trim() : '',
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : undefined,
    };
  } catch {
    return null;
  }
}

function saveShopTelegramPrefs(uid: string, prefs: StoredTelegramPrefs) {
  try {
    localStorage.setItem(
      `shwepos_tg_${uid}`,
      JSON.stringify({
        botToken: prefs.botToken.trim(),
        chatId: prefs.chatId.trim(),
        enabled: Boolean(prefs.enabled),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function loadShopAdminPinHash(uid: string): string {
  try {
    return localStorage.getItem(`shwepos_admin_pin_${uid}`) || '';
  } catch {
    return '';
  }
}

function saveShopAdminPinHash(uid: string, pinHash: string) {
  try {
    if (pinHash) {
      localStorage.setItem(`shwepos_admin_pin_${uid}`, pinHash);
    } else {
      localStorage.removeItem(`shwepos_admin_pin_${uid}`);
    }
  } catch {
    // Ignore storage errors
  }
}

function loadLocalStaffMembers(uid: string): ShopStaffMember[] {
  try {
    const raw = localStorage.getItem(`shwepos_staff_local_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: Record<string, unknown>) => ({
      id: String(item.id || ''),
      ownerId: String(item.ownerId || uid),
      name: String(item.name || ''),
      position: String(item.position || ''),
      pinHash: typeof item.pinHash === 'string' ? item.pinHash : '',
      active: item.active !== false,
      permissions: normalizeStaffPermissions(item.permissions),
    }));
  } catch {
    return [];
  }
}

function saveLocalStaffMembers(uid: string, list: ShopStaffMember[]) {
  try {
    localStorage.setItem(`shwepos_staff_local_${uid}`, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

interface StoredOperatorState {
  role: OperatorRole;
  staffId: string | null;
}

function loadStoredOperator(uid: string): StoredOperatorState {
  try {
    const raw = localStorage.getItem(`shwepos_active_operator_${uid}`);
    if (!raw) return { role: 'admin', staffId: null };
    const parsed = JSON.parse(raw) as Partial<StoredOperatorState>;
    if (parsed.role === 'staff') {
      return {
        role: 'staff',
        staffId: typeof parsed.staffId === 'string' && parsed.staffId ? parsed.staffId : null,
      };
    }
  } catch {
    // Ignore
  }
  return { role: 'admin', staffId: null };
}

function saveStoredOperator(uid: string, state: StoredOperatorState) {
  try {
    localStorage.setItem(`shwepos_active_operator_${uid}`, JSON.stringify(state));
  } catch {
    // Ignore
  }
}

function saveCachedSupabaseLicense(uid: string, license: UserLicense | null, pass: AccessPass | null) {
  try {
    const key = `linpos_cached_license_${uid}`;
    if (!license) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, JSON.stringify({ license, pass, cachedAt: Date.now() }));
  } catch {
    // Ignore storage errors
  }
}

function loadCachedSupabaseLicense(
  uid: string
): { license: UserLicense | null; pass: AccessPass | null } | null {
  try {
    const raw = localStorage.getItem(`linpos_cached_license_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      license?: UserLicense | null;
      pass?: AccessPass | null;
    };
    if (!parsed || !parsed.license) return null;
    return { license: parsed.license, pass: parsed.pass ?? null };
  } catch {
    return null;
  }
}

interface CachedCloudShopDataset {
  shop: ShopSettings;
  products: Product[];
  sales: Sale[];
  purchases: Purchase[];
  stockLogs: StockLog[];
  debts: Debt[];
  expenses: Expense[];
  deliveries: Delivery[];
}

function saveCachedCloudShopData(shopId: string, data: CachedCloudShopDataset) {
  try {
    localStorage.setItem(`linpos_cloud_cache_${shopId}`, JSON.stringify(data));
  } catch {
    // Ignore quota errors
  }
}

function loadCachedCloudShopData(shopId: string): CachedCloudShopDataset | null {
  try {
    const raw = localStorage.getItem(`linpos_cloud_cache_${shopId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCloudShopDataset>;
    if (!parsed || !parsed.shop || !Array.isArray(parsed.products)) return null;
    return {
      shop: parsed.shop,
      products: parsed.products,
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      stockLogs: Array.isArray(parsed.stockLogs) ? parsed.stockLogs : [],
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      deliveries: Array.isArray(parsed.deliveries) ? parsed.deliveries : [],
    };
  } catch {
    return null;
  }
}

function getLocalStorageKeyForShop(shopId: string): string {
  return shopId === 'local_demo' ? LOCAL_STORAGE_KEY : `${LOCAL_STORAGE_KEY}__${shopId}`;
}

function createEmptyLocalDataset(shopId: string, shopName = 'Lin Pos Branch'): ReturnType<typeof createSeedDataset> {
  return {
    shop: {
      ownerId: shopId,
      shopName,
      shopSubtitle: 'POS & Inventory Management',
      phone: '',
      address: '',
      receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
      currency: 'MMK',
      defaultMarginPercent: 25,
      telegramEnabled: false,
      enableExpiryTracking: true,
      expiryAlertDays: 30,
    },
    products: [],
    sales: [],
    purchases: [],
    stockLogs: [],
    debts: [],
    expenses: [],
    deliveries: [],
  };
}

function loadLocalData(shopId = 'local_demo') {
  try {
    const raw = localStorage.getItem(getLocalStorageKeyForShop(shopId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.shop && Array.isArray(parsed.products)) {
        return parsed as ReturnType<typeof createSeedDataset>;
      }
    }
  } catch {
    // Fallback
  }
  return shopId === 'local_demo' ? createSeedDataset('local_demo') : createEmptyLocalDataset(shopId);
}

function loadLocalBranches(): ShopBranch[] {
  const mainData = loadLocalData('local_demo');
  const mainBranch: ShopBranch = {
    shopId: 'local_demo',
    ownerId: 'local_demo',
    shopName: mainData.shop.shopName || 'Shwe Yaung Retail',
    shopSubtitle: mainData.shop.shopSubtitle || '',
    phone: mainData.shop.phone || '',
    address: mainData.shop.address || '',
    defaultMarginPercent: Number(mainData.shop.defaultMarginPercent ?? 25),
    isMain: true,
  };
  try {
    const raw = localStorage.getItem(LOCAL_BRANCHES_KEY);
    if (!raw) return [mainBranch];
    const parsed = JSON.parse(raw) as ShopBranch[];
    if (!Array.isArray(parsed)) return [mainBranch];
    const extras = parsed.filter((b) => b && isBranchShopId(b.shopId) && b.ownerId === 'local_demo');
    return [mainBranch, ...extras.map((b) => ({ ...b, isMain: false }))];
  } catch {
    return [mainBranch];
  }
}

function saveLocalBranches(list: ShopBranch[]) {
  try {
    localStorage.setItem(LOCAL_BRANCHES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function readStoredActiveBranch(ownerUid: string): string {
  try {
    const raw = localStorage.getItem(`shwepos_active_branch_${ownerUid}`);
    if (raw && isOwnedShopId(raw, ownerUid)) return raw;
  } catch {
    // Ignore storage errors
  }
  return ownerUid;
}

function sortBranchesList(list: ShopBranch[]): ShopBranch[] {
  return [...list].sort((a, b) => {
    if (a.isMain !== b.isMain) return a.isMain ? -1 : 1;
    return a.shopName.localeCompare(b.shopName);
  });
}

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [supabaseUser, setSupabaseUser] = useState<AuthUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<AuthUser | null>(null);
  const [supabaseAuthLoaded, setSupabaseAuthLoaded] = useState(false);
  const [firebaseAuthLoaded, setFirebaseAuthLoaded] = useState(false);
  const user: AuthUser | null = supabaseUser ?? firebaseUser;
  const authReady = supabaseAuthLoaded && firebaseAuthLoaded;
  const [supabaseAuthReady, setSupabaseAuthReady] = useState<boolean>(() =>
    isClientSupabaseConfigured()
  );
  const [loadingData, setLoadingData] = useState(false);
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('shwepos_lang');
    return saved === 'en' ? 'en' : 'my';
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('shwepos_theme') === 'dark';
  });
  const [fontScale, setFontScaleState] = useState<FontScaleLevel>(() => {
    const saved = localStorage.getItem('shwepos_font_scale');
    const level: FontScaleLevel =
      saved === 'large' || saved === 'xlarge' ? saved : 'normal';
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.fontScale = level;
    }
    return level;
  });
  const [integrations, setIntegrations] = useState<IntegrationStatus>(() => {
    const clientSupa = isClientSupabaseConfigured();
    return {
      telegramConfigured: false,
      supabaseConfigured: clientSupa,
      supabaseMode: clientSupa ? 'client' : 'none',
    };
  });
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [healthChecking, setHealthChecking] = useState<boolean>(true);
  const [syncingSupabase, setSyncingSupabase] = useState<boolean>(false);
  const [supabaseReachable, setSupabaseReachable] = useState<boolean | null>(null);
  const [supabaseError, setSupabaseError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const initialBranchId = useMemo(() => readStoredActiveBranch('local_demo'), []);
  const initialLocal = useMemo(() => loadLocalData(initialBranchId), [initialBranchId]);
  const [shop, setShop] = useState<ShopSettings>(initialLocal.shop);
  const [products, setProducts] = useState<Product[]>(initialLocal.products);
  const [sales, setSales] = useState<Sale[]>(initialLocal.sales);
  const [purchases, setPurchases] = useState<Purchase[]>(initialLocal.purchases);
  const [stockLogs, setStockLogs] = useState<StockLog[]>(initialLocal.stockLogs);
  const [debts, setDebts] = useState<Debt[]>(initialLocal.debts);
  const [expenses, setExpenses] = useState<Expense[]>(initialLocal.expenses);
  const [deliveries, setDeliveries] = useState<Delivery[]>(initialLocal.deliveries);
  const [staffMembers, setStaffMembers] = useState<ShopStaffMember[]>(() =>
    loadLocalStaffMembers(initialBranchId)
  );
  const [operatorState, setOperatorState] = useState<StoredOperatorState>(() =>
    loadStoredOperator(initialBranchId)
  );
  const [branches, setBranches] = useState<ShopBranch[]>(() => loadLocalBranches());
  const [selectedBranchId, setSelectedBranchId] = useState<string>(initialBranchId);

  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const signingInRef = useRef(false);
  const shopDocReadyRef = useRef<string | null>(null);
  const autoClaimAttemptedRef = useRef<string | null>(null);
  const [isSecondaryAdmin, setIsSecondaryAdmin] = useState(false);
  const [licenseReady, setLicenseReady] = useState(false);
  const [activeLicense, setActiveLicense] = useState<UserLicense | null>(null);
  const [activePass, setActivePass] = useState<AccessPass | null>(null);
  const [clockTick, setClockTick] = useState<number>(() => Date.now());
  const [adminTargetShopId, setAdminTargetShopId] = useState<string | null>(null);
  const [adminTargetShopLabel, setAdminTargetShopLabel] = useState<string>('');
  const deviceId = useMemo(() => getOrCreateDeviceId(), []);

  const baseOwnerUid = user?.uid || 'local_demo';
  const isAdmin = Boolean(user && (isPrimaryAdminEmail(user.email) || isSecondaryAdmin));
  const resolvedUserBranchId =
    selectedBranchId && isOwnedShopId(selectedBranchId, baseOwnerUid)
      ? selectedBranchId
      : baseOwnerUid;
  const activeShopId =
    isAdmin && adminTargetShopId ? adminTargetShopId : resolvedUserBranchId;
  const isCloudMode = Boolean(authReady && user);

  useEffect(() => {
    setOperatorState(loadStoredOperator(activeShopId));
  }, [activeShopId]);

  const activeRole: OperatorRole = operatorState.role === 'staff' ? 'staff' : 'admin';

  const activeStaff: ShopStaffMember | null = useMemo(() => {
    if (activeRole !== 'staff' || !operatorState.staffId) return null;
    const found = staffMembers.find((s) => s.id === operatorState.staffId);
    return found && found.active ? found : null;
  }, [activeRole, operatorState.staffId, staffMembers]);

  const effectivePermissions: StaffPermissions = useMemo(() => {
    if (activeRole === 'admin') return ADMIN_ALL_PERMISSIONS;
    if (activeStaff) return activeStaff.permissions;
    return RESTRICTED_FALLBACK_PERMISSIONS;
  }, [activeRole, activeStaff]);

  const effectiveAdminPinHash = useMemo(() => {
    return (shop.adminPinHash || '').trim() || loadShopAdminPinHash(activeShopId);
  }, [shop.adminPinHash, activeShopId]);

  const hasAdminPin = Boolean(effectiveAdminPinHash);

  const adminSelectShop = useCallback(
    (shopId: string | null, label = '') => {
      if (!isAdmin) return;
      shopDocReadyRef.current = null;
      setAdminTargetShopId(shopId);
      setAdminTargetShopLabel(label);
    },
    [isAdmin]
  );

  const selectBranch = useCallback(
    (shopId: string) => {
      if (!isOwnedShopId(shopId, baseOwnerUid)) return;
      if (activeRole === 'staff' && !effectivePermissions.switchBranches) {
        return;
      }
      shopDocReadyRef.current = null;
      try {
        localStorage.setItem(`shwepos_active_branch_${baseOwnerUid}`, shopId);
      } catch {
        // Ignore storage errors
      }
      setAdminTargetShopId(null);
      setAdminTargetShopLabel('');
      setSelectedBranchId(shopId);
      if (!user) {
        const local = loadLocalData(shopId);
        setShop(local.shop);
        setProducts(local.products);
        setSales(local.sales);
        setPurchases(local.purchases);
        setStockLogs(local.stockLogs);
        setDebts(local.debts);
        setExpenses(local.expenses);
        setDeliveries(local.deliveries);
        setStaffMembers(loadLocalStaffMembers(shopId));
      }
    },
    [baseOwnerUid, user, activeRole, effectivePermissions.switchBranches]
  );

  // Periodic 30-second clock tick + tab focus check so expired subscriptions lock immediately
  useEffect(() => {
    const syncClock = () => setClockTick(Date.now());
    const id = window.setInterval(syncClock, 30000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const showToast = useCallback(
    (text: string, type: 'success' | 'error' | 'info' = 'success') => {
      const id = Date.now();
      setToast({ id, type, text });
      window.setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev));
      }, 3600);
    },
    []
  );

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    localStorage.setItem('shwepos_lang', next);
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      localStorage.setItem('shwepos_theme', next ? 'dark' : 'light');
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const setFontScale = useCallback((next: FontScaleLevel) => {
    setFontScaleState(next);
    try {
      localStorage.setItem('shwepos_font_scale', next);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const cycleFontScale = useCallback(() => {
    setFontScaleState((prev) => {
      const next: FontScaleLevel =
        prev === 'normal' ? 'large' : prev === 'large' ? 'xlarge' : 'normal';
      try {
        localStorage.setItem('shwepos_font_scale', next);
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.fontScale = fontScale;
  }, [fontScale]);

  // Live backend & Supabase health probe (Same-Origin Proxy + Static Web Client Direct fallback)
  const refreshCloudHealth = useCallback(async (force = false) => {
    const clientSupa = isClientSupabaseConfigured();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setOnline(false);
      setHealthChecking(false);
      setLastCheckedAt(new Date().toISOString());
      return;
    }

    setHealthChecking(true);
    try {
      const url = force ? '/api/integrations/status?force=1' : '/api/integrations/status';
      const r = await fetch(url);
      const contentType = r.headers.get('content-type') || '';
      if (r.ok && contentType.includes('application/json')) {
        const data = (await r.json()) as {
          telegramConfigured?: boolean;
          supabaseConfigured?: boolean;
          supabaseProxyReady?: boolean;
          supabasePublicAnonKey?: string;
          supabaseReachable?: boolean | null;
          supabaseError?: string | null;
          checkedAt?: string;
        };

        if (data.supabaseProxyReady) {
          setSupabaseProxyMode(true);
        }
        if (data.supabasePublicAnonKey && !isClientSupabaseConfigured()) {
          if (configureRuntimeSupabaseAnonKey(data.supabasePublicAnonKey)) {
            setSupabaseAuthReady(true);
            const supa = getClientSupabase();
            if (supa) {
              supa.auth
                .getSession()
                .then(({ data: sessData }) => {
                  setSupabaseUser(mapSupabaseUser(sessData.session?.user ?? null));
                  setSupabaseAuthLoaded(true);
                })
                .catch(() => {
                  setSupabaseAuthLoaded(true);
                });
            }
          }
        }

        const serverSupa = Boolean(data.supabaseConfigured);
        if (serverSupa) {
          setIntegrations({
            telegramConfigured: Boolean(data.telegramConfigured),
            supabaseConfigured: true,
            supabaseMode: 'server',
          });
          setSupabaseReachable(
            typeof data.supabaseReachable === 'boolean' ? data.supabaseReachable : true
          );
          setSupabaseError(data.supabaseError || null);
          setLastCheckedAt(data.checkedAt || new Date().toISOString());
          return;
        }
        // Server responded, but Supabase env is not set on server -> check static Web client keys
        if (clientSupa || isClientSupabaseConfigured()) {
          const probe = await checkClientSupabaseHealth();
          setIntegrations({
            telegramConfigured: Boolean(data.telegramConfigured),
            supabaseConfigured: true,
            supabaseMode: 'client',
          });
          setSupabaseReachable(probe.reachable);
          setSupabaseError(probe.error);
          setLastCheckedAt(new Date().toISOString());
          return;
        }
        setIntegrations({
          telegramConfigured: Boolean(data.telegramConfigured),
          supabaseConfigured: false,
          supabaseMode: 'none',
        });
        setSupabaseReachable(null);
        setSupabaseError(null);
        setLastCheckedAt(data.checkedAt || new Date().toISOString());
        return;
      }

      // Static Web host (no Express /api route)
      if (r.status === 404 || !contentType.includes('application/json')) {
        setSupabaseProxyMode(false);
      }
      if (clientSupa) {
        const probe = await checkClientSupabaseHealth();
        setIntegrations((prev) => ({
          ...prev,
          supabaseConfigured: true,
          supabaseMode: 'client',
        }));
        setSupabaseReachable(probe.reachable);
        setSupabaseError(probe.error);
      } else {
        setIntegrations((prev) => ({
          ...prev,
          supabaseConfigured: false,
          supabaseMode: 'none',
        }));
        setSupabaseReachable(null);
        setSupabaseError(null);
      }
      setLastCheckedAt(new Date().toISOString());
    } catch {
      if (clientSupa) {
        const probe = await checkClientSupabaseHealth();
        setIntegrations((prev) => ({
          ...prev,
          supabaseConfigured: true,
          supabaseMode: 'client',
        }));
        setSupabaseReachable(probe.reachable);
        setSupabaseError(probe.error);
      }
      setLastCheckedAt(new Date().toISOString());
    } finally {
      setHealthChecking(false);
    }
  }, []);

  useEffect(() => {
    void refreshCloudHealth(false);
    const handleOnline = () => {
      setOnline(true);
      void refreshCloudHealth(true);
    };
    const handleOffline = () => {
      setOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshCloudHealth]);

  const cloudHealth: CloudHealthInfo = useMemo(() => {
    let status: CloudHealthStatus;
    if (!online) {
      status = 'error';
    } else if (syncingSupabase) {
      status = 'syncing';
    } else if (healthChecking) {
      status = 'checking';
    } else if (integrations.supabaseConfigured && supabaseReachable === false) {
      status = 'error';
    } else if (
      (integrations.supabaseConfigured && supabaseReachable === true) ||
      isCloudMode
    ) {
      status = 'healthy';
    } else {
      status = 'degraded';
    }

    return {
      status,
      online,
      supabaseReachable,
      supabaseError,
      lastCheckedAt,
      lastSyncedAt,
    };
  }, [
    online,
    syncingSupabase,
    healthChecking,
    integrations.supabaseConfigured,
    supabaseReachable,
    supabaseError,
    isCloudMode,
    lastCheckedAt,
    lastSyncedAt,
  ]);

  // Persist local demo state when not signed in
  useEffect(() => {
    if (!authReady || user) return;
    if (!isOwnedShopId(activeShopId, 'local_demo')) return;
    try {
      localStorage.setItem(
        getLocalStorageKeyForShop(activeShopId),
        JSON.stringify({
          shop,
          products,
          sales,
          purchases,
          stockLogs,
          debts,
          expenses,
          deliveries,
        })
      );
      setBranches((prev) => {
        const idx = prev.findIndex((b) => b.shopId === activeShopId);
        const updatedEntry: ShopBranch = {
          shopId: activeShopId,
          ownerId: 'local_demo',
          shopName: shop.shopName || 'Lin Pos Shop',
          shopSubtitle: shop.shopSubtitle || '',
          phone: shop.phone || '',
          address: shop.address || '',
          defaultMarginPercent: Number(shop.defaultMarginPercent ?? 25),
          isMain: activeShopId === 'local_demo',
        };
        const next =
          idx >= 0
            ? prev.map((b, i) => (i === idx ? updatedEntry : b))
            : sortBranchesList([...prev, updatedEntry]);
        saveLocalBranches(next);
        return next;
      });
    } catch {
      // Ignore quota errors
    }
  }, [authReady, user, activeShopId, shop, products, sales, purchases, stockLogs, debts, expenses, deliveries]);

  // Cache active Supabase shop state locally for offline / unstable network resilience
  useEffect(() => {
    if (!authReady || !user || user.provider !== 'supabase' || loadingData) return;
    if (!activeShopId || shop.ownerId !== activeShopId) return;
    saveCachedCloudShopData(activeShopId, {
      shop,
      products,
      sales,
      purchases,
      stockLogs,
      debts,
      expenses,
      deliveries,
    });
  }, [authReady, user, loadingData, activeShopId, shop, products, sales, purchases, stockLogs, debts, expenses, deliveries]);

  // Ensure root /shops/{uid} document exists before subcollection writes (Master Gate invariant)
  const ensureShopDoc = useCallback(async (uid: string, displayName?: string | null) => {
    if (shopDocReadyRef.current === uid) return;
    const ownerUid = getShopOwnerUid(uid);
    const shopPath = `shops/${uid}`;
    const ref = doc(db, 'shops', uid);
    try {
      try {
        const cachedSnap = await getDocFromCache(ref);
        if (cachedSnap.exists()) {
          shopDocReadyRef.current = uid;
          return;
        }
      } catch {
        // Not yet in local IndexedDB cache; continue to server check if online
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ownerId: ownerUid,
          shopName: clampString(displayName ? `${displayName}'s Shop` : 'Shwe Yaung Retail', 120),
          shopSubtitle: 'POS & Inventory Management',
          phone: '',
          address: '',
          receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
          currency: 'MMK',
          defaultMarginPercent: 25,
          telegramEnabled: false,
          enableExpiryTracking: true,
          expiryAlertDays: 30,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      shopDocReadyRef.current = uid;
    } catch (error) {
      if (isFirestoreOfflineError(error)) {
        // Offline-first POS: allow onSnapshot listeners to attach and sync automatically when online
        return;
      }
      handleFirestoreError(error, OperationType.WRITE, shopPath);
    }
  }, []);

  // Dual Auth listeners (Supabase primary via same-origin proxy + non-blocking Firebase fallback)
  useEffect(() => {
    const unsubSb = onSupabaseAuthChange((sbUser, resolved) => {
      setSupabaseUser(sbUser);
      if (resolved) setSupabaseAuthLoaded(true);
    });
    const unsubFb = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(
        fbUser
          ? {
              uid: fbUser.uid,
              email: fbUser.email,
              displayName: fbUser.displayName,
              provider: 'firebase',
            }
          : null
      );
      setFirebaseAuthLoaded(true);
    });
    // Never stall app boot if Firebase/Google endpoints are blocked without VPN
    const fbTimeoutId = window.setTimeout(() => {
      setFirebaseAuthLoaded(true);
    }, 1500);
    return () => {
      window.clearTimeout(fbTimeoutId);
      unsubSb();
      unsubFb();
    };
  }, []);

  // Reset shop/license state when user logs out or switches account
  useEffect(() => {
    if (!authReady) return;
    const ownerKey = user?.uid || 'local_demo';
    const nextBranch = readStoredActiveBranch(ownerKey);
    setSelectedBranchId(nextBranch);
    if (!user) {
      shopDocReadyRef.current = null;
      autoClaimAttemptedRef.current = null;
      setIsSecondaryAdmin(false);
      setActiveLicense(null);
      setActivePass(null);
      setLicenseReady(true);
      setAdminTargetShopId(null);
      setAdminTargetShopLabel('');
      setBranches(loadLocalBranches());
      const local = loadLocalData(nextBranch);
      setShop(local.shop);
      setProducts(local.products);
      setSales(local.sales);
      setPurchases(local.purchases);
      setStockLogs(local.stockLogs);
      setDebts(local.debts);
      setExpenses(local.expenses);
      setDeliveries(local.deliveries);
      setStaffMembers(loadLocalStaffMembers(nextBranch));
    } else {
      setLicenseReady(false);
    }
  }, [authReady, user?.uid, user?.provider]);

  // Check optional secondary admin record (/admins/{uid}) for non-primary emails
  useEffect(() => {
    if (!authReady || !user) {
      setIsSecondaryAdmin(false);
      return;
    }
    if (isPrimaryAdminEmail(user.email)) {
      setIsSecondaryAdmin(true);
      return;
    }
    if (user.provider === 'supabase') {
      setIsSecondaryAdmin(false);
      return;
    }
    let cancelled = false;
    getDoc(doc(db, 'admins', user.uid))
      .then((snap) => {
        if (!cancelled) setIsSecondaryAdmin(snap.exists());
      })
      .catch(() => {
        if (!cancelled) setIsSecondaryAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Real-time license & pass enforcement for regular users (Supabase + Firebase)
  useEffect(() => {
    if (!authReady || !user) return;
    if (isAdmin) {
      setLicenseReady(true);
      return;
    }

    setLicenseReady(false);

    if (user.provider === 'supabase') {
      let active = true;
      fetchSupabaseUserLicense(user.uid)
        .then(({ license, pass, error }) => {
          if (!active) return;
          if (error) {
            const cached = loadCachedSupabaseLicense(user.uid);
            if (cached) {
              setActiveLicense(cached.license);
              setActivePass(cached.pass);
              setLicenseReady(true);
              return;
            }
          } else {
            saveCachedSupabaseLicense(user.uid, license, pass);
          }
          setActiveLicense(license);
          setActivePass(pass);
          setLicenseReady(true);
        })
        .catch(() => {
          if (!active) return;
          const cached = loadCachedSupabaseLicense(user.uid);
          if (cached) {
            setActiveLicense(cached.license);
            setActivePass(cached.pass);
          } else {
            setActiveLicense(null);
            setActivePass(null);
          }
          setLicenseReady(true);
        });
      return () => {
        active = false;
      };
    }

    let passUnsub: (() => void) | null = null;

    const licenseUnsub = onSnapshot(
      doc(db, 'userLicenses', user.uid),
      (snap) => {
        if (passUnsub) {
          passUnsub();
          passUnsub = null;
        }
        if (!snap.exists()) {
          setActiveLicense(null);
          setActivePass(null);
          setLicenseReady(true);
          return;
        }
        const d = snap.data();
        const licExpiryMs = resolveSubscriptionExpiryMs(d);
        const lic: UserLicense = {
          userId: String(d.userId || user.uid),
          email: String(d.email || user.email || ''),
          displayName: String(d.displayName || ''),
          passCode: String(d.passCode || ''),
          label: String(d.label || ''),
          status: d.status === 'revoked' ? 'revoked' : 'active',
          expiresAtMs: licExpiryMs,
          subscriptionExpiryMs: timestampToMs(d.subscription_expiry) || licExpiryMs,
          maxDevices: Number(d.maxDevices || 1),
          createdAtMs: timestampToMs(d.createdAt),
          updatedAtMs: timestampToMs(d.updatedAt),
        };
        setActiveLicense(lic);

        if (!lic.passCode) {
          setActivePass(null);
          setLicenseReady(true);
          return;
        }

        passUnsub = onSnapshot(
          doc(db, 'accessPasses', lic.passCode),
          (passSnap) => {
            if (!passSnap.exists()) {
              setActivePass(null);
            } else {
              const p = passSnap.data();
              const passExpiryMs = resolveSubscriptionExpiryMs(p);
              setActivePass({
                code: String(p.code || lic.passCode),
                label: String(p.label || lic.label),
                note: String(p.note || ''),
                status: p.status === 'revoked' ? 'revoked' : 'active',
                durationDays: Number(p.durationDays || 30),
                expiresAtMs: passExpiryMs,
                subscriptionExpiryMs: timestampToMs(p.subscription_expiry) || passExpiryMs,
                maxDevices: Number(p.maxDevices || 1),
                boundDevices: Array.isArray(p.boundDevices) ? p.boundDevices.map(String) : [],
                assignedUid: String(p.assignedUid || ''),
                assignedEmail: String(p.assignedEmail || ''),
                createdBy: String(p.createdBy || ''),
                createdAtMs: timestampToMs(p.createdAt),
                updatedAtMs: timestampToMs(p.updatedAt),
              });
            }
            setLicenseReady(true);
          },
          () => {
            setActivePass(null);
            setLicenseReady(true);
          }
        );
      },
      () => {
        setActiveLicense(null);
        setActivePass(null);
        setLicenseReady(true);
      }
    );

    return () => {
      licenseUnsub();
      if (passUnsub) passUnsub();
    };
  }, [authReady, user, isAdmin]);

  // Resolved subscription_expiry date (ms) tracked from Firebase userLicenses & accessPasses
  const subscriptionExpiry: number | null = useMemo(() => {
    if (!user || isAdmin) return null;
    const licMs = activeLicense?.subscriptionExpiryMs || activeLicense?.expiresAtMs || 0;
    const passMs = activePass?.subscriptionExpiryMs || activePass?.expiresAtMs || 0;
    if (licMs > 0 && passMs > 0) return Math.min(licMs, passMs);
    if (licMs > 0) return licMs;
    if (passMs > 0) return passMs;
    return null;
  }, [user, isAdmin, activeLicense, activePass]);

  const isSubscriptionExpired = useMemo(() => {
    if (!user || isAdmin) return false;
    if (subscriptionExpiry === null) return false;
    return subscriptionExpiry <= clockTick;
  }, [user, isAdmin, subscriptionExpiry, clockTick]);

  const subscriptionDaysRemaining = useMemo(() => {
    if (!user || isAdmin || subscriptionExpiry === null) return null;
    return getRemainingDays(subscriptionExpiry, clockTick);
  }, [user, isAdmin, subscriptionExpiry, clockTick]);

  // Force re-fetch subscription_expiry from server (Supabase or Firebase)
  const refreshSubscriptionStatus = useCallback(async (): Promise<boolean> => {
    setClockTick(Date.now());
    if (!user) return false;
    if (isAdmin) return true;
    try {
      if (user.provider === 'supabase') {
        const { license, pass } = await fetchSupabaseUserLicense(user.uid);
        setActiveLicense(license);
        setActivePass(pass);
        setLicenseReady(true);
        if (!license || license.status !== 'active') return false;
        const now = Date.now();
        const licMs = license.subscriptionExpiryMs || license.expiresAtMs || 0;
        const passMs = pass?.subscriptionExpiryMs || pass?.expiresAtMs || 0;
        const effectiveMs = licMs > 0 && passMs > 0 ? Math.min(licMs, passMs) : licMs;
        const passOk = !pass || pass.status === 'active';
        return passOk && effectiveMs > now;
      }

      const licSnap = await getDocFromServer(doc(db, 'userLicenses', user.uid));
      if (!licSnap.exists()) {
        setActiveLicense(null);
        setActivePass(null);
        return false;
      }
      const d = licSnap.data();
      const licExpiryMs = resolveSubscriptionExpiryMs(d);
      const lic: UserLicense = {
        userId: String(d.userId || user.uid),
        email: String(d.email || user.email || ''),
        displayName: String(d.displayName || ''),
        passCode: String(d.passCode || ''),
        label: String(d.label || ''),
        status: d.status === 'revoked' ? 'revoked' : 'active',
        expiresAtMs: licExpiryMs,
        subscriptionExpiryMs: timestampToMs(d.subscription_expiry) || licExpiryMs,
        maxDevices: Number(d.maxDevices || 1),
        createdAtMs: timestampToMs(d.createdAt),
        updatedAtMs: timestampToMs(d.updatedAt),
      };
      setActiveLicense(lic);

      let passExpiryMs = 0;
      let passActive = false;
      if (lic.passCode) {
        const passSnap = await getDocFromServer(doc(db, 'accessPasses', lic.passCode));
        if (passSnap.exists()) {
          const p = passSnap.data();
          passExpiryMs = resolveSubscriptionExpiryMs(p);
          passActive = p.status !== 'revoked';
          setActivePass({
            code: String(p.code || lic.passCode),
            label: String(p.label || lic.label),
            note: String(p.note || ''),
            status: p.status === 'revoked' ? 'revoked' : 'active',
            durationDays: Number(p.durationDays || 30),
            expiresAtMs: passExpiryMs,
            subscriptionExpiryMs: timestampToMs(p.subscription_expiry) || passExpiryMs,
            maxDevices: Number(p.maxDevices || 1),
            boundDevices: Array.isArray(p.boundDevices) ? p.boundDevices.map(String) : [],
            assignedUid: String(p.assignedUid || ''),
            assignedEmail: String(p.assignedEmail || ''),
            createdBy: String(p.createdBy || ''),
            createdAtMs: timestampToMs(p.createdAt),
            updatedAtMs: timestampToMs(p.updatedAt),
          });
        } else {
          setActivePass(null);
        }
      }
      const now = Date.now();
      const effectiveMs = licExpiryMs > 0 && passExpiryMs > 0 ? Math.min(licExpiryMs, passExpiryMs) : licExpiryMs;
      return lic.status === 'active' && passActive && effectiveMs > now;
    } catch {
      return false;
    }
  }, [user, isAdmin]);

  // Compute strict Access Gate status
  const accessStatus: AccessGateStatus = useMemo(() => {
    if (!authReady) return 'loading';
    if (!user) return 'unauthenticated';
    if (isAdmin) return 'granted';
    if (!licenseReady) return 'loading';
    if (!activeLicense) return 'needs_pass';
    if (activeLicense.status === 'revoked' || activePass?.status === 'revoked') return 'revoked';
    if (subscriptionExpiry !== null && subscriptionExpiry <= clockTick) return 'expired';
    if (!activePass) return 'needs_pass';
    if (!subscriptionExpiry) return 'expired';
    if (activePass.assignedUid && activePass.assignedUid !== user.uid) return 'revoked';
    if (
      activePass.boundDevices.length >= activePass.maxDevices &&
      !activePass.boundDevices.includes(deviceId)
    ) {
      return 'device_limit';
    }
    return 'granted';
  }, [authReady, user, isAdmin, licenseReady, activeLicense, activePass, subscriptionExpiry, clockTick, deviceId]);

  // Atomic Pass Redemption (verifies live Firestore server doc, binds Gmail + deviceId)
  const redeemAccessPass = useCallback(
    async (rawCode: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user) {
        return {
          ok: false,
          error: lang === 'my' ? 'Google Account ဖြင့် အရင်ဝင်ပေးပါ။' : 'Please sign in with Google first.',
        };
      }
      const code = normalizePassCode(rawCode);
      if (code.length < 6) {
        return {
          ok: false,
          error: lang === 'my' ? 'Access Pass ပုံစံ မမှန်ကန်ပါ။' : 'Invalid Access Pass format.',
        };
      }

      if (user.provider === 'supabase') {
        const res = await redeemSupabaseAccessPass(code, deviceId);
        if (!res.ok) {
          if (res.code === 'not_found') {
            return {
              ok: false,
              error:
                lang === 'my'
                  ? 'ဤ Access Pass မရှိပါ။ Admin ထံမှ မှန်ကန်သော Pass ကို စစ်ဆေးပါ။'
                  : 'Access Pass not found. Please check your code with Admin.',
            };
          }
          if (res.code === 'revoked') {
            return {
              ok: false,
              error:
                lang === 'my'
                  ? 'ဤ Pass ကို Admin မှ ပိတ်ထားပြီးဖြစ်ပါသည်။'
                  : 'This Access Pass has been revoked by Admin.',
            };
          }
          if (res.code === 'expired') {
            return {
              ok: false,
              error:
                lang === 'my'
                  ? 'ဤ Pass သည် သက်တမ်းကုန်ဆုံးသွားပြီးဖြစ်ပါသည်။'
                  : 'This Access Pass has already expired.',
            };
          }
          if (res.code === 'assigned_other') {
            return {
              ok: false,
              error:
                lang === 'my'
                  ? 'ဤ Pass ကို အခြားအကောင့်တစ်ခုတွင် အသုံးပြုပြီးဖြစ်ပါသည်။'
                  : 'This Access Pass is already bound to another account.',
            };
          }
          if (res.code === 'device_limit') {
            return {
              ok: false,
              error:
                lang === 'my'
                  ? `စက်အရေအတွက် (${res.maxDevices || 1} လုံး) ပြည့်နေပါပြီ။ Admin ထံတွင် Device Reset တောင်းပါ။`
                  : `Device limit (${res.maxDevices || 1}) reached. Ask Admin to reset devices.`,
            };
          }
          return {
            ok: false,
            error:
              res.error ||
              (lang === 'my'
                ? 'Supabase SQL Schema (redeem_shwepos_pass) ကို Supabase SQL Editor တွင် Run ထားခြင်း ရှိ/မရှိ စစ်ဆေးပါ။'
                : 'Failed to redeem pass. Ensure supabase_schema.sql has been run in Supabase SQL Editor.'),
          };
        }
        await refreshSubscriptionStatus();
        showToast(
          lang === 'my'
            ? 'Access Pass အတည်ပြုပြီးပါပြီ။ ကြိုဆိုပါသည်!'
            : 'Access Pass activated! Welcome to Lin Pos System.'
        );
        return { ok: true };
      }

      try {
        const passRef = doc(db, 'accessPasses', code);
        const snap = await getDocFromServer(passRef);
        if (!snap.exists()) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Access Pass မရှိပါ။ Admin ထံမှ မှန်ကန်သော Pass ကို စစ်ဆေးပါ။'
                : 'Access Pass not found. Please check your code with Admin.',
          };
        }

        const p = snap.data();
        if (p.status !== 'active') {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Pass ကို Admin မှ ပိတ်ထားပြီးဖြစ်ပါသည်။'
                : 'This Access Pass has been revoked by Admin.',
          };
        }

        const expiresAtMs = resolveSubscriptionExpiryMs(p);
        if (!expiresAtMs || expiresAtMs <= Date.now()) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Pass သည် သက်တမ်းကုန်ဆုံးသွားပြီးဖြစ်ပါသည်။'
                : 'This Access Pass has already expired.',
          };
        }

        const existingAssignedUid = typeof p.assignedUid === 'string' ? p.assignedUid : '';
        if (existingAssignedUid && existingAssignedUid !== user.uid) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Pass ကို အခြား Gmail အကောင့်တစ်ခုတွင် အသုံးပြုပြီးဖြစ်ပါသည်။'
                : 'This Access Pass is already bound to another Gmail account.',
          };
        }

        const existingAssignedEmail =
          typeof p.assignedEmail === 'string' ? p.assignedEmail.trim().toLowerCase() : '';
        const currentEmailLower = (user.email || '').trim().toLowerCase();
        if (existingAssignedEmail && currentEmailLower && existingAssignedEmail !== currentEmailLower) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Pass ကို အခြား Gmail အကောင့်တစ်ခုအတွက် သီးသန့်ချိတ်ဆက်ထားပါသည်။'
                : 'This Access Pass is reserved for a different Gmail account.',
          };
        }

        const maxDevices = Number(p.maxDevices || 1);
        const existingDevices: string[] = Array.isArray(p.boundDevices)
          ? p.boundDevices.map(String)
          : [];
        const nextDevices = existingDevices.includes(deviceId)
          ? existingDevices
          : [...existingDevices, deviceId];

        if (nextDevices.length > maxDevices) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? `စက်အရေအတွက် (${maxDevices} လုံး) ပြည့်နေပါပြီ။ Admin ထံတွင် Device Reset တောင်းပါ။`
                : `Device limit (${maxDevices}) reached. Ask Admin to reset devices.`,
          };
        }

        const licRef = doc(db, 'userLicenses', user.uid);
        const existingLic = await getDoc(licRef);
        const batch = writeBatch(db);

        batch.update(passRef, {
          assignedUid: user.uid,
          assignedEmail: clampString(user.email || '', 160),
          boundDevices: nextDevices,
          updatedAt: serverTimestamp(),
        });

        const expiresTs =
          p.expiresAt instanceof Timestamp ? p.expiresAt : Timestamp.fromMillis(expiresAtMs);
        const subscriptionExpiryTs =
          p.subscription_expiry instanceof Timestamp ? p.subscription_expiry : expiresTs;

        if (existingLic.exists()) {
          batch.update(licRef, {
            passCode: code,
            label: clampString(p.label, 120, 'Licensed Shop'),
            status: 'active',
            expiresAt: expiresTs,
            subscription_expiry: subscriptionExpiryTs,
            maxDevices,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(licRef, {
            userId: user.uid,
            email: clampString(user.email || '', 160),
            displayName: clampString(user.displayName || '', 120),
            passCode: code,
            label: clampString(p.label, 120, 'Licensed Shop'),
            status: 'active',
            expiresAt: expiresTs,
            subscription_expiry: subscriptionExpiryTs,
            maxDevices,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        showToast(
          lang === 'my'
            ? 'Access Pass အတည်ပြုပြီးပါပြီ။ ကြိုဆိုပါသည်!'
            : 'Access Pass activated! Welcome to Lin Pos System.'
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('permission')) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'ဤ Pass သည် အခြားသူအသုံးပြုပြီး သို့မဟုတ် သက်တမ်းကုန်ဆုံးသွားပြီး ဖြစ်နိုင်ပါသည်။'
                : 'Pass is already claimed by another Gmail account, expired, or invalid.',
          };
        }
        return {
          ok: false,
          error:
            msg ||
            (lang === 'my' ? 'Pass စစ်ဆေးမှု မအောင်မြင်ပါ။' : 'Failed to verify Access Pass.'),
        };
      }
    },
    [user, deviceId, lang, showToast, refreshSubscriptionStatus]
  );

  // Auto-claim Firebase pass pre-assigned by Admin to the signed-in Gmail
  useEffect(() => {
    if (!authReady || !user || user.provider !== 'firebase' || isAdmin) return;
    if (!licenseReady || activeLicense || !user.email) return;
    if (autoClaimAttemptedRef.current === user.uid) return;

    autoClaimAttemptedRef.current = user.uid;
    const emailLower = user.email.trim().toLowerCase();
    let cancelled = false;

    getDocs(query(collection(db, 'accessPasses'), where('assignedEmail', '==', emailLower)))
      .then((snap) => {
        if (cancelled || snap.empty) return;
        const match = snap.docs.find((d) => {
          const data = d.data();
          const expMs = resolveSubscriptionExpiryMs(data);
          const uid = typeof data.assignedUid === 'string' ? data.assignedUid : '';
          return data.status === 'active' && expMs > Date.now() && (!uid || uid === user.uid);
        });
        if (match) {
          const code = typeof match.data().code === 'string' ? match.data().code : match.id;
          void redeemAccessPass(code);
        }
      })
      .catch(() => {
        // Ignore auto-claim query errors; user can still enter pass manually
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isAdmin, licenseReady, activeLicense, redeemAccessPass]);

  // Load/watch all shops & branches owned by the signed-in user
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setBranches(loadLocalBranches());
      return;
    }
    if (accessStatus !== 'granted') return;

    const ownerUid = user.uid;
    if (user.provider === 'supabase') {
      let active = true;
      fetchSupabaseUserBranches(ownerUid).then((res) => {
        if (!active) return;
        const list = res.ok ? [...res.branches] : [];
        if (!list.some((b) => b.shopId === ownerUid)) {
          list.unshift({
            shopId: ownerUid,
            ownerId: ownerUid,
            shopName: activeShopId === ownerUid ? shop.shopName : user.displayName ? `${user.displayName}'s Shop` : 'Main Shop',
            shopSubtitle: activeShopId === ownerUid ? shop.shopSubtitle : 'POS & Inventory Management',
            phone: activeShopId === ownerUid ? shop.phone : '',
            address: activeShopId === ownerUid ? shop.address : '',
            defaultMarginPercent: activeShopId === ownerUid ? shop.defaultMarginPercent : 25,
            isMain: true,
          });
        }
        setBranches(sortBranchesList(list));
      });
      return () => {
        active = false;
      };
    }

    const q = query(collection(db, 'shops'), where('ownerId', '==', ownerUid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ShopBranch[] = snap.docs.map((d) => {
          const data = d.data() as ShopSettings;
          return {
            shopId: d.id,
            ownerId: ownerUid,
            shopName: String(data.shopName || 'Lin Pos System Shop'),
            shopSubtitle: String(data.shopSubtitle || ''),
            phone: String(data.phone || ''),
            address: String(data.address || ''),
            defaultMarginPercent: Number(data.defaultMarginPercent ?? 25),
            isMain: d.id === ownerUid,
          };
        });
        setBranches(sortBranchesList(list));
      },
      (err) => {
        if (!isFirestoreOfflineError(err)) {
          handleFirestoreError(err, OperationType.LIST, 'shops');
        }
      }
    );

    return () => unsub();
  }, [authReady, user, accessStatus]);

  // Cloud POS data loader (Supabase PostgreSQL OR Firestore real-time listeners)
  useEffect(() => {
    if (!authReady || !user || accessStatus !== 'granted') return;
    let active = true;
    const uid = activeShopId;
    const ownerUid = getShopOwnerUid(uid);
    setLoadingData(true);

    if (user.provider === 'supabase') {
      const applyCachedOfflineData = (): boolean => {
        const cached = loadCachedCloudShopData(uid);
        if (!cached) return false;
        setShop(cached.shop);
        setProducts(cached.products);
        setSales(cached.sales);
        setPurchases(cached.purchases);
        setStockLogs(cached.stockLogs);
        setDebts(cached.debts);
        setExpenses(cached.expenses);
        setDeliveries(cached.deliveries);
        setStaffMembers(loadLocalStaffMembers(uid));
        return true;
      };

      pullPosDataDirectFromSupabase(uid)
        .then(async (res) => {
          if (!active) return;
          if (!res.ok || !res.data) {
            const usedCache = applyCachedOfflineData();
            if (usedCache) {
              showToast(
                lang === 'my'
                  ? 'အင်တာနက် ယာယီပြတ်တောက်နေသဖြင့် စက်ထဲရှိ Cache ဒေတာဖြင့် ဖွင့်ထားပါသည်။'
                  : 'Network unreachable — loaded offline cached shop data.',
                'info'
              );
            } else if (res.error) {
              showToast(res.error, 'error');
            }
            setLoadingData(false);
            return;
          }
          let shopData: ShopSettings | null = res.data.shop
            ? { ...res.data.shop, ownerId: uid, currency: 'MMK' }
            : null;
          if (!shopData) {
            shopData = {
              ownerId: uid,
              shopName: clampString(
                user.displayName && uid === user.uid ? `${user.displayName}'s Shop` : 'Shwe Yaung Retail',
                120
              ),
              shopSubtitle: 'POS & Inventory Management',
              phone: '',
              address: '',
              receiptFooter: 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
              currency: 'MMK',
              defaultMarginPercent: 25,
              telegramEnabled: false,
            };
            await upsertSupabaseShop(uid, shopData);
          }
          if (!active) return;
          const localTg = loadShopTelegramPrefs(uid);
          const remotePin = (shopData.adminPinHash || '').trim();
          if (remotePin) saveShopAdminPinHash(uid, remotePin);
          const mergedShop: ShopSettings = {
            ...shopData,
            telegramBotToken: shopData.telegramBotToken?.trim() || localTg?.botToken || '',
            telegramChatId: shopData.telegramChatId?.trim() || localTg?.chatId || '',
            telegramEnabled: shopData.telegramEnabled || Boolean(localTg?.enabled && localTg?.botToken && localTg?.chatId),
            adminPinHash: remotePin || loadShopAdminPinHash(uid),
          };
          const mappedProducts = (res.data.products || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedSales = (res.data.sales || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedPurchases = (res.data.purchases || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedLogs = (res.data.stockLogs || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedDebts = (res.data.debts || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedExpenses = (res.data.expenses || []).map((item) => ({ ...item, ownerId: uid }));
          const mappedDeliveries = (res.data.deliveries || []).map((item) => ({ ...item, ownerId: uid }));

          setShop(mergedShop);
          setBranches((prev) => {
            const branchEntry: ShopBranch = {
              shopId: uid,
              ownerId: ownerUid,
              shopName: mergedShop.shopName,
              shopSubtitle: mergedShop.shopSubtitle || '',
              phone: mergedShop.phone || '',
              address: mergedShop.address || '',
              defaultMarginPercent: Number(mergedShop.defaultMarginPercent ?? 25),
              isMain: uid === user.uid,
            };
            if (ownerUid !== user.uid) return prev;
            const exists = prev.some((b) => b.shopId === uid);
            return sortBranchesList(
              exists ? prev.map((b) => (b.shopId === uid ? branchEntry : b)) : [...prev, branchEntry]
            );
          });
          setProducts(mappedProducts);
          setSales(mappedSales);
          setPurchases(mappedPurchases);
          setStockLogs(mappedLogs);
          setDebts(mappedDebts);
          setExpenses(mappedExpenses);
          setDeliveries(mappedDeliveries);

          saveCachedCloudShopData(uid, {
            shop: mergedShop,
            products: mappedProducts,
            sales: mappedSales,
            purchases: mappedPurchases,
            stockLogs: mappedLogs,
            debts: mappedDebts,
            expenses: mappedExpenses,
            deliveries: mappedDeliveries,
          });

          const staffRes = await fetchSupabaseStaff(uid);
          if (active) {
            if (staffRes.ok && !staffRes.tableMissing) {
              setStaffMembers(staffRes.staff);
              saveLocalStaffMembers(uid, staffRes.staff);
            } else {
              setStaffMembers(loadLocalStaffMembers(uid));
            }
          }
          setLoadingData(false);
        })
        .catch((err) => {
          console.error('Supabase load error:', err);
          if (active) {
            applyCachedOfflineData();
            setLoadingData(false);
          }
        });
      return () => {
        active = false;
      };
    }

    const unsubscribers: (() => void)[] = [];

    const initShop =
      uid === user.uid ? ensureShopDoc(uid, user.displayName) : Promise.resolve();

    initShop
      .then(() => {
        if (!active) return;

        // 1. Shop settings doc
        unsubscribers.push(
          onSnapshot(
            doc(db, 'shops', uid),
            (snap) => {
              if (snap.exists()) {
                shopDocReadyRef.current = uid;
                const remote = snap.data() as ShopSettings;
                const localTg = loadShopTelegramPrefs(uid);
                const remotePin = (remote.adminPinHash || '').trim();
                if (remotePin) saveShopAdminPinHash(uid, remotePin);
                setShop({
                  ...remote,
                  telegramBotToken: remote.telegramBotToken?.trim() || localTg?.botToken || '',
                  telegramChatId: remote.telegramChatId?.trim() || localTg?.chatId || '',
                  adminPinHash: remotePin || loadShopAdminPinHash(uid),
                });
              } else if (!snap.metadata.fromCache && uid === user.uid) {
                void ensureShopDoc(uid, user.displayName);
              }
              setLoadingData(false);
            },
            (err) => {
              setLoadingData(false);
              if (!isFirestoreOfflineError(err)) {
                handleFirestoreError(err, OperationType.GET, `shops/${uid}`);
              }
            }
          )
        );

        // Helper for subcollections (always includes ownerId where-clause matching authenticated owner UID)
        const watchSub = <T extends { id: string }>(
          subName: string,
          setter: React.Dispatch<React.SetStateAction<T[]>>,
          sortByDateField?: string
        ) => {
          const path = `shops/${uid}/${subName}`;
          const q = query(collection(db, 'shops', uid, subName), where('ownerId', '==', ownerUid));
          const u = onSnapshot(
            q,
            (snapshot) => {
              const list = snapshot.docs.map(
                (d) => ({ ...d.data(), id: d.id }) as T
              );
              if (sortByDateField) {
                list.sort((a, b) => {
                  const av = String((a as Record<string, unknown>)[sortByDateField] || '');
                  const bv = String((b as Record<string, unknown>)[sortByDateField] || '');
                  return bv.localeCompare(av);
                });
              }
              setter(list);
            },
            (err) => {
              if (!isFirestoreOfflineError(err)) {
                handleFirestoreError(err, OperationType.LIST, path);
              }
            }
          );
          unsubscribers.push(u);
        };

        watchSub<Product>('products', setProducts);
        watchSub<Sale>('sales', setSales, 'date');
        watchSub<Purchase>('purchases', setPurchases, 'date');
        watchSub<StockLog>('stockLogs', setStockLogs, 'date');
        watchSub<Debt>('debts', setDebts, 'dueDate');
        watchSub<Expense>('expenses', setExpenses, 'date');
        watchSub<Delivery>('deliveries', setDeliveries, 'date');

        const staffPath = `shops/${uid}/staff`;
        const staffQ = query(collection(db, 'shops', uid, 'staff'), where('ownerId', '==', ownerUid));
        unsubscribers.push(
          onSnapshot(
            staffQ,
            (snapshot) => {
              const list: ShopStaffMember[] = snapshot.docs
                .map((d) => {
                  const raw = d.data() as Record<string, unknown>;
                  return {
                    id: d.id,
                    ownerId: String(raw.ownerId || ownerUid),
                    name: String(raw.name || ''),
                    position: String(raw.position || ''),
                    pinHash: typeof raw.pinHash === 'string' ? raw.pinHash : '',
                    active: raw.active !== false,
                    permissions: normalizeStaffPermissions(raw.permissions),
                    createdAt: raw.createdAt,
                    updatedAt: raw.updatedAt,
                  };
                })
                .sort((a, b) => a.name.localeCompare(b.name));
              setStaffMembers(list);
            },
            (err) => {
              if (!isFirestoreOfflineError(err)) {
                handleFirestoreError(err, OperationType.LIST, staffPath);
              }
            }
          )
        );
      })
      .catch((err) => {
        console.error('Shop init error:', err);
        setLoadingData(false);
      });

    return () => {
      active = false;
      unsubscribers.forEach((fn) => fn());
    };
  }, [authReady, user, accessStatus, activeShopId, ensureShopDoc, showToast]);

  const loginWithSupabase = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await signInWithSupabaseEmail(email, password);
        if (!res.ok) {
          const raw = res.error || '';
          const friendly = raw.toLowerCase().includes('invalid login credentials')
            ? lang === 'my'
              ? 'Email သို့မဟုတ် Password မှားနေပါသည်။ Admin ဖွင့်ပေးထားသော အကောင့်အချက်အလက်ကို ပြန်လည်စစ်ဆေးပါ။'
              : 'Invalid email or password. Please check the account credentials provided by Admin.'
            : raw.toLowerCase().includes('email not confirmed')
            ? lang === 'my'
              ? 'သင့် Email ကို အတည်ပြုရန် Inbox ထဲမှ Confirm Link ကို နှိပ်ပေးပါ (သို့မဟုတ် Admin ထံ ဆက်သွယ်ပါ)။'
              : 'Email not confirmed yet. Check your inbox or contact Admin.'
            : raw || (lang === 'my' ? 'ဝင်ရောက်မှု မအောင်မြင်ပါ။' : 'Sign-in failed.');
          setAuthError(friendly);
          return { ok: false, error: friendly };
        }
        showToast(
          lang === 'my' ? 'အကောင့်ဖြင့် ဝင်ရောက်ပြီးပါပြီ။' : 'Signed in successfully.'
        );
        return { ok: true };
      } finally {
        setSigningIn(false);
      }
    },
    [lang, showToast]
  );

  const loginWithPassLink = useCallback(
    async (passCode: string): Promise<{ ok: boolean; code?: string; error?: string }> => {
      const cleaned = normalizePassCode(passCode);
      if (cleaned.length < 6) {
        return {
          ok: false,
          code: 'invalid_format',
          error: lang === 'my' ? 'Access Pass ပုံစံ မမှန်ကန်ပါ။' : 'Invalid Access Pass format.',
        };
      }
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await signInWithSupabasePassLink(cleaned, deviceId);
        if (!res.ok) {
          let friendly = res.error || '';
          if (res.code === 'not_found') {
            friendly =
              lang === 'my'
                ? 'ဤ Link မှ Access Pass ကို ရှာမတွေ့ပါ။ Admin ထံတွင် Link အသစ်တောင်းခံပါ။'
                : 'Access Pass from this link was not found. Please ask Admin for a valid link.';
          } else if (res.code === 'revoked') {
            friendly =
              lang === 'my'
                ? 'ဤ Access Pass ကို Admin မှ ပိတ်ထားပြီးဖြစ်ပါသည်။'
                : 'This Access Pass has been revoked by Admin.';
          } else if (res.code === 'expired') {
            friendly =
              lang === 'my'
                ? 'ဤ Access Pass သည် သက်တမ်းကုန်ဆုံးသွားပြီးဖြစ်ပါသည်။'
                : 'This Access Pass has already expired.';
          } else if (res.code === 'device_limit') {
            friendly =
              lang === 'my'
                ? `စက်အရေအတွက် (${res.maxDevices || 1} လုံး) ပြည့်နေပါပြီ။ Admin ထံတွင် Device Reset တောင်းပါ။`
                : `Device limit (${res.maxDevices || 1}) reached. Ask Admin to reset devices.`;
          } else if (res.code === 'admin_restricted') {
            friendly =
              lang === 'my'
                ? 'Admin အကောင့်များအတွက် Email/Password ဖြင့် တိုက်ရိုက်ဝင်ရောက်ပါ။'
                : 'Admin accounts must sign in directly.';
          } else if (res.code === 'service_role_missing' || res.code === 'server_unavailable') {
            friendly =
              lang === 'my'
                ? 'တိုက်ရိုက် Link ဝင်ရောက်မှုအတွက် Server (SUPABASE_SERVICE_ROLE_KEY) ချိတ်ဆက်ရန် လိုအပ်ပါသည်။ Admin ထုတ်ပေးထားသော Email/Password ဖြင့် ဝင်ရောက်နိုင်ပါသည်။'
                : 'One-click link sign-in requires SUPABASE_SERVICE_ROLE_KEY on the server. Sign in below with your Admin-issued Email & Password.';
          }
          setAuthError(friendly);
          return { ok: false, code: res.code, error: friendly };
        }
        showToast(
          lang === 'my'
            ? 'Link မှတစ်ဆင့် တိုက်ရိုက်ဝင်ရောက်ပြီးပါပြီ!'
            : 'Signed in directly from access link!'
        );
        return { ok: true };
      } finally {
        setSigningIn(false);
      }
    },
    [deviceId, lang, showToast]
  );

  const registerWithSupabase = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<{ ok: boolean; error?: string; needsEmailConfirm?: boolean }> => {
      setSigningIn(true);
      setAuthError(null);
      try {
        const res = await signUpWithSupabaseEmail(email, password, displayName);
        if (!res.ok) {
          const raw = res.error || '';
          const friendly = raw.toLowerCase().includes('already registered')
            ? lang === 'my'
              ? 'ဤ Email သည် အကောင့်ဖွင့်ထားပြီးသားဖြစ်ပါသည်။ Sign In ဖြင့် ဝင်ရောက်ပါ။'
              : 'This email is already registered. Please sign in instead.'
            : raw || (lang === 'my' ? 'အကောင့်ဖွင့်မှု မအောင်မြင်ပါ။' : 'Registration failed.');
          setAuthError(friendly);
          return { ok: false, error: friendly };
        }
        if (res.needsEmailConfirm) {
          const info =
            lang === 'my'
              ? 'အကောင့်ဖွင့်ပြီးပါပြီ! သင့် Email Inbox ထဲမှ အတည်ပြုလင့်ခ်ကို နှိပ်ပြီး ဝင်ရောက်ပါ (သို့မဟုတ် Supabase Dashboard > Authentication > Providers > Email တွင် Confirm email ကို ပိတ်ထားပါ)။'
              : 'Account created! Please confirm your email from your inbox (or turn off "Confirm email" in Supabase Dashboard > Authentication > Providers > Email for instant sign-in).';
          showToast(info, 'info');
          return { ok: true, needsEmailConfirm: true };
        }
        showToast(
          lang === 'my' ? 'အကောင့်အသစ် ဖွင့်ပြီး ဝင်ရောက်ပြီးပါပြီ။' : 'Account created and signed in.'
        );
        return { ok: true, needsEmailConfirm: false };
      } finally {
        setSigningIn(false);
      }
    },
    [lang, showToast]
  );

  const loginWithGoogle = useCallback(async () => {
    if (signingInRef.current) return;
    signingInRef.current = true;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      setAuthError(null);
      showToast(
        lang === 'my'
          ? 'Google အကောင့်ဖြင့် ဝင်ရောက်ပြီးပါပြီ။'
          : 'Signed in with Google.'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/cancelled-popup-request' || code === 'auth/popup-closed-by-user') {
        const msg =
          lang === 'my'
            ? 'Google ဝင်ရောက်သည့် Popup ကို ပိတ်လိုက်ပါသည်။ ("Can\'t Connect to the Server" ပြပါက VPN ဖွင့်၍ သို့မဟုတ် Vercel Auth Proxy ချိတ်ဆက်ပြီး ထပ်စမ်းကြည့်ပါ။)'
            : 'Google sign-in popup was closed. (If it showed "Can\'t Connect to the Server", your network may block firebaseapp.com — enable VPN or configure Vercel Auth Proxy.)';
        setAuthError(msg);
        showToast(
          lang === 'my' ? 'Google ဝင်ရောက်ခြင်းကို ပိတ်လိုက်ပါသည်။' : 'Google sign-in popup was closed.',
          'info'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const msg =
          lang === 'my'
            ? `ဤ Domain (${host}) ကို Firebase Authentication > Settings > Authorized domains ထဲတွင် ထည့်သွင်းခွင့်ပြုထားခြင်း မရှိသေးပါ။`
            : `Domain (${host}) is not listed in Firebase Console > Authentication > Settings > Authorized domains.`;
        setAuthError(msg);
        showToast(msg, 'error');
      } else if (code === 'auth/network-request-failed') {
        const msg =
          lang === 'my'
            ? 'Firebase Auth Server သို့ ချိတ်ဆက်၍မရပါ။ အင်တာနက်လိုင်းမှ firebaseapp.com ကို ပိတ်ထားနိုင်သဖြင့် VPN ဖွင့်၍ သို့မဟုတ် Chrome ဖြင့် ထပ်စမ်းကြည့်ပါ။'
            : 'Cannot connect to Firebase Auth server. Your network may block firebaseapp.com — try enabling VPN or using the Vercel auth proxy.';
        setAuthError(msg);
        showToast(msg, 'error');
      } else if (code === 'auth/popup-blocked') {
        const msg =
          lang === 'my'
            ? 'Browser မှ Popup ကို ပိတ်ထားပါသည်။ Safari/Browser Settings တွင် Popup ဖွင့်ပေးပြီး ထပ်စမ်းကြည့်ပါ။'
            : 'Popup was blocked by your browser. Please allow popups and try again.';
        setAuthError(msg);
        showToast(msg, 'error');
      } else {
        console.error('Sign-in failed:', err);
        const msg =
          lang === 'my'
            ? `Google ဝင်ရောက်မှု မအောင်မြင်ပါ (${code || 'unknown'})။`
            : `Google Sign-In failed (${code || 'unknown'}).`;
        setAuthError(msg);
        showToast(msg, 'error');
      }
    } finally {
      signingInRef.current = false;
      setSigningIn(false);
    }
  }, [lang, showToast]);

  const logout = useCallback(async () => {
    setAuthError(null);
    setAdminTargetShopId(null);
    setAdminTargetShopLabel('');
    await Promise.all([signOutSupabase(), signOutUser().catch(() => {})]);
    showToast(lang === 'my' ? 'အကောင့်မှ ထွက်လိုက်ပါပြီ။' : 'Signed out.', 'info');
  }, [lang, showToast]);

  const denyPermission = useCallback(() => {
    showToast(
      lang === 'my'
        ? 'ဤလုပ်ဆောင်ချက်အတွက် Admin ခွင့်ပြုချက် လိုအပ်ပါသည်။'
        : 'Action blocked: Admin permission required.',
      'error'
    );
  }, [lang, showToast]);

  // ---------------------------------------------------------------------------
  // 0B. Shop Role Switching, Admin PIN & Staff Permissions CRUD
  // ---------------------------------------------------------------------------
  const setAdminPin = useCallback(
    async (rawPin: string): Promise<boolean> => {
      if (activeRole !== 'admin' && hasAdminPin) {
        denyPermission();
        return false;
      }
      const clean = rawPin.trim();
      if (clean.length < 4) {
        showToast(
          lang === 'my' ? 'PIN သည် အနည်းဆုံး ၄ လုံး ရှိရပါမည်။' : 'PIN must be at least 4 characters.',
          'error'
        );
        return false;
      }
      const hashed = await hashPin(clean);
      saveShopAdminPinHash(activeShopId, hashed);

      if (!user) {
        setShop((prev) => ({ ...prev, adminPinHash: hashed }));
        showToast(lang === 'my' ? 'Admin PIN သိမ်းဆည်းပြီးပါပြီ။' : 'Admin PIN saved.');
        return true;
      }

      if (user.provider === 'supabase') {
        const nextShop: ShopSettings = { ...shop, ownerId: activeShopId, adminPinHash: hashed };
        const res = await upsertSupabaseShop(activeShopId, nextShop);
        if (!res.ok) {
          showToast(res.error || 'Failed to save Admin PIN.', 'error');
          return false;
        }
        setShop(nextShop);
        showToast(lang === 'my' ? 'Admin PIN သိမ်းဆည်းပြီးပါပြီ။' : 'Admin PIN saved.');
        return true;
      }

      const path = `shops/${activeShopId}`;
      try {
        if (activeShopId === user.uid) {
          await ensureShopDoc(activeShopId, user.displayName);
        }
        await updateDoc(doc(db, 'shops', activeShopId), {
          adminPinHash: hashed,
          updatedAt: serverTimestamp(),
        });
        setShop((prev) => ({ ...prev, adminPinHash: hashed }));
        showToast(lang === 'my' ? 'Admin PIN သိမ်းဆည်းပြီးပါပြီ။' : 'Admin PIN saved.');
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
        return false;
      }
    },
    [activeRole, hasAdminPin, activeShopId, user, shop, ensureShopDoc, denyPermission, lang, showToast]
  );

  const switchToStaff = useCallback(
    async (staffId: string, pin = ''): Promise<{ ok: boolean; error?: string }> => {
      if (!effectiveAdminPinHash) {
        const err =
          lang === 'my'
            ? 'ဝန်ထမ်းမုဒ်သို့ မပြောင်းမီ Admin ပြန်ဖွင့်ရန် PIN အရင်သတ်မှတ်ပါ။'
            : 'Set an Admin PIN first so you can unlock back to Admin later.';
        return { ok: false, error: err };
      }
      const target = staffMembers.find((s) => s.id === staffId && s.active);
      if (!target) {
        return {
          ok: false,
          error: lang === 'my' ? 'ဝန်ထမ်းအကောင့် ဖွင့်မထားပါ။' : 'Staff profile is inactive or missing.',
        };
      }
      if (target.pinHash) {
        const valid = await verifyPinHash(pin, target.pinHash);
        if (!valid) {
          return {
            ok: false,
            error: lang === 'my' ? 'PIN မှားယွင်းနေပါသည်။' : 'Incorrect PIN.',
          };
        }
      }
      const nextState: StoredOperatorState = { role: 'staff', staffId: target.id };
      saveStoredOperator(activeShopId, nextState);
      setOperatorState(nextState);
      showToast(
        lang === 'my'
          ? `ဝန်ထမ်း (${target.name}) မုဒ်သို့ ပြောင်းလဲပြီးပါပြီ။`
          : `Switched to Staff: ${target.name}`,
        'info'
      );
      return { ok: true };
    },
    [effectiveAdminPinHash, staffMembers, activeShopId, lang, showToast]
  );

  const switchToAdmin = useCallback(
    async (pin = '', emergencyOverride = false): Promise<{ ok: boolean; error?: string }> => {
      if (emergencyOverride && isAdmin) {
        const nextState: StoredOperatorState = { role: 'admin', staffId: null };
        saveStoredOperator(activeShopId, nextState);
        setOperatorState(nextState);
        showToast(lang === 'my' ? 'Admin မုဒ်သို့ ပြန်ဖွင့်ပြီးပါပြီ။' : 'Admin mode unlocked.');
        return { ok: true };
      }
      if (effectiveAdminPinHash) {
        const valid = await verifyPinHash(pin, effectiveAdminPinHash);
        if (!valid) {
          return {
            ok: false,
            error: lang === 'my' ? 'PIN မှားယွင်းနေပါသည်။' : 'Incorrect PIN.',
          };
        }
      }
      const nextState: StoredOperatorState = { role: 'admin', staffId: null };
      saveStoredOperator(activeShopId, nextState);
      setOperatorState(nextState);
      showToast(lang === 'my' ? 'Admin မုဒ်သို့ ပြန်ဖွင့်ပြီးပါပြီ။' : 'Admin mode unlocked.');
      return { ok: true };
    },
    [isAdmin, effectiveAdminPinHash, activeShopId, lang, showToast]
  );

  const saveStaffMember = useCallback(
    async (
      input: {
        name: string;
        position: string;
        pin?: string;
        clearPin?: boolean;
        active: boolean;
        permissions: StaffPermissions;
      },
      existingId?: string
    ): Promise<boolean> => {
      if (activeRole !== 'admin') {
        denyPermission();
        return false;
      }
      const uid = activeShopId;
      const fbOwnerUid = getShopOwnerUid(uid);
      const id = sanitizeId(existingId || generateDocId('staff'));
      const existing = existingId ? staffMembers.find((s) => s.id === existingId) : undefined;
      let nextPinHash = existing?.pinHash || '';
      if (input.clearPin) {
        nextPinHash = '';
      } else if (input.pin && input.pin.trim().length > 0) {
        if (input.pin.trim().length < 4) {
          showToast(
            lang === 'my' ? 'PIN သည် အနည်းဆုံး ၄ လုံး ရှိရပါမည်။' : 'PIN must be at least 4 characters.',
            'error'
          );
          return false;
        }
        nextPinHash = await hashPin(input.pin.trim());
      }

      const safePerms = normalizeStaffPermissions(input.permissions);
      const memberData = {
        name: clampString(input.name, 120, 'Staff'),
        position: clampString(input.position, 80, 'Cashier'),
        pinHash: nextPinHash,
        active: Boolean(input.active),
        permissions: safePerms,
      };
      const localRecord: ShopStaffMember = {
        id,
        ownerId: uid,
        ...memberData,
      };

      if (!user) {
        setStaffMembers((prev) => {
          const next = existingId
            ? prev.map((s) => (s.id === existingId ? localRecord : s))
            : [localRecord, ...prev];
          saveLocalStaffMembers(uid, next);
          return next;
        });
        showToast(lang === 'my' ? 'ဝန်ထမ်းအချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Staff profile saved.');
        return true;
      }

      if (user.provider === 'supabase') {
        const res = await upsertSupabaseStaff(uid, localRecord);
        if (!res.ok) {
          showToast(res.error || 'Supabase staff save failed', 'error');
          return false;
        }
        setStaffMembers((prev) => {
          const next = existingId
            ? prev.map((s) => (s.id === existingId ? localRecord : s))
            : [localRecord, ...prev];
          saveLocalStaffMembers(uid, next);
          return next;
        });
        showToast(lang === 'my' ? 'ဝန်ထမ်းအချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Staff profile saved.');
        return true;
      }

      const path = `shops/${uid}/staff/${id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        if (existingId) {
          await updateDoc(doc(db, 'shops', uid, 'staff', id), {
            ...memberData,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'shops', uid, 'staff', id), {
            ownerId: fbOwnerUid,
            ...memberData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        showToast(lang === 'my' ? 'ဝန်ထမ်းအချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Staff profile saved.');
        return true;
      } catch (error) {
        handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
        return false;
      }
    },
    [activeRole, activeShopId, staffMembers, user, ensureShopDoc, denyPermission, lang, showToast]
  );

  const deleteStaffMember = useCallback(
    async (id: string): Promise<boolean> => {
      if (activeRole !== 'admin') {
        denyPermission();
        return false;
      }
      const uid = activeShopId;
      if (!user) {
        setStaffMembers((prev) => {
          const next = prev.filter((s) => s.id !== id);
          saveLocalStaffMembers(uid, next);
          return next;
        });
        showToast(lang === 'my' ? 'ဝန်ထမ်းစာရင်းမှ ဖျက်ပြီးပါပြီ။' : 'Staff removed.', 'info');
        return true;
      }

      if (user.provider === 'supabase') {
        const res = await deleteSupabaseStaff(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return false;
        }
        setStaffMembers((prev) => {
          const next = prev.filter((s) => s.id !== id);
          saveLocalStaffMembers(uid, next);
          return next;
        });
        showToast(lang === 'my' ? 'ဝန်ထမ်းစာရင်းမှ ဖျက်ပြီးပါပြီ။' : 'Staff removed.', 'info');
        return true;
      }

      const path = `shops/${uid}/staff/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', uid, 'staff', sanitizeId(id)));
        showToast(lang === 'my' ? 'ဝန်ထမ်းစာရင်းမှ ဖျက်ပြီးပါပြီ။' : 'Staff removed.', 'info');
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
        return false;
      }
    },
    [activeRole, activeShopId, user, denyPermission, lang, showToast]
  );

  const toggleStaffActive = useCallback(
    async (id: string): Promise<boolean> => {
      const target = staffMembers.find((s) => s.id === id);
      if (!target) return false;
      return saveStaffMember(
        {
          name: target.name,
          position: target.position,
          active: !target.active,
          permissions: target.permissions,
        },
        target.id
      );
    },
    [staffMembers, saveStaffMember]
  );

  const seedCloudWithSampleData = useCallback(async () => {
    if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
      denyPermission();
      return;
    }
    const uid = activeShopId;
    const sample = createSeedDataset(uid);

    if (!user) {
      setShop(sample.shop);
      setProducts(sample.products);
      setSales(sample.sales);
      setPurchases(sample.purchases);
      setStockLogs(sample.stockLogs);
      setDebts(sample.debts);
      setExpenses(sample.expenses);
      setDeliveries(sample.deliveries);
      showToast(lang === 'my' ? 'နမူနာဒေတာ ထည့်သွင်းပြီးပါပြီ။' : 'Sample shop data loaded.');
      return;
    }

    if (user.provider === 'supabase') {
      const res = await pushPosDataDirectToSupabase({
        ownerId: uid,
        shop: sample.shop,
        products: sample.products,
        sales: sample.sales,
        purchases: sample.purchases,
        stockLogs: sample.stockLogs,
        debts: sample.debts,
        expenses: sample.expenses,
        deliveries: sample.deliveries,
      });
      if (!res.ok) {
        showToast(res.error || 'Supabase error', 'error');
        return;
      }
      setShop(sample.shop);
      setProducts(sample.products);
      setSales(sample.sales);
      setPurchases(sample.purchases);
      setStockLogs(sample.stockLogs);
      setDebts(sample.debts);
      setExpenses(sample.expenses);
      setDeliveries(sample.deliveries);
      showToast(
        lang === 'my'
          ? 'Supabase Cloud ထဲသို့ နမူနာဒေတာများ ထည့်သွင်းပြီးပါပြီ။'
          : 'Sample shop dataset seeded to Supabase Cloud.'
      );
      return;
    }

    try {
      const ownerUid = getShopOwnerUid(uid);
      await ensureShopDoc(uid, user.displayName);
      // Update shop profile first
      await updateDoc(doc(db, 'shops', uid), {
        shopName: sample.shop.shopName,
        shopSubtitle: sample.shop.shopSubtitle,
        phone: sample.shop.phone,
        address: sample.shop.address,
        receiptFooter: sample.shop.receiptFooter,
        defaultMarginPercent: sample.shop.defaultMarginPercent,
        telegramEnabled: sample.shop.telegramEnabled,
        updatedAt: serverTimestamp(),
      });

      const batch = writeBatch(db);
      for (const p of sample.products) {
        const { id, ...rest } = p;
        batch.set(doc(db, 'shops', uid, 'products', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const s of sample.sales) {
        const { id, ...rest } = s;
        batch.set(doc(db, 'shops', uid, 'sales', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const pur of sample.purchases) {
        const { id, ...rest } = pur;
        batch.set(doc(db, 'shops', uid, 'purchases', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const log of sample.stockLogs) {
        const { id, ...rest } = log;
        batch.set(doc(db, 'shops', uid, 'stockLogs', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
        });
      }
      for (const d of sample.debts) {
        const { id, ...rest } = d;
        batch.set(doc(db, 'shops', uid, 'debts', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const e of sample.expenses) {
        const { id, ...rest } = e;
        batch.set(doc(db, 'shops', uid, 'expenses', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const dlv of sample.deliveries) {
        const { id, ...rest } = dlv;
        batch.set(doc(db, 'shops', uid, 'deliveries', sanitizeId(id)), {
          ...rest,
          ownerId: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      showToast(
        lang === 'my'
          ? 'Firebase Cloud ထဲသို့ နမူနာဒေတာများ ထည့်သွင်းပြီးပါပြီ။'
          : 'Sample shop dataset seeded to Firebase Cloud.'
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shops/${uid}`);
    }
  }, [user, activeShopId, ensureShopDoc, activeRole, effectivePermissions.viewSettings, denyPermission, lang, showToast]);

  // ---------------------------------------------------------------------------
  // 1. Shop Settings
  // ---------------------------------------------------------------------------
  const updateShopSettings = useCallback(
    async (updates: Partial<Omit<ShopSettings, 'ownerId' | 'createdAt' | 'updatedAt'>>) => {
      if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
        denyPermission();
        return;
      }
      const sanitized = {
        shopName: clampString(updates.shopName ?? shop.shopName, 120, 'My POS Shop'),
        shopSubtitle: clampString(updates.shopSubtitle ?? shop.shopSubtitle, 160),
        phone: clampString(updates.phone ?? shop.phone, 40),
        address: clampString(updates.address ?? shop.address, 240),
        receiptFooter: clampString(updates.receiptFooter ?? shop.receiptFooter, 240),
        defaultMarginPercent: clampNumber(
          updates.defaultMarginPercent ?? shop.defaultMarginPercent,
          0,
          1000
        ),
        telegramEnabled: Boolean(updates.telegramEnabled ?? shop.telegramEnabled),
        enableExpiryTracking:
          typeof updates.enableExpiryTracking === 'boolean'
            ? updates.enableExpiryTracking
            : shop.enableExpiryTracking !== false,
        expiryAlertDays: Math.round(
          clampNumber(updates.expiryAlertDays ?? shop.expiryAlertDays ?? 30, 1, 3650)
        ),
      };
      const telegramBotToken = clampString(
        updates.telegramBotToken ?? shop.telegramBotToken ?? '',
        160
      );
      const telegramChatId = clampString(
        updates.telegramChatId ?? shop.telegramChatId ?? '',
        64
      );

      saveShopTelegramPrefs(activeShopId, {
        botToken: telegramBotToken,
        chatId: telegramChatId,
        enabled: sanitized.telegramEnabled,
      });

      const nextLocalShop: ShopSettings = {
        ...shop,
        ...sanitized,
        telegramBotToken,
        telegramChatId,
        ownerId: activeShopId,
      };

      if (!user) {
        setShop(nextLocalShop);
        showToast(lang === 'my' ? 'ဆိုင်အချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Shop settings saved.');
        return;
      }

      if (user.provider === 'supabase') {
        const res = await upsertSupabaseShop(activeShopId, nextLocalShop);
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setShop(nextLocalShop);
        setBranches((prev) =>
          prev.map((b) =>
            b.shopId === activeShopId
              ? {
                  ...b,
                  shopName: sanitized.shopName,
                  shopSubtitle: sanitized.shopSubtitle,
                  phone: sanitized.phone,
                  address: sanitized.address,
                  defaultMarginPercent: sanitized.defaultMarginPercent,
                }
              : b
          )
        );
        showToast(lang === 'my' ? 'ဆိုင်အချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Shop settings saved.');
        return;
      }

      const path = `shops/${activeShopId}`;
      try {
        if (activeShopId === user.uid) {
          await ensureShopDoc(activeShopId, user.displayName);
        }
        await updateDoc(doc(db, 'shops', activeShopId), {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
        setShop(nextLocalShop);
        showToast(lang === 'my' ? 'ဆိုင်အချက်အလက် သိမ်းဆည်းပြီးပါပြီ။' : 'Shop settings saved.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, shop, ensureShopDoc, activeRole, effectivePermissions.viewSettings, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 1B. Multi-Branch Create, Update, Delete
  // ---------------------------------------------------------------------------
  const createBranch = useCallback(
    async (input: {
      shopName: string;
      shopSubtitle?: string;
      phone?: string;
      address?: string;
      defaultMarginPercent?: number;
      copyProducts?: boolean;
    }): Promise<string | null> => {
      if (!effectivePermissions.switchBranches) {
        denyPermission();
        return null;
      }
      const ownerUid = user?.uid || 'local_demo';
      const newShopId = createBranchShopId(ownerUid);
      const safeName = clampString(input.shopName, 120, 'New Branch');
      const safeSubtitle = clampString(input.shopSubtitle, 160, 'Branch POS');
      const safePhone = clampString(input.phone, 40);
      const safeAddress = clampString(input.address, 240);
      const safeMargin = clampNumber(input.defaultMarginPercent ?? shop.defaultMarginPercent ?? 25, 0, 1000);
      const clonedProducts: Product[] = input.copyProducts
        ? products.map((p) => ({
            ...p,
            id: sanitizeId(generateDocId('prod')),
            ownerId: user?.provider === 'supabase' || !user ? newShopId : ownerUid,
            stock: 0,
          }))
        : [];

      const newBranchEntry: ShopBranch = {
        shopId: newShopId,
        ownerId: ownerUid,
        shopName: safeName,
        shopSubtitle: safeSubtitle,
        phone: safePhone,
        address: safeAddress,
        defaultMarginPercent: safeMargin,
        isMain: false,
      };

      const branchShopSettings: ShopSettings = {
        ownerId: newShopId,
        shopName: safeName,
        shopSubtitle: safeSubtitle,
        phone: safePhone,
        address: safeAddress,
        receiptFooter: shop.receiptFooter || 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
        currency: 'MMK',
        defaultMarginPercent: safeMargin,
        telegramEnabled: false,
        enableExpiryTracking: shop.enableExpiryTracking !== false,
        expiryAlertDays: Math.round(clampNumber(shop.expiryAlertDays ?? 30, 1, 3650)),
      };

      if (!user) {
        try {
          localStorage.setItem(
            getLocalStorageKeyForShop(newShopId),
            JSON.stringify({
              shop: branchShopSettings,
              products: clonedProducts,
              sales: [],
              purchases: [],
              stockLogs: [],
              debts: [],
              expenses: [],
              deliveries: [],
            })
          );
          const nextBranches = sortBranchesList([...branches, newBranchEntry]);
          saveLocalBranches(nextBranches);
          setBranches(nextBranches);
          selectBranch(newShopId);
          showToast(lang === 'my' ? 'ဆိုင်ခွဲအသစ် ဖွင့်လှစ်ပြီးပါပြီ။' : 'New branch created.');
          return newShopId;
        } catch {
          showToast(lang === 'my' ? 'ဆိုင်ခွဲအသစ် မသိမ်းနိုင်ပါ။' : 'Failed to create branch.', 'error');
          return null;
        }
      }

      if (user.provider === 'supabase') {
        const res = await upsertSupabaseShop(newShopId, branchShopSettings);
        if (!res.ok) {
          showToast(res.error || 'Failed to create branch in Supabase.', 'error');
          return null;
        }
        if (clonedProducts.length > 0) {
          await Promise.all(clonedProducts.map((p) => upsertSupabaseProduct(newShopId, p)));
        }
        setBranches((prev) => sortBranchesList([...prev, newBranchEntry]));
        selectBranch(newShopId);
        showToast(lang === 'my' ? 'ဆိုင်ခွဲအသစ် ဖွင့်လှစ်ပြီးပါပြီ။' : 'New branch created.');
        return newShopId;
      }

      try {
        await ensureShopDoc(ownerUid, user.displayName);
        await setDoc(doc(db, 'shops', newShopId), {
          ownerId: ownerUid,
          shopName: safeName,
          shopSubtitle: safeSubtitle,
          phone: safePhone,
          address: safeAddress,
          receiptFooter: branchShopSettings.receiptFooter,
          currency: 'MMK',
          defaultMarginPercent: safeMargin,
          telegramEnabled: false,
          enableExpiryTracking: branchShopSettings.enableExpiryTracking,
          expiryAlertDays: branchShopSettings.expiryAlertDays,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (clonedProducts.length > 0) {
          const CHUNK = 400;
          for (let i = 0; i < clonedProducts.length; i += CHUNK) {
            const batch = writeBatch(db);
            clonedProducts.slice(i, i + CHUNK).forEach((p) => {
              const { id, ...rest } = p;
              batch.set(doc(db, 'shops', newShopId, 'products', id), {
                ...rest,
                ownerId: ownerUid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            });
            await batch.commit();
          }
        }

        shopDocReadyRef.current = newShopId;
        selectBranch(newShopId);
        showToast(lang === 'my' ? 'ဆိုင်ခွဲအသစ် ဖွင့်လှစ်ပြီးပါပြီ။' : 'New branch created.');
        return newShopId;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `shops/${newShopId}`);
        return null;
      }
    },
    [user, shop, products, branches, ensureShopDoc, selectBranch, effectivePermissions.switchBranches, denyPermission, lang, showToast]
  );

  const updateBranchInfo = useCallback(
    async (
      shopId: string,
      updates: {
        shopName: string;
        shopSubtitle?: string;
        phone?: string;
        address?: string;
        defaultMarginPercent?: number;
      }
    ): Promise<boolean> => {
      if (!effectivePermissions.switchBranches) {
        denyPermission();
        return false;
      }
      const ownerUid = user?.uid || 'local_demo';
      if (!isOwnedShopId(shopId, ownerUid)) return false;
      const safeName = clampString(updates.shopName, 120, 'My Shop');
      const safeSubtitle = clampString(updates.shopSubtitle, 160);
      const safePhone = clampString(updates.phone, 40);
      const safeAddress = clampString(updates.address, 240);
      const safeMargin = clampNumber(updates.defaultMarginPercent ?? 25, 0, 1000);

      if (shopId === activeShopId) {
        await updateShopSettings({
          shopName: safeName,
          shopSubtitle: safeSubtitle,
          phone: safePhone,
          address: safeAddress,
          defaultMarginPercent: safeMargin,
        });
        return true;
      }

      if (!user) {
        try {
          const existing = loadLocalData(shopId);
          localStorage.setItem(
            getLocalStorageKeyForShop(shopId),
            JSON.stringify({
              ...existing,
              shop: {
                ...existing.shop,
                shopName: safeName,
                shopSubtitle: safeSubtitle,
                phone: safePhone,
                address: safeAddress,
                defaultMarginPercent: safeMargin,
              },
            })
          );
          setBranches((prev) => {
            const next = prev.map((b) =>
              b.shopId === shopId
                ? {
                    ...b,
                    shopName: safeName,
                    shopSubtitle: safeSubtitle,
                    phone: safePhone,
                    address: safeAddress,
                    defaultMarginPercent: safeMargin,
                  }
                : b
            );
            saveLocalBranches(next);
            return next;
          });
          showToast(lang === 'my' ? 'ဆိုင်ခွဲအချက်အလက် ပြင်ဆင်ပြီးပါပြီ။' : 'Branch updated.');
          return true;
        } catch {
          return false;
        }
      }

      if (user.provider === 'supabase') {
        const res = await upsertSupabaseShop(shopId, {
          ownerId: shopId,
          shopName: safeName,
          shopSubtitle: safeSubtitle,
          phone: safePhone,
          address: safeAddress,
          receiptFooter: shop.receiptFooter || 'ဝယ်ယူအားပေးမှုအတွက် အထူးကျေးဇူးတင်ပါသည်။',
          currency: 'MMK',
          defaultMarginPercent: safeMargin,
          telegramEnabled: false,
        });
        if (!res.ok) {
          showToast(res.error || 'Failed to update branch.', 'error');
          return false;
        }
        setBranches((prev) =>
          prev.map((b) =>
            b.shopId === shopId
              ? {
                  ...b,
                  shopName: safeName,
                  shopSubtitle: safeSubtitle,
                  phone: safePhone,
                  address: safeAddress,
                  defaultMarginPercent: safeMargin,
                }
              : b
          )
        );
        showToast(lang === 'my' ? 'ဆိုင်ခွဲအချက်အလက် ပြင်ဆင်ပြီးပါပြီ။' : 'Branch updated.');
        return true;
      }

      try {
        await updateDoc(doc(db, 'shops', shopId), {
          shopName: safeName,
          shopSubtitle: safeSubtitle,
          phone: safePhone,
          address: safeAddress,
          defaultMarginPercent: safeMargin,
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'ဆိုင်ခွဲအချက်အလက် ပြင်ဆင်ပြီးပါပြီ။' : 'Branch updated.');
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `shops/${shopId}`);
        return false;
      }
    },
    [user, activeShopId, shop.receiptFooter, updateShopSettings, effectivePermissions.switchBranches, denyPermission, lang, showToast]
  );

  const deleteBranch = useCallback(
    async (shopId: string): Promise<boolean> => {
      if (!effectivePermissions.switchBranches) {
        denyPermission();
        return false;
      }
      const ownerUid = user?.uid || 'local_demo';
      if (!isBranchShopId(shopId) || !isOwnedShopId(shopId, ownerUid)) {
        showToast(lang === 'my' ? 'ပင်မဆိုင်ကို ဖျက်၍မရပါ။' : 'Main shop cannot be deleted.', 'error');
        return false;
      }

      if (activeShopId === shopId) {
        selectBranch(ownerUid);
      }

      if (!user) {
        try {
          localStorage.removeItem(getLocalStorageKeyForShop(shopId));
          localStorage.removeItem(`shwepos_staff_local_${shopId}`);
          localStorage.removeItem(`shwepos_active_operator_${shopId}`);
          localStorage.removeItem(`shwepos_admin_pin_${shopId}`);
          setBranches((prev) => {
            const next = prev.filter((b) => b.shopId !== shopId);
            saveLocalBranches(next);
            return next;
          });
          showToast(lang === 'my' ? 'ဆိုင်ခွဲကို ဖျက်သိမ်းပြီးပါပြီ။' : 'Branch deleted.', 'info');
          return true;
        } catch {
          return false;
        }
      }

      if (user.provider === 'supabase') {
        const res = await deleteSupabaseBranch(shopId);
        if (!res.ok) {
          showToast(res.error || 'Failed to delete branch.', 'error');
          return false;
        }
        setBranches((prev) => prev.filter((b) => b.shopId !== shopId));
        showToast(lang === 'my' ? 'ဆိုင်ခွဲကို ဖျက်သိမ်းပြီးပါပြီ။' : 'Branch deleted.', 'info');
        return true;
      }

      try {
        const subcols = ['products', 'sales', 'purchases', 'stockLogs', 'debts', 'expenses', 'deliveries', 'staff'];
        const refsToDelete: ReturnType<typeof doc>[] = [];
        for (const sub of subcols) {
          const snap = await getDocs(
            query(collection(db, 'shops', shopId, sub), where('ownerId', '==', ownerUid))
          );
          snap.docs.forEach((d) => refsToDelete.push(doc(db, 'shops', shopId, sub, d.id)));
        }
        const CHUNK = 400;
        for (let i = 0; i < refsToDelete.length; i += CHUNK) {
          const batch = writeBatch(db);
          refsToDelete.slice(i, i + CHUNK).forEach((r) => batch.delete(r));
          await batch.commit();
        }
        await deleteDoc(doc(db, 'shops', shopId));
        showToast(lang === 'my' ? 'ဆိုင်ခွဲကို ဖျက်သိမ်းပြီးပါပြီ။' : 'Branch deleted.', 'info');
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `shops/${shopId}`);
        return false;
      }
    },
    [user, activeShopId, selectBranch, effectivePermissions.switchBranches, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 2. Products CRUD
  // ---------------------------------------------------------------------------
  const saveProduct = useCallback(
    async (
      input: Omit<Product, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!effectivePermissions.manageProducts) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const fbOwnerUid = getShopOwnerUid(uid);
      const id = sanitizeId(existingId || generateDocId('prod'));
      const data = {
        sku: clampString(input.sku, 64, `SKU-${Date.now().toString().slice(-4)}`),
        name: clampString(input.name, 140, 'Unnamed Product'),
        category: clampString(input.category, 64, 'General'),
        unit: clampString(input.unit, 32, 'pcs'),
        costPrice: clampNumber(input.costPrice, 0, 1000000000),
        marginPercent: clampNumber(input.marginPercent, 0, 10000),
        sellPrice: clampNumber(input.sellPrice, 0, 1000000000),
        stock: clampNumber(input.stock, -1000000, 100000000),
        minStock: clampNumber(input.minStock, 0, 10000000),
        imageUrl: sanitizeProductImageUrl(input.imageUrl),
        purchaseDate: sanitizeOptionalDate(input.purchaseDate),
        expiryDate: sanitizeOptionalDate(input.expiryDate),
      };

      if (!user) {
        setProducts((prev) => {
          if (existingId) {
            return prev.map((p) => (p.id === existingId ? { ...p, ...data } : p));
          }
          return [{ id, ownerId: uid, ...data }, ...prev];
        });
        showToast(lang === 'my' ? 'ကုန်ပစ္စည်း သိမ်းဆည်းပြီးပါပြီ။' : 'Product saved.');
        return;
      }

      if (user.provider === 'supabase') {
        const nextProd: Product = { id, ownerId: uid, ...data };
        const res = await upsertSupabaseProduct(uid, nextProd);
        if (!res.ok) {
          showToast(res.error || 'Supabase save failed', 'error');
          return;
        }
        setProducts((prev) =>
          existingId
            ? prev.map((p) => (p.id === existingId ? { ...p, ...data } : p))
            : [nextProd, ...prev]
        );
        showToast(lang === 'my' ? 'ကုန်ပစ္စည်း သိမ်းဆည်းပြီးပါပြီ။' : 'Product saved.');
        return;
      }

      const path = `shops/${uid}/products/${id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        if (existingId) {
          await updateDoc(doc(db, 'shops', uid, 'products', id), {
            ...data,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'shops', uid, 'products', id), {
            ownerId: fbOwnerUid,
            ...data,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        showToast(lang === 'my' ? 'ကုန်ပစ္စည်း သိမ်းဆည်းပြီးပါပြီ။' : 'Product saved.');
      } catch (error) {
        handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user, activeShopId, ensureShopDoc, effectivePermissions.manageProducts, denyPermission, lang, showToast]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteProducts) {
        denyPermission();
        return;
      }
      if (!user) {
        setProducts((prev) => prev.filter((p) => p.id !== id));
        showToast(lang === 'my' ? 'ပစ္စည်းဖျက်ပြီးပါပြီ။' : 'Product deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseProduct(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setProducts((prev) => prev.filter((p) => p.id !== id));
        showToast(lang === 'my' ? 'ပစ္စည်းဖျက်ပြီးပါပြီ။' : 'Product deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/products/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'products', sanitizeId(id)));
        showToast(lang === 'my' ? 'ပစ္စည်းဖျက်ပြီးပါပြီ။' : 'Product deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.deleteProducts, denyPermission, lang, showToast]
  );

  const sendTelegramMessage = useCallback(
    async (
      message: string,
      options?: { botToken?: string; chatId?: string; quiet?: boolean }
    ): Promise<boolean> => {
      const botToken = (options?.botToken ?? shop.telegramBotToken ?? '').trim();
      const chatId = (options?.chatId ?? shop.telegramChatId ?? '').trim();
      const quiet = Boolean(options?.quiet);

      const sendDirectTelegram = async (): Promise<{ ok: boolean; error?: string }> => {
        if (!botToken || !chatId) {
          return {
            ok: false,
            error:
              lang === 'my'
                ? 'Telegram Bot Token နှင့် Chat ID ကို ဆိုင်အချက်အလက် (Settings) ထဲတွင် အရင်ထည့်သွင်းပေးပါ။'
                : 'Please configure your Telegram Bot Token and Chat ID in Shop Profile.',
          };
        }
        const directRes = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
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
        const directData = (await directRes.json()) as { ok?: boolean; description?: string };
        if (!directRes.ok || !directData.ok) {
          return { ok: false, error: directData.description || 'Telegram API error.' };
        }
        return { ok: true };
      };

      try {
        const res = await fetch('/api/telegram/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message,
            botToken: botToken || undefined,
            chatId: chatId || undefined,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean; error?: string };
          if (!res.ok || !data.ok) {
            if (!quiet) {
              showToast(
                data.error ||
                  (lang === 'my'
                    ? 'Telegram Bot Token နှင့် Chat ID ကို ဆိုင်အချက်အလက်ထဲတွင် ထည့်သွင်းပေးပါ။'
                    : 'Configure your Telegram Bot Token & Chat ID in Shop Profile.'),
                'error'
              );
            }
            return false;
          }
          if (!quiet) {
            showToast(lang === 'my' ? 'Telegram သို့ ပေးပို့ပြီးပါပြီ။' : 'Sent to Telegram successfully.');
          }
          return true;
        }

        // Static web hosting (e.g. Vercel SPA without Express /api route)
        const direct = await sendDirectTelegram();
        if (!direct.ok) {
          if (!quiet) {
            showToast(direct.error || 'Telegram error', 'error');
          }
          return false;
        }
        if (!quiet) {
          showToast(lang === 'my' ? 'Telegram သို့ ပေးပို့ပြီးပါပြီ။' : 'Sent to Telegram successfully.');
        }
        return true;
      } catch {
        // Retry direct Telegram API if local /api endpoint unreachable on static host
        try {
          if (botToken && chatId) {
            const direct = await sendDirectTelegram();
            if (direct.ok) {
              if (!quiet) {
                showToast(
                  lang === 'my' ? 'Telegram သို့ ပေးပို့ပြီးပါပြီ။' : 'Sent to Telegram successfully.'
                );
              }
              return true;
            }
          }
        } catch {
          // Fall through to error toast
        }
        if (!quiet) {
          showToast(lang === 'my' ? 'Telegram ပေးပို့မှု မအောင်မြင်ပါ။' : 'Telegram network error.', 'error');
        }
        return false;
      }
    },
    [shop.telegramBotToken, shop.telegramChatId, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 3. Sales / POS Checkout (Auto Stock Deduct + Auto Debt + Optional Delivery)
  // ---------------------------------------------------------------------------
  const createSale = useCallback(
    async (payload: {
      customerName: string;
      customerPhone: string;
      paymentMethod: PaymentMethod;
      items: SaleItem[];
      discount: number;
      paidAmount: number;
      note: string;
      createDelivery?: {
        address: string;
        courierName: string;
        deliveryFee: number;
      };
    }): Promise<Sale> => {
      if (!effectivePermissions.usePos) {
        denyPermission();
        throw new Error('PERMISSION_DENIED');
      }
      const uid = activeShopId;
      const saleId = sanitizeId(generateDocId('sale'));
      const voucherNo = generateVoucherNo('INV');
      const today = getTodayISO();
      const boundedItems = payload.items.slice(0, 100);
      const subtotal = boundedItems.reduce((s, it) => s + it.lineTotal, 0);
      const discount = effectivePermissions.giveDiscounts
        ? clampNumber(payload.discount, 0, subtotal)
        : 0;
      const total = Math.max(0, subtotal - discount);
      const totalCost = boundedItems.reduce((s, it) => s + it.costPrice * it.qty, 0);
      const profit = total - totalCost;
      const paidAmount = clampNumber(payload.paidAmount, 0, 1000000000);

      const newSale: Sale = {
        id: saleId,
        ownerId: uid,
        voucherNo,
        date: today,
        customerName: clampString(payload.customerName, 120),
        customerPhone: clampString(payload.customerPhone, 40),
        paymentMethod: payload.paymentMethod,
        items: boundedItems,
        subtotal,
        discount,
        total,
        totalCost,
        profit,
        paidAmount,
        note: clampString(payload.note, 240),
      };

      const remainingDebt =
        payload.paymentMethod === 'credit' || paidAmount < total
          ? Math.max(0, total - paidAmount)
          : 0;

      if (!user || user.provider === 'supabase') {
        const updatedProds: Product[] = [];
        const newLogs: StockLog[] = [];
        products.forEach((prod) => {
          const matched = boundedItems.find((i) => i.productId === prod.id);
          if (!matched) return;
          const nextStock = prod.stock - matched.qty;
          updatedProds.push({ ...prod, stock: nextStock });
          newLogs.push({
            id: sanitizeId(generateDocId('log')),
            ownerId: uid,
            productId: prod.id,
            productName: prod.name,
            type: 'out',
            quantity: matched.qty,
            previousStock: prod.stock,
            newStock: nextStock,
            reason: `Sale ${voucherNo}`,
            date: today,
          });
        });

        let newDebt: Debt | null = null;
        if (remainingDebt > 0) {
          const due = new Date();
          due.setDate(due.getDate() + 14);
          newDebt = {
            id: sanitizeId(generateDocId('debt')),
            ownerId: uid,
            type: 'receivable',
            partyName: newSale.customerName || 'Credit Customer',
            phone: newSale.customerPhone,
            referenceNo: voucherNo,
            totalAmount: total,
            paidAmount: Math.min(paidAmount, total),
            remainingAmount: remainingDebt,
            dueDate: due.toISOString().slice(0, 10),
            status: paidAmount > 0 ? 'partial' : 'pending',
            note: `Auto-created from POS ${voucherNo}`,
          };
        }

        let newDeliv: Delivery | null = null;
        if (payload.createDelivery && payload.createDelivery.address.trim()) {
          newDeliv = {
            id: sanitizeId(generateDocId('deliv')),
            ownerId: uid,
            voucherNo,
            date: today,
            customerName: newSale.customerName || 'Customer',
            phone: newSale.customerPhone,
            address: clampString(payload.createDelivery.address, 240),
            courierName: clampString(payload.createDelivery.courierName, 80, 'Shop Rider'),
            deliveryFee: clampNumber(payload.createDelivery.deliveryFee, 0),
            codAmount:
              remainingDebt > 0
                ? remainingDebt + clampNumber(payload.createDelivery.deliveryFee, 0)
                : 0,
            status: 'pending',
            note: `POS order ${voucherNo}`,
          };
        }

        if (user?.provider === 'supabase') {
          const res = await upsertSupabaseSale(uid, newSale);
          if (!res.ok) {
            showToast(res.error || 'Supabase sale save failed', 'error');
            return newSale;
          }
          const [, , debtResults] = await Promise.all([
            Promise.all(updatedProds.map((p) => upsertSupabaseProduct(uid, p))),
            Promise.all(newLogs.map((l) => upsertSupabaseStockLog(uid, l))),
            newDebt
              ? upsertSupabaseDebt(uid, newDebt)
              : Promise.resolve<{ ok: boolean; error?: string }>({ ok: true }),
            ...(newDeliv ? [upsertSupabaseDelivery(uid, newDeliv)] : []),
          ]);
          if (newDebt && !debtResults.ok) {
            showToast(
              debtResults.error ||
                (lang === 'my'
                  ? 'အကြွေးစာရင်း Auto ထည့်သွင်းမှု မအောင်မြင်ပါ။'
                  : 'Failed to save auto-created debt record.'),
              'error'
            );
          }
        }

        setSales((prev) => [newSale, ...prev]);
        if (updatedProds.length > 0) {
          const map = new Map(updatedProds.map((p) => [p.id, p]));
          setProducts((prev) => prev.map((p) => map.get(p.id) || p));
        }
        if (newLogs.length > 0) setStockLogs((prev) => [...newLogs, ...prev]);
        if (newDebt) setDebts((prev) => [newDebt!, ...prev]);
        if (newDeliv) setDeliveries((prev) => [newDeliv!, ...prev]);

        if (
          shop.telegramEnabled &&
          ((shop.telegramBotToken && shop.telegramChatId) || integrations.telegramConfigured)
        ) {
          void sendTelegramMessage(buildTelegramReceiptMessage(shop, newSale), { quiet: true });
        }

        showToast(
          lang === 'my' ? `ဘောင်ချာ ${voucherNo} အောင်မြင်စွာ ဖွင့်ပြီးပါပြီ။` : `Sale ${voucherNo} completed.`
        );
        return newSale;
      }

      // Cloud Mode Atomic Batch Write
      const path = `shops/${uid}/sales/${saleId}`;
      const fbOwnerUid = getShopOwnerUid(uid);
      try {
        await ensureShopDoc(uid, user.displayName);
        const batch = writeBatch(db);
        const { id: _ignoreId, ...saleBody } = newSale;

        batch.set(doc(db, 'shops', uid, 'sales', saleId), {
          ...saleBody,
          ownerId: fbOwnerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const item of boundedItems) {
          const existingProd = products.find((p) => p.id === item.productId);
          if (existingProd) {
            const nextStock = existingProd.stock - item.qty;
            batch.update(doc(db, 'shops', uid, 'products', sanitizeId(existingProd.id)), {
              stock: nextStock,
              updatedAt: serverTimestamp(),
            });
            const logId = sanitizeId(generateDocId('log'));
            batch.set(doc(db, 'shops', uid, 'stockLogs', logId), {
              ownerId: fbOwnerUid,
              productId: sanitizeId(existingProd.id),
              productName: clampString(existingProd.name, 140),
              type: 'out',
              quantity: item.qty,
              previousStock: existingProd.stock,
              newStock: nextStock,
              reason: clampString(`Sale ${voucherNo}`, 200),
              date: today,
              createdAt: serverTimestamp(),
            });
          }
        }

        if (remainingDebt > 0) {
          const due = new Date();
          due.setDate(due.getDate() + 14);
          const debtId = sanitizeId(generateDocId('debt'));
          batch.set(doc(db, 'shops', uid, 'debts', debtId), {
            ownerId: fbOwnerUid,
            type: 'receivable',
            partyName: clampString(newSale.customerName || 'Credit Customer', 120),
            phone: clampString(newSale.customerPhone, 40),
            referenceNo: voucherNo,
            totalAmount: total,
            paidAmount: Math.min(paidAmount, total),
            remainingAmount: remainingDebt,
            dueDate: sanitizeDate(due.toISOString().slice(0, 10)),
            status: paidAmount > 0 ? 'partial' : 'pending',
            note: clampString(`Auto-created from POS ${voucherNo}`, 240),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (payload.createDelivery && payload.createDelivery.address.trim()) {
          const delivId = sanitizeId(generateDocId('deliv'));
          batch.set(doc(db, 'shops', uid, 'deliveries', delivId), {
            ownerId: fbOwnerUid,
            voucherNo,
            date: today,
            customerName: clampString(newSale.customerName || 'Customer', 120),
            phone: clampString(newSale.customerPhone, 40),
            address: clampString(payload.createDelivery.address, 240),
            courierName: clampString(payload.createDelivery.courierName, 80, 'Shop Rider'),
            deliveryFee: clampNumber(payload.createDelivery.deliveryFee, 0),
            codAmount:
              remainingDebt > 0
                ? remainingDebt + clampNumber(payload.createDelivery.deliveryFee, 0)
                : 0,
            status: 'pending',
            note: clampString(`POS order ${voucherNo}`, 240),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        if (
          shop.telegramEnabled &&
          ((shop.telegramBotToken && shop.telegramChatId) || integrations.telegramConfigured)
        ) {
          void sendTelegramMessage(buildTelegramReceiptMessage(shop, newSale), { quiet: true });
        }
        showToast(
          lang === 'my' ? `ဘောင်ချာ ${voucherNo} Cloud တွင် သိမ်းပြီးပါပြီ။` : `Sale ${voucherNo} saved to Cloud.`
        );
        return newSale;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeShopId, products, shop, integrations.telegramConfigured, sendTelegramMessage, ensureShopDoc, effectivePermissions.usePos, effectivePermissions.giveDiscounts, denyPermission, lang, showToast]
  );

  const updateSale = useCallback(
    async (
      id: string,
      payload: {
        voucherNo: string;
        date: string;
        customerName: string;
        customerPhone: string;
        paymentMethod: PaymentMethod;
        items: SaleItem[];
        discount: number;
        paidAmount: number;
        note: string;
      }
    ) => {
      if (!effectivePermissions.editOrDeleteSales) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const boundedItems = payload.items.slice(0, 100);
      if (boundedItems.length === 0) return;
      const subtotal = boundedItems.reduce((s, it) => s + it.lineTotal, 0);
      const discount = effectivePermissions.giveDiscounts
        ? clampNumber(payload.discount, 0, subtotal)
        : 0;
      const total = Math.max(0, subtotal - discount);
      const totalCost = boundedItems.reduce((s, it) => s + it.costPrice * it.qty, 0);
      const profit = total - totalCost;
      const paidAmount = clampNumber(payload.paidAmount, 0, 1000000000);
      const data = {
        voucherNo: clampString(payload.voucherNo, 48, 'INV'),
        date: sanitizeDate(payload.date),
        customerName: clampString(payload.customerName, 120),
        customerPhone: clampString(payload.customerPhone, 40),
        paymentMethod: payload.paymentMethod,
        items: boundedItems,
        subtotal,
        discount,
        total,
        totalCost,
        profit,
        paidAmount,
        note: clampString(payload.note, 240),
      };

      const existingSale = sales.find((s) => s.id === id);
      const remainingDebt =
        data.paymentMethod === 'credit' || paidAmount < total
          ? Math.max(0, total - paidAmount)
          : 0;
      const linkedDebt = debts.find(
        (d) =>
          d.type === 'receivable' &&
          (d.referenceNo === existingSale?.voucherNo || d.referenceNo === data.voucherNo)
      );
      let syncedDebt: Debt | null = null;
      if (remainingDebt > 0 || linkedDebt) {
        const nextDebtPaid = Math.min(paidAmount, total);
        const nextDebtStatus: Debt['status'] =
          remainingDebt === 0 ? 'settled' : nextDebtPaid > 0 ? 'partial' : 'pending';
        if (linkedDebt) {
          syncedDebt = {
            ...linkedDebt,
            partyName: data.customerName || linkedDebt.partyName || 'Credit Customer',
            phone: data.customerPhone || linkedDebt.phone,
            referenceNo: data.voucherNo,
            totalAmount: total,
            paidAmount: nextDebtPaid,
            remainingAmount: remainingDebt,
            status: nextDebtStatus,
          };
        } else if (remainingDebt > 0) {
          const due = new Date();
          due.setDate(due.getDate() + 14);
          syncedDebt = {
            id: sanitizeId(generateDocId('debt')),
            ownerId: uid,
            type: 'receivable',
            partyName: data.customerName || 'Credit Customer',
            phone: data.customerPhone,
            referenceNo: data.voucherNo,
            totalAmount: total,
            paidAmount: nextDebtPaid,
            remainingAmount: remainingDebt,
            dueDate: due.toISOString().slice(0, 10),
            status: nextDebtStatus,
            note: `Auto-created from POS ${data.voucherNo}`,
          };
        }
      }

      if (!user) {
        setSales((prev) => prev.map((s) => (s.id === id ? { ...s, ...data } : s)));
        if (syncedDebt) {
          const targetDebt = syncedDebt;
          setDebts((prev) => {
            const exists = prev.some((d) => d.id === targetDebt.id);
            return exists
              ? prev.map((d) => (d.id === targetDebt.id ? targetDebt : d))
              : [targetDebt, ...prev];
          });
        }
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Sale updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabaseSale(uid, { id, ownerId: uid, ...data });
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setSales((prev) => prev.map((s) => (s.id === id ? { ...s, ...data } : s)));
        if (syncedDebt) {
          const targetDebt = syncedDebt;
          const debtRes = await upsertSupabaseDebt(uid, targetDebt);
          if (!debtRes.ok) {
            showToast(debtRes.error || 'Failed to sync linked debt record', 'error');
          } else {
            setDebts((prev) => {
              const exists = prev.some((d) => d.id === targetDebt.id);
              return exists
                ? prev.map((d) => (d.id === targetDebt.id ? targetDebt : d))
                : [targetDebt, ...prev];
            });
          }
        }
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Sale updated.');
        return;
      }

      const path = `shops/${uid}/sales/${id}`;
      const fbOwnerUid = getShopOwnerUid(uid);
      try {
        await updateDoc(doc(db, 'shops', uid, 'sales', sanitizeId(id)), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        if (syncedDebt) {
          const debtDocId = sanitizeId(syncedDebt.id);
          if (linkedDebt) {
            await updateDoc(doc(db, 'shops', uid, 'debts', debtDocId), {
              partyName: clampString(syncedDebt.partyName, 120, 'Credit Customer'),
              phone: clampString(syncedDebt.phone, 40),
              referenceNo: clampString(syncedDebt.referenceNo, 48),
              totalAmount: syncedDebt.totalAmount,
              paidAmount: syncedDebt.paidAmount,
              remainingAmount: syncedDebt.remainingAmount,
              status: syncedDebt.status,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'shops', uid, 'debts', debtDocId), {
              ownerId: fbOwnerUid,
              type: syncedDebt.type,
              partyName: clampString(syncedDebt.partyName, 120, 'Credit Customer'),
              phone: clampString(syncedDebt.phone, 40),
              referenceNo: clampString(syncedDebt.referenceNo, 48),
              totalAmount: syncedDebt.totalAmount,
              paidAmount: syncedDebt.paidAmount,
              remainingAmount: syncedDebt.remainingAmount,
              dueDate: sanitizeDate(syncedDebt.dueDate),
              status: syncedDebt.status,
              note: clampString(syncedDebt.note, 240),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Sale updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [
      user,
      activeShopId,
      sales,
      debts,
      effectivePermissions.editOrDeleteSales,
      effectivePermissions.giveDiscounts,
      denyPermission,
      lang,
      showToast,
    ]
  );

  const deleteSale = useCallback(
    async (id: string) => {
      if (!effectivePermissions.editOrDeleteSales) {
        denyPermission();
        return;
      }
      if (!user) {
        setSales((prev) => prev.filter((s) => s.id !== id));
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Sale deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseSale(id, activeShopId);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setSales((prev) => prev.filter((s) => s.id !== id));
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Sale deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/sales/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'sales', sanitizeId(id)));
        showToast(lang === 'my' ? 'အရောင်းမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Sale deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.editOrDeleteSales, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 4. Purchases (Auto Stock Replenishment + Cost Update + Optional Payable Debt)
  // ---------------------------------------------------------------------------
  const createPurchase = useCallback(
    async (payload: {
      supplierName: string;
      date: string;
      items: PurchaseItem[];
      paidAmount: number;
      status: 'paid' | 'credit';
      note: string;
      purchaseMode?: 'retail' | 'wholesale';
    }) => {
      if (!effectivePermissions.viewPurchases) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const purId = sanitizeId(generateDocId('pur'));
      const boundedItems: PurchaseItem[] = payload.items.slice(0, 100).map((it) => {
        const clean: PurchaseItem = {
          productId: sanitizeId(String(it.productId || '')),
          sku: clampString(it.sku, 64),
          name: clampString(it.name, 140),
          qty: clampNumber(it.qty, 1, 10000000),
          costPrice: clampNumber(it.costPrice, 0, 1000000000),
          lineTotal: clampNumber(it.lineTotal, 0, 1000000000),
        };
        if (it.purchaseMode === 'wholesale' || it.purchaseMode === 'retail') {
          clean.purchaseMode = it.purchaseMode;
        }
        if (typeof it.packCount === 'number' && Number.isFinite(it.packCount) && it.packCount > 0) {
          clean.packCount = clampNumber(it.packCount, 1, 1000000);
        }
        if (
          typeof it.unitsPerPack === 'number' &&
          Number.isFinite(it.unitsPerPack) &&
          it.unitsPerPack > 0
        ) {
          clean.unitsPerPack = clampNumber(it.unitsPerPack, 1, 1000000);
        }
        if (typeof it.packCost === 'number' && Number.isFinite(it.packCost) && it.packCost >= 0) {
          clean.packCost = clampNumber(it.packCost, 0, 1000000000);
        }
        if (
          typeof it.wholesaleDiscount === 'number' &&
          Number.isFinite(it.wholesaleDiscount) &&
          it.wholesaleDiscount > 0
        ) {
          clean.wholesaleDiscount = clampNumber(it.wholesaleDiscount, 0, 1000000000);
        }
        const cleanExp = sanitizeOptionalDate(it.expiryDate);
        if (cleanExp) {
          clean.expiryDate = cleanExp;
        }
        return clean;
      });
      const isWholesale =
        payload.purchaseMode === 'wholesale' ||
        boundedItems.some((it) => it.purchaseMode === 'wholesale' || (it.packCount ?? 0) > 0);
      const refNo = generateVoucherNo(isWholesale ? 'PO-W' : 'PO');
      const date = sanitizeDate(payload.date);
      const totalAmount = boundedItems.reduce((s, it) => s + it.lineTotal, 0);
      const paidAmount =
        payload.status === 'paid' ? totalAmount : clampNumber(payload.paidAmount, 0, totalAmount);
      const remaining = Math.max(0, totalAmount - paidAmount);

      const newPurchase: Purchase = {
        id: purId,
        ownerId: uid,
        refNo,
        date,
        supplierName: clampString(payload.supplierName, 120, 'Supplier'),
        items: boundedItems,
        totalAmount,
        paidAmount,
        status: remaining > 0 ? 'credit' : 'paid',
        note: clampString(payload.note, 240),
      };

      if (!user || user.provider === 'supabase') {
        const updatedProds: Product[] = [];
        const newLogs: StockLog[] = [];
        const qtyByProd = new Map<string, { qty: number; lastCost: number; expiryDate: string }>();
        boundedItems.forEach((it) => {
          const cur = qtyByProd.get(it.productId);
          qtyByProd.set(it.productId, {
            qty: (cur?.qty || 0) + it.qty,
            lastCost: it.costPrice,
            expiryDate: sanitizeOptionalDate(it.expiryDate) || cur?.expiryDate || '',
          });
        });
        products.forEach((prod) => {
          const matched = qtyByProd.get(prod.id);
          if (!matched) return;
          const nextStock = prod.stock + matched.qty;
          const nextCost = matched.lastCost;
          const nextSell = Math.round(nextCost * (1 + prod.marginPercent / 100));
          updatedProds.push({
            ...prod,
            stock: nextStock,
            costPrice: nextCost,
            sellPrice: nextSell,
            purchaseDate: date,
            expiryDate: matched.expiryDate || sanitizeOptionalDate(prod.expiryDate),
          });
          newLogs.push({
            id: sanitizeId(generateDocId('log')),
            ownerId: uid,
            productId: prod.id,
            productName: prod.name,
            type: 'in',
            quantity: matched.qty,
            previousStock: prod.stock,
            newStock: nextStock,
            reason: `${isWholesale ? 'Wholesale Purchase' : 'Purchase'} ${refNo}`,
            date,
          });
        });

        let newDebt: Debt | null = null;
        if (remaining > 0) {
          const due = new Date();
          due.setDate(due.getDate() + 14);
          newDebt = {
            id: sanitizeId(generateDocId('debt')),
            ownerId: uid,
            type: 'payable',
            partyName: newPurchase.supplierName,
            phone: '',
            referenceNo: refNo,
            totalAmount,
            paidAmount,
            remainingAmount: remaining,
            dueDate: due.toISOString().slice(0, 10),
            status: paidAmount > 0 ? 'partial' : 'pending',
            note: `Supplier credit from ${refNo}`,
          };
        }

        if (user?.provider === 'supabase') {
          const res = await upsertSupabasePurchase(uid, newPurchase);
          if (!res.ok) {
            showToast(res.error || 'Supabase purchase save failed', 'error');
            return;
          }
          await Promise.all([
            ...updatedProds.map((p) => upsertSupabaseProduct(uid, p)),
            ...newLogs.map((l) => upsertSupabaseStockLog(uid, l)),
            ...(newDebt ? [upsertSupabaseDebt(uid, newDebt)] : []),
          ]);
        }

        setPurchases((prev) => [newPurchase, ...prev]);
        if (updatedProds.length > 0) {
          const map = new Map(updatedProds.map((p) => [p.id, p]));
          setProducts((prev) => prev.map((p) => map.get(p.id) || p));
        }
        if (newLogs.length > 0) setStockLogs((prev) => [...newLogs, ...prev]);
        if (newDebt) setDebts((prev) => [newDebt!, ...prev]);
        showToast(lang === 'my' ? 'အဝယ်စာရင်းနှင့် Stock ပေါင်းထည့်ပြီးပါပြီ။' : 'Purchase recorded & restocked.');
        return;
      }

      const path = `shops/${uid}/purchases/${purId}`;
      const fbOwnerUid = getShopOwnerUid(uid);
      try {
        await ensureShopDoc(uid, user.displayName);
        const batch = writeBatch(db);
        const { id: _id, ...purBody } = newPurchase;
        batch.set(doc(db, 'shops', uid, 'purchases', purId), {
          ...purBody,
          ownerId: fbOwnerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const item of boundedItems) {
          const existingProd = products.find((p) => p.id === item.productId);
          if (existingProd) {
            const nextStock = existingProd.stock + item.qty;
            const nextCost = clampNumber(item.costPrice, 0, 1000000000);
            const nextSell = Math.round(nextCost * (1 + existingProd.marginPercent / 100));
            const nextExp = sanitizeOptionalDate(item.expiryDate);
            batch.update(doc(db, 'shops', uid, 'products', sanitizeId(existingProd.id)), {
              stock: nextStock,
              costPrice: nextCost,
              sellPrice: nextSell,
              purchaseDate: date,
              ...(nextExp ? { expiryDate: nextExp } : {}),
              updatedAt: serverTimestamp(),
            });
            const logId = sanitizeId(generateDocId('log'));
            batch.set(doc(db, 'shops', uid, 'stockLogs', logId), {
              ownerId: fbOwnerUid,
              productId: sanitizeId(existingProd.id),
              productName: clampString(existingProd.name, 140),
              type: 'in',
              quantity: item.qty,
              previousStock: existingProd.stock,
              newStock: nextStock,
              reason: clampString(`${isWholesale ? 'Wholesale Purchase' : 'Purchase'} ${refNo}`, 200),
              date,
              createdAt: serverTimestamp(),
            });
          }
        }

        if (remaining > 0) {
          const due = new Date();
          due.setDate(due.getDate() + 14);
          const debtId = sanitizeId(generateDocId('debt'));
          batch.set(doc(db, 'shops', uid, 'debts', debtId), {
            ownerId: fbOwnerUid,
            type: 'payable',
            partyName: newPurchase.supplierName,
            phone: '',
            referenceNo: refNo,
            totalAmount,
            paidAmount,
            remainingAmount: remaining,
            dueDate: sanitizeDate(due.toISOString().slice(0, 10)),
            status: paidAmount > 0 ? 'partial' : 'pending',
            note: clampString(`Supplier credit from ${refNo}`, 240),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        await batch.commit();
        showToast(lang === 'my' ? 'အဝယ်စာရင်းနှင့် Stock ပေါင်းထည့်ပြီးပါပြီ။' : 'Purchase recorded & restocked.');
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeShopId, products, ensureShopDoc, effectivePermissions.viewPurchases, denyPermission, lang, showToast]
  );

  const updatePurchase = useCallback(
    async (
      id: string,
      payload: {
        refNo: string;
        date: string;
        supplierName: string;
        items: PurchaseItem[];
        paidAmount: number;
        status: 'paid' | 'credit';
        note: string;
      }
    ) => {
      if (!effectivePermissions.viewPurchases) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const boundedItems: PurchaseItem[] = payload.items.slice(0, 100).map((it) => {
        const clean: PurchaseItem = {
          productId: sanitizeId(String(it.productId || '')),
          sku: clampString(it.sku, 64),
          name: clampString(it.name, 140),
          qty: clampNumber(it.qty, 1, 10000000),
          costPrice: clampNumber(it.costPrice, 0, 1000000000),
          lineTotal: clampNumber(it.lineTotal, 0, 1000000000),
        };
        if (it.purchaseMode === 'wholesale' || it.purchaseMode === 'retail') {
          clean.purchaseMode = it.purchaseMode;
        }
        if (typeof it.packCount === 'number' && Number.isFinite(it.packCount) && it.packCount > 0) {
          clean.packCount = clampNumber(it.packCount, 1, 1000000);
        }
        if (
          typeof it.unitsPerPack === 'number' &&
          Number.isFinite(it.unitsPerPack) &&
          it.unitsPerPack > 0
        ) {
          clean.unitsPerPack = clampNumber(it.unitsPerPack, 1, 1000000);
        }
        if (typeof it.packCost === 'number' && Number.isFinite(it.packCost) && it.packCost >= 0) {
          clean.packCost = clampNumber(it.packCost, 0, 1000000000);
        }
        if (
          typeof it.wholesaleDiscount === 'number' &&
          Number.isFinite(it.wholesaleDiscount) &&
          it.wholesaleDiscount > 0
        ) {
          clean.wholesaleDiscount = clampNumber(it.wholesaleDiscount, 0, 1000000000);
        }
        const cleanExp = sanitizeOptionalDate(it.expiryDate);
        if (cleanExp) {
          clean.expiryDate = cleanExp;
        }
        return clean;
      });
      if (boundedItems.length === 0) return;
      const totalAmount = boundedItems.reduce((s, it) => s + it.lineTotal, 0);
      const paidAmount =
        payload.status === 'paid' ? totalAmount : clampNumber(payload.paidAmount, 0, totalAmount);
      const data = {
        refNo: clampString(payload.refNo, 48, 'PO'),
        date: sanitizeDate(payload.date),
        supplierName: clampString(payload.supplierName, 120, 'Supplier'),
        items: boundedItems,
        totalAmount,
        paidAmount,
        status: (paidAmount >= totalAmount ? 'paid' : payload.status) as 'paid' | 'credit',
        note: clampString(payload.note, 240),
      };

      if (!user) {
        setPurchases((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Purchase updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabasePurchase(uid, { id, ownerId: uid, ...data });
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setPurchases((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Purchase updated.');
        return;
      }

      const path = `shops/${uid}/purchases/${id}`;
      try {
        await updateDoc(doc(db, 'shops', uid, 'purchases', sanitizeId(id)), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Purchase updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, effectivePermissions.viewPurchases, denyPermission, lang, showToast]
  );

  const deletePurchase = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteRecords) {
        denyPermission();
        return;
      }
      if (!user) {
        setPurchases((prev) => prev.filter((p) => p.id !== id));
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Purchase deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabasePurchase(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setPurchases((prev) => prev.filter((p) => p.id !== id));
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Purchase deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/purchases/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'purchases', sanitizeId(id)));
        showToast(lang === 'my' ? 'အဝယ်မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Purchase deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.deleteRecords, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 5. Stock Adjustment & Stock Logs Edit/Delete
  // ---------------------------------------------------------------------------
  const adjustProductStock = useCallback(
    async (payload: {
      productId: string;
      type: 'in' | 'out' | 'adjust';
      quantity: number;
      reason: string;
    }) => {
      if (!effectivePermissions.adjustStock) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const prod = products.find((p) => p.id === payload.productId);
      if (!prod) return;

      const qty = Number(payload.quantity) || 0;
      let nextStock = prod.stock;
      if (payload.type === 'in') nextStock = prod.stock + Math.abs(qty);
      else if (payload.type === 'out') nextStock = prod.stock - Math.abs(qty);
      else nextStock = qty;

      const today = getTodayISO();
      const logId = sanitizeId(generateDocId('log'));
      const logEntry: StockLog = {
        id: logId,
        ownerId: uid,
        productId: sanitizeId(prod.id),
        productName: clampString(prod.name, 140),
        type: payload.type,
        quantity: payload.type === 'adjust' ? nextStock - prod.stock : Math.abs(qty),
        previousStock: prod.stock,
        newStock: nextStock,
        reason: clampString(payload.reason, 200, 'Manual adjustment'),
        date: today,
      };

      if (!user) {
        setProducts((prev) => prev.map((p) => (p.id === prod.id ? { ...p, stock: nextStock } : p)));
        setStockLogs((prev) => [logEntry, ...prev]);
        showToast(lang === 'my' ? 'ကုန်လက်ကျန် ပြင်ဆင်ပြီးပါပြီ။' : 'Stock updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const resProd = await upsertSupabaseProduct(uid, { ...prod, stock: nextStock });
        if (!resProd.ok) {
          showToast(resProd.error || 'Supabase stock update failed', 'error');
          return;
        }
        await upsertSupabaseStockLog(uid, logEntry);
        setProducts((prev) => prev.map((p) => (p.id === prod.id ? { ...p, stock: nextStock } : p)));
        setStockLogs((prev) => [logEntry, ...prev]);
        showToast(lang === 'my' ? 'ကုန်လက်ကျန် ပြင်ဆင်ပြီးပါပြီ။' : 'Stock updated.');
        return;
      }

      const path = `shops/${uid}/products/${prod.id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        const batch = writeBatch(db);
        batch.update(doc(db, 'shops', uid, 'products', sanitizeId(prod.id)), {
          stock: nextStock,
          updatedAt: serverTimestamp(),
        });
        const { id: _id, ...logBody } = logEntry;
        batch.set(doc(db, 'shops', uid, 'stockLogs', logId), {
          ...logBody,
          ownerId: getShopOwnerUid(uid),
          createdAt: serverTimestamp(),
        });
        await batch.commit();
        showToast(lang === 'my' ? 'ကုန်လက်ကျန် ပြင်ဆင်ပြီးပါပြီ။' : 'Stock updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, products, ensureShopDoc, effectivePermissions.adjustStock, denyPermission, lang, showToast]
  );

  const updateStockLog = useCallback(
    async (
      id: string,
      payload: {
        productName: string;
        type: 'in' | 'out' | 'adjust';
        quantity: number;
        previousStock: number;
        newStock: number;
        reason: string;
        date: string;
      }
    ) => {
      if (!effectivePermissions.adjustStock) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const data = {
        productName: clampString(payload.productName, 140, 'Product'),
        type: payload.type,
        quantity: Number.isFinite(Number(payload.quantity)) ? Number(payload.quantity) : 0,
        previousStock: Number.isFinite(Number(payload.previousStock)) ? Number(payload.previousStock) : 0,
        newStock: Number.isFinite(Number(payload.newStock)) ? Number(payload.newStock) : 0,
        reason: clampString(payload.reason, 200, 'Adjustment'),
        date: sanitizeDate(payload.date),
      };

      if (!user) {
        setStockLogs((prev) => prev.map((l) => (l.id === id ? { ...l, ...data } : l)));
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Stock log updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const existing = stockLogs.find((l) => l.id === id);
        const res = await upsertSupabaseStockLog(uid, {
          id,
          ownerId: uid,
          productId: existing?.productId || '',
          ...data,
        });
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setStockLogs((prev) => prev.map((l) => (l.id === id ? { ...l, ...data } : l)));
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Stock log updated.');
        return;
      }

      const path = `shops/${uid}/stockLogs/${id}`;
      try {
        await updateDoc(doc(db, 'shops', uid, 'stockLogs', sanitizeId(id)), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Stock log updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, stockLogs, effectivePermissions.adjustStock, denyPermission, lang, showToast]
  );

  const deleteStockLog = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteRecords) {
        denyPermission();
        return;
      }
      if (!user) {
        setStockLogs((prev) => prev.filter((l) => l.id !== id));
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Stock log deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseStockLog(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setStockLogs((prev) => prev.filter((l) => l.id !== id));
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Stock log deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/stockLogs/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'stockLogs', sanitizeId(id)));
        showToast(lang === 'my' ? 'Stock မှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Stock log deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.deleteRecords, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 6. Debts Ledger
  // ---------------------------------------------------------------------------
  const createDebt = useCallback(
    async (
      payload: Omit<
        Debt,
        'id' | 'ownerId' | 'remainingAmount' | 'status' | 'createdAt' | 'updatedAt'
      >
    ) => {
      if (!effectivePermissions.manageDebtsAndExpenses) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const id = sanitizeId(generateDocId('debt'));
      const totalAmount = clampNumber(payload.totalAmount, 0);
      const paidAmount = clampNumber(payload.paidAmount, 0, totalAmount);
      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const status: Debt['status'] =
        remainingAmount === 0 ? 'settled' : paidAmount > 0 ? 'partial' : 'pending';

      const record: Debt = {
        id,
        ownerId: uid,
        type: payload.type,
        partyName: clampString(payload.partyName, 120, 'Party'),
        phone: clampString(payload.phone, 40),
        referenceNo: clampString(payload.referenceNo, 48),
        totalAmount,
        paidAmount,
        remainingAmount,
        dueDate: sanitizeDate(payload.dueDate),
        status,
        note: clampString(payload.note, 240),
      };

      if (!user) {
        setDebts((prev) => [record, ...prev]);
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Debt record added.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabaseDebt(uid, record);
        if (!res.ok) {
          showToast(res.error || 'Supabase save failed', 'error');
          return;
        }
        setDebts((prev) => [record, ...prev]);
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Debt record added.');
        return;
      }

      const path = `shops/${uid}/debts/${id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        const { id: _id, ...body } = record;
        await setDoc(doc(db, 'shops', uid, 'debts', id), {
          ...body,
          ownerId: getShopOwnerUid(uid),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Debt record added.');
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeShopId, ensureShopDoc, effectivePermissions.manageDebtsAndExpenses, denyPermission, lang, showToast]
  );

  const updateDebt = useCallback(
    async (
      id: string,
      payload: {
        type: 'receivable' | 'payable';
        partyName: string;
        phone: string;
        referenceNo: string;
        totalAmount: number;
        paidAmount: number;
        dueDate: string;
        note: string;
      }
    ) => {
      if (!effectivePermissions.manageDebtsAndExpenses) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const totalAmount = clampNumber(payload.totalAmount, 0);
      const paidAmount = clampNumber(payload.paidAmount, 0, totalAmount);
      const remainingAmount = Math.max(0, totalAmount - paidAmount);
      const status: Debt['status'] =
        remainingAmount === 0 ? 'settled' : paidAmount > 0 ? 'partial' : 'pending';
      const data = {
        type: payload.type,
        partyName: clampString(payload.partyName, 120, 'Party'),
        phone: clampString(payload.phone, 40),
        referenceNo: clampString(payload.referenceNo, 48),
        totalAmount,
        paidAmount,
        remainingAmount,
        dueDate: sanitizeDate(payload.dueDate),
        status,
        note: clampString(payload.note, 240),
      };

      const matchedSales =
        data.type === 'receivable' && data.referenceNo
          ? sales.filter((s) => s.voucherNo === data.referenceNo)
          : [];
      const updatedLinkedSales = matchedSales.map((s) => ({
        ...s,
        paidAmount: status === 'settled' ? s.total : Math.min(s.total, paidAmount),
      }));

      if (!user) {
        setDebts((prev) => prev.map((d) => (d.id === id ? { ...d, ...data } : d)));
        if (updatedLinkedSales.length > 0) {
          const map = new Map(updatedLinkedSales.map((s) => [s.id, s]));
          setSales((prev) => prev.map((s) => map.get(s.id) || s));
        }
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ပြင်ဆင်ပြီးပါပြီ။' : 'Debt record updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabaseDebt(uid, { id, ownerId: uid, ...data });
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setDebts((prev) => prev.map((d) => (d.id === id ? { ...d, ...data } : d)));
        if (updatedLinkedSales.length > 0) {
          await Promise.all(updatedLinkedSales.map((s) => upsertSupabaseSale(uid, s)));
          const map = new Map(updatedLinkedSales.map((s) => [s.id, s]));
          setSales((prev) => prev.map((s) => map.get(s.id) || s));
        }
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ပြင်ဆင်ပြီးပါပြီ။' : 'Debt record updated.');
        return;
      }

      const path = `shops/${uid}/debts/${id}`;
      try {
        await updateDoc(doc(db, 'shops', uid, 'debts', sanitizeId(id)), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        for (const s of updatedLinkedSales) {
          await updateDoc(doc(db, 'shops', uid, 'sales', sanitizeId(s.id)), {
            paidAmount: s.paidAmount,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast(lang === 'my' ? 'အကြွေးစာရင်း ပြင်ဆင်ပြီးပါပြီ။' : 'Debt record updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [
      user,
      activeShopId,
      sales,
      effectivePermissions.manageDebtsAndExpenses,
      denyPermission,
      lang,
      showToast,
    ]
  );

  const recordDebtPayment = useCallback(
    async (debtId: string, payAmount: number) => {
      if (!effectivePermissions.manageDebtsAndExpenses) {
        denyPermission();
        return;
      }
      const debt = debts.find((d) => d.id === debtId);
      if (!debt || debt.status === 'settled') return;

      const added = clampNumber(payAmount, 0, debt.remainingAmount);
      if (added <= 0) return;

      const nextPaid = debt.paidAmount + added;
      const nextRemaining = Math.max(0, debt.totalAmount - nextPaid);
      const nextStatus: Debt['status'] = nextRemaining === 0 ? 'settled' : 'partial';

      const matchedSales =
        debt.type === 'receivable' && debt.referenceNo
          ? sales.filter((s) => s.voucherNo === debt.referenceNo)
          : [];
      const updatedLinkedSales = matchedSales.map((s) => ({
        ...s,
        paidAmount: nextStatus === 'settled' ? s.total : Math.min(s.total, nextPaid),
      }));

      if (!user) {
        setDebts((prev) =>
          prev.map((d) =>
            d.id === debtId
              ? {
                  ...d,
                  paidAmount: nextPaid,
                  remainingAmount: nextRemaining,
                  status: nextStatus,
                }
              : d
          )
        );
        if (updatedLinkedSales.length > 0) {
          const map = new Map(updatedLinkedSales.map((s) => [s.id, s]));
          setSales((prev) => prev.map((s) => map.get(s.id) || s));
        }
        showToast(lang === 'my' ? 'အကြွေးဆပ်ငွေ မှတ်တမ်းတင်ပြီးပါပြီ။' : 'Payment recorded.');
        return;
      }
      if (user.provider === 'supabase') {
        const nextDebt: Debt = {
          ...debt,
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          status: nextStatus,
        };
        const res = await upsertSupabaseDebt(activeShopId, nextDebt);
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setDebts((prev) => prev.map((d) => (d.id === debtId ? nextDebt : d)));
        if (updatedLinkedSales.length > 0) {
          await Promise.all(updatedLinkedSales.map((s) => upsertSupabaseSale(activeShopId, s)));
          const map = new Map(updatedLinkedSales.map((s) => [s.id, s]));
          setSales((prev) => prev.map((s) => map.get(s.id) || s));
        }
        showToast(lang === 'my' ? 'အကြွေးဆပ်ငွေ မှတ်တမ်းတင်ပြီးပါပြီ။' : 'Payment recorded.');
        return;
      }

      const path = `shops/${activeShopId}/debts/${debtId}`;
      try {
        await updateDoc(doc(db, 'shops', activeShopId, 'debts', sanitizeId(debtId)), {
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
        for (const s of updatedLinkedSales) {
          await updateDoc(doc(db, 'shops', activeShopId, 'sales', sanitizeId(s.id)), {
            paidAmount: s.paidAmount,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        showToast(lang === 'my' ? 'အကြွေးဆပ်ငွေ မှတ်တမ်းတင်ပြီးပါပြီ။' : 'Payment recorded.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [
      user,
      activeShopId,
      debts,
      sales,
      effectivePermissions.manageDebtsAndExpenses,
      denyPermission,
      lang,
      showToast,
    ]
  );

  const deleteDebt = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteRecords) {
        denyPermission();
        return;
      }
      if (!user) {
        setDebts((prev) => prev.filter((d) => d.id !== id));
        showToast(lang === 'my' ? 'အကြွေးမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Debt record deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseDebt(id, activeShopId);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setDebts((prev) => prev.filter((d) => d.id !== id));
        showToast(lang === 'my' ? 'အကြွေးမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Debt record deleted.', 'info');
        return;
      }
      try {
        const docId = sanitizeId(id);
        await deleteDoc(doc(db, 'shops', activeShopId, 'debts', docId));
        if (docId !== id) {
          await deleteDoc(doc(db, 'shops', activeShopId, 'debts', id)).catch(() => {});
        }
        setDebts((prev) => prev.filter((d) => d.id !== id));
        showToast(lang === 'my' ? 'အကြွေးမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Debt record deleted.', 'info');
      } catch (error) {
        console.error('Failed to delete debt record:', error);
        showToast(
          lang === 'my'
            ? 'အကြွေးမှတ်တမ်း ဖျက်၍မရပါ။ ခွင့်ပြုချက် သို့မဟုတ် အင်တာနက် စစ်ဆေးပါ။'
            : 'Could not delete debt record. Please check permissions or connection.',
          'error'
        );
      }
    },
    [user, activeShopId, effectivePermissions.deleteRecords, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 7. Expenses CRUD
  // ---------------------------------------------------------------------------
  const saveExpense = useCallback(
    async (
      payload: Omit<Expense, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!effectivePermissions.manageDebtsAndExpenses) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const id = sanitizeId(existingId || generateDocId('exp'));
      const data = {
        date: sanitizeDate(payload.date),
        category: clampString(payload.category, 64, 'General'),
        title: clampString(payload.title, 140, 'Expense'),
        amount: clampNumber(payload.amount, 0),
        note: clampString(payload.note, 240),
      };

      if (!user) {
        setExpenses((prev) => {
          if (existingId) {
            return prev.map((e) => (e.id === existingId ? { ...e, ...data } : e));
          }
          return [{ id, ownerId: uid, ...data }, ...prev];
        });
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် သိမ်းဆည်းပြီးပါပြီ။' : 'Expense saved.');
        return;
      }
      if (user.provider === 'supabase') {
        const nextExp: Expense = { id, ownerId: uid, ...data };
        const res = await upsertSupabaseExpense(uid, nextExp);
        if (!res.ok) {
          showToast(res.error || 'Supabase save failed', 'error');
          return;
        }
        setExpenses((prev) =>
          existingId
            ? prev.map((e) => (e.id === existingId ? { ...e, ...data } : e))
            : [nextExp, ...prev]
        );
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် သိမ်းဆည်းပြီးပါပြီ။' : 'Expense saved.');
        return;
      }

      const path = `shops/${uid}/expenses/${id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        if (existingId) {
          await updateDoc(doc(db, 'shops', uid, 'expenses', id), {
            ...data,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'shops', uid, 'expenses', id), {
            ownerId: getShopOwnerUid(uid),
            ...data,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် သိမ်းဆည်းပြီးပါပြီ။' : 'Expense saved.');
      } catch (error) {
        handleFirestoreError(error, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    },
    [user, activeShopId, ensureShopDoc, effectivePermissions.manageDebtsAndExpenses, denyPermission, lang, showToast]
  );

  const deleteExpense = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteRecords) {
        denyPermission();
        return;
      }
      if (!user) {
        setExpenses((prev) => prev.filter((e) => e.id !== id));
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် ဖျက်ပြီးပါပြီ။' : 'Expense deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseExpense(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setExpenses((prev) => prev.filter((e) => e.id !== id));
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် ဖျက်ပြီးပါပြီ။' : 'Expense deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/expenses/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'expenses', sanitizeId(id)));
        showToast(lang === 'my' ? 'ကုန်ကျစရိတ် ဖျက်ပြီးပါပြီ။' : 'Expense deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.deleteRecords, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 8. Delivery CRUD & Workflow
  // ---------------------------------------------------------------------------
  const createDelivery = useCallback(
    async (payload: Omit<Delivery, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => {
      if (!effectivePermissions.viewDelivery) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const id = sanitizeId(generateDocId('deliv'));
      const data: Delivery = {
        id,
        ownerId: uid,
        voucherNo: clampString(payload.voucherNo, 48, generateVoucherNo('DLV')),
        date: sanitizeDate(payload.date),
        customerName: clampString(payload.customerName, 120, 'Customer'),
        phone: clampString(payload.phone, 40),
        address: clampString(payload.address, 240, 'Yangon'),
        courierName: clampString(payload.courierName, 80, 'Express'),
        deliveryFee: clampNumber(payload.deliveryFee, 0),
        codAmount: clampNumber(payload.codAmount, 0),
        status: payload.status || 'pending',
        note: clampString(payload.note, 240),
      };

      if (!user) {
        setDeliveries((prev) => [data, ...prev]);
        showToast(lang === 'my' ? 'ပို့ဆောင်ရေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Delivery order added.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabaseDelivery(uid, data);
        if (!res.ok) {
          showToast(res.error || 'Supabase save failed', 'error');
          return;
        }
        setDeliveries((prev) => [data, ...prev]);
        showToast(lang === 'my' ? 'ပို့ဆောင်ရေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Delivery order added.');
        return;
      }

      const path = `shops/${uid}/deliveries/${id}`;
      try {
        await ensureShopDoc(uid, user.displayName);
        const { id: _id, ...body } = data;
        await setDoc(doc(db, 'shops', uid, 'deliveries', id), {
          ...body,
          ownerId: getShopOwnerUid(uid),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'ပို့ဆောင်ရေးစာရင်း ထည့်သွင်းပြီးပါပြီ။' : 'Delivery order added.');
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, activeShopId, ensureShopDoc, effectivePermissions.viewDelivery, denyPermission, lang, showToast]
  );

  const updateDelivery = useCallback(
    async (
      id: string,
      payload: Omit<Delivery, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
    ) => {
      if (!effectivePermissions.viewDelivery) {
        denyPermission();
        return;
      }
      const uid = activeShopId;
      const data = {
        voucherNo: clampString(payload.voucherNo, 48, 'DLV'),
        date: sanitizeDate(payload.date),
        customerName: clampString(payload.customerName, 120, 'Customer'),
        phone: clampString(payload.phone, 40),
        address: clampString(payload.address, 240, 'Yangon'),
        courierName: clampString(payload.courierName, 80, 'Express'),
        deliveryFee: clampNumber(payload.deliveryFee, 0),
        codAmount: clampNumber(payload.codAmount, 0),
        status: payload.status || 'pending',
        note: clampString(payload.note, 240),
      };

      if (!user) {
        setDeliveries((prev) => prev.map((d) => (d.id === id ? { ...d, ...data } : d)));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Delivery updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await upsertSupabaseDelivery(uid, { id, ownerId: uid, ...data });
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setDeliveries((prev) => prev.map((d) => (d.id === id ? { ...d, ...data } : d)));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Delivery updated.');
        return;
      }

      const path = `shops/${uid}/deliveries/${id}`;
      try {
        await updateDoc(doc(db, 'shops', uid, 'deliveries', sanitizeId(id)), {
          ...data,
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ပြင်ဆင်ပြီးပါပြီ။' : 'Delivery updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, effectivePermissions.viewDelivery, denyPermission, lang, showToast]
  );

  const updateDeliveryStatus = useCallback(
    async (deliveryId: string, status: DeliveryStatus) => {
      if (!effectivePermissions.viewDelivery) {
        denyPermission();
        return;
      }
      const existing = deliveries.find((d) => d.id === deliveryId);
      if (!existing) return;

      if (!user) {
        setDeliveries((prev) =>
          prev.map((d) => (d.id === deliveryId ? { ...d, status } : d))
        );
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုအခြေအနေ ပြောင်းလဲပြီးပါပြီ။' : 'Delivery status updated.');
        return;
      }
      if (user.provider === 'supabase') {
        const nextDeliv: Delivery = { ...existing, status };
        const res = await upsertSupabaseDelivery(activeShopId, nextDeliv);
        if (!res.ok) {
          showToast(res.error || 'Supabase update failed', 'error');
          return;
        }
        setDeliveries((prev) => prev.map((d) => (d.id === deliveryId ? nextDeliv : d)));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုအခြေအနေ ပြောင်းလဲပြီးပါပြီ။' : 'Delivery status updated.');
        return;
      }

      const path = `shops/${activeShopId}/deliveries/${deliveryId}`;
      try {
        await updateDoc(doc(db, 'shops', activeShopId, 'deliveries', sanitizeId(deliveryId)), {
          status,
          updatedAt: serverTimestamp(),
        });
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုအခြေအနေ ပြောင်းလဲပြီးပါပြီ။' : 'Delivery status updated.');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    },
    [user, activeShopId, deliveries, effectivePermissions.viewDelivery, denyPermission, lang, showToast]
  );

  const deleteDelivery = useCallback(
    async (id: string) => {
      if (!effectivePermissions.deleteRecords) {
        denyPermission();
        return;
      }
      if (!user) {
        setDeliveries((prev) => prev.filter((d) => d.id !== id));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Delivery deleted.', 'info');
        return;
      }
      if (user.provider === 'supabase') {
        const res = await deleteSupabaseDelivery(id);
        if (!res.ok) {
          showToast(res.error || 'Supabase delete failed', 'error');
          return;
        }
        setDeliveries((prev) => prev.filter((d) => d.id !== id));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Delivery deleted.', 'info');
        return;
      }
      const path = `shops/${activeShopId}/deliveries/${id}`;
      try {
        await deleteDoc(doc(db, 'shops', activeShopId, 'deliveries', sanitizeId(id)));
        showToast(lang === 'my' ? 'ပို့ဆောင်မှုမှတ်တမ်း ဖျက်ပြီးပါပြီ။' : 'Delivery deleted.', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, activeShopId, effectivePermissions.deleteRecords, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 9. Backup & Restore JSON
  // ---------------------------------------------------------------------------
  const exportBackupJson = useCallback(() => {
    if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
      denyPermission();
      return;
    }
    const stripMeta = <T extends Record<string, unknown>>(item: T) => {
      const { ownerId: _o, createdAt: _c, updatedAt: _u, ...rest } = item;
      return rest;
    };

    const payload: PosBackupPayload = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      sourceShopId: activeShopId,
      shop: stripMeta(shop as unknown as Record<string, unknown>) as PosBackupPayload['shop'],
      products: products.map((p) =>
        stripMeta(p as unknown as Record<string, unknown>)
      ) as PosBackupPayload['products'],
      sales: sales.map((s) =>
        stripMeta(s as unknown as Record<string, unknown>)
      ) as PosBackupPayload['sales'],
      purchases: purchases.map((p) =>
        stripMeta(p as unknown as Record<string, unknown>)
      ) as PosBackupPayload['purchases'],
      stockLogs: stockLogs.map((l) =>
        stripMeta(l as unknown as Record<string, unknown>)
      ) as PosBackupPayload['stockLogs'],
      debts: debts.map((d) =>
        stripMeta(d as unknown as Record<string, unknown>)
      ) as PosBackupPayload['debts'],
      expenses: expenses.map((e) =>
        stripMeta(e as unknown as Record<string, unknown>)
      ) as PosBackupPayload['expenses'],
      deliveries: deliveries.map((d) =>
        stripMeta(d as unknown as Record<string, unknown>)
      ) as PosBackupPayload['deliveries'],
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Lin-Pos-System-Backup-${getTodayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
    showToast(lang === 'my' ? 'Backup ဖိုင် ဒေါင်းလုဒ်လုပ်ပြီးပါပြီ။' : 'Backup JSON downloaded.');
  }, [activeShopId, shop, products, sales, purchases, stockLogs, debts, expenses, deliveries, activeRole, effectivePermissions.viewSettings, denyPermission, lang, showToast]);

  const restoreBackupJson = useCallback(
    async (rawInput: PosBackupPayload): Promise<boolean> => {
      if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
        denyPermission();
        return false;
      }
      const uid = activeShopId;
      const wrapped = rawInput as unknown as { data?: PosBackupPayload } | null;
      const backup: PosBackupPayload | null =
        wrapped && wrapped.data && wrapped.data.shop ? wrapped.data : rawInput;

      if (
        !backup ||
        typeof backup !== 'object' ||
        !backup.shop ||
        (!Array.isArray(backup.products) && !Array.isArray(backup.sales))
      ) {
        showToast(
          lang === 'my'
            ? 'Backup ဖိုင်ပုံစံ မမှန်ကန်ပါ (shop / products မပါဝင်ပါ)။'
            : 'Invalid backup JSON structure.',
          'error'
        );
        return false;
      }

      const rawProducts = Array.isArray(backup.products) ? backup.products : [];
      const rawSales = Array.isArray(backup.sales) ? backup.sales : [];
      const rawPurchases = Array.isArray(backup.purchases) ? backup.purchases : [];
      const rawLogs = Array.isArray(backup.stockLogs) ? backup.stockLogs : [];
      const rawDebts = Array.isArray(backup.debts) ? backup.debts : [];
      const rawExpenses = Array.isArray(backup.expenses) ? backup.expenses : [];
      const rawDeliveries = Array.isArray(backup.deliveries) ? backup.deliveries : [];

      const hasSeedIds =
        rawProducts.some((p) => String(p?.id || '').startsWith('prod_rice')) ||
        rawSales.some((s) => /^sale_100\d$/.test(String(s?.id || '')));

      const shopOwnerFallback = (backup.shop as { ownerId?: unknown }).ownerId;
      const sourceShopId =
        typeof backup.sourceShopId === 'string' && backup.sourceShopId.trim()
          ? backup.sourceShopId.trim()
          : typeof shopOwnerFallback === 'string'
          ? shopOwnerFallback.trim()
          : '';

      const shouldScopeIds =
        Boolean(user) &&
        (isBranchShopId(uid) ||
          (sourceShopId !== '' && sourceShopId !== uid) ||
          sourceShopId === 'local_demo' ||
          hasSeedIds);

      let shopHash = 2166136261;
      for (let i = 0; i < uid.length; i += 1) {
        shopHash ^= uid.charCodeAt(i);
        shopHash = Math.imul(shopHash, 16777619);
      }
      const shopPrefix = `s${(shopHash >>> 0).toString(36)}_`;

      const allocateId = (
        rawId: string | undefined,
        idx: number,
        prefix: string,
        usedIds: Set<string>
      ): string => {
        const cleaned = sanitizeId(String(rawId || `${prefix}_${Date.now()}_${idx}`));
        let candidate =
          shouldScopeIds && !cleaned.startsWith(shopPrefix)
            ? sanitizeId(`${shopPrefix}${cleaned}`)
            : cleaned;
        if (usedIds.has(candidate)) {
          candidate = sanitizeId(`${candidate}_${idx}`);
        }
        while (usedIds.has(candidate)) {
          candidate = sanitizeId(`${prefix}_${Date.now()}_${idx}_${usedIds.size}`);
        }
        usedIds.add(candidate);
        return candidate;
      };

      const nextShop: ShopSettings = {
        ownerId: uid,
        shopName: clampString(backup.shop.shopName, 120, 'My Shop') || 'My Shop',
        shopSubtitle: clampString(backup.shop.shopSubtitle, 160),
        phone: clampString(backup.shop.phone, 40),
        address: clampString(backup.shop.address, 240),
        receiptFooter: clampString(backup.shop.receiptFooter, 240),
        currency: 'MMK',
        defaultMarginPercent: clampNumber(backup.shop.defaultMarginPercent ?? 20, 0, 1000),
        telegramEnabled: Boolean(backup.shop.telegramEnabled),
        telegramBotToken: clampString(backup.shop.telegramBotToken, 200),
        telegramChatId: clampString(backup.shop.telegramChatId, 100),
        enableExpiryTracking: backup.shop.enableExpiryTracking !== false,
        expiryAlertDays: Math.round(clampNumber(backup.shop.expiryAlertDays ?? 30, 1, 3650)),
      };

      if (nextShop.telegramBotToken || nextShop.telegramChatId) {
        saveShopTelegramPrefs(uid, {
          botToken: nextShop.telegramBotToken || '',
          chatId: nextShop.telegramChatId || '',
          enabled: Boolean(nextShop.telegramEnabled),
        });
      }

      const usedProductIds = new Set<string>();
      const productIdMap = new Map<string, string>();
      const normalizedProducts: Product[] = rawProducts.map((p, idx) => {
        const oldId = String(p?.id || '');
        const nextId = allocateId(oldId, idx, 'prod', usedProductIds);
        if (oldId) productIdMap.set(oldId, nextId);
        return {
          id: nextId,
          ownerId: uid,
          sku: clampString(p?.sku, 64) || `SKU-${idx + 1}`,
          name: clampString(p?.name, 140) || `Item ${idx + 1}`,
          category: clampString(p?.category, 64) || 'General',
          unit: clampString(p?.unit, 32) || 'pcs',
          costPrice: clampNumber(p?.costPrice, 0, 1000000000),
          marginPercent: clampNumber(p?.marginPercent, 0, 10000),
          sellPrice: clampNumber(p?.sellPrice, 0, 1000000000),
          stock: clampNumber(p?.stock, -1000000, 100000000),
          minStock: clampNumber(p?.minStock, 0, 10000000),
          imageUrl: sanitizeProductImageUrl(p?.imageUrl),
          purchaseDate: sanitizeOptionalDate(p?.purchaseDate),
          expiryDate: sanitizeOptionalDate(p?.expiryDate),
        };
      });

      const usedSaleIds = new Set<string>();
      const normalizedSales: Sale[] = rawSales
        .map((s, idx) => {
          const safeItems: SaleItem[] = Array.isArray(s?.items)
            ? s.items.slice(0, 100).map((it) => {
                const legacy = it as unknown as {
                  sellPrice?: number;
                  subtotal?: number;
                };
                const qty = clampNumber(it?.qty, 0, 1000000);
                const unitPrice = clampNumber(
                  it?.unitPrice ?? legacy?.sellPrice,
                  0,
                  1000000000
                );
                const lineTotal = clampNumber(
                  it?.lineTotal ?? legacy?.subtotal ?? qty * unitPrice,
                  0,
                  1000000000
                );
                return {
                  productId:
                    productIdMap.get(String(it?.productId || '')) ||
                    sanitizeId(String(it?.productId || 'general')),
                  sku: clampString(it?.sku, 64),
                  name: clampString(it?.name, 140) || 'Item',
                  unit: clampString(it?.unit, 32) || 'pcs',
                  qty,
                  costPrice: clampNumber(it?.costPrice, 0, 1000000000),
                  unitPrice,
                  lineTotal,
                };
              })
            : [];
          if (safeItems.length === 0) return null;
          const pm: PaymentMethod = ['cash', 'kbzpay', 'wavepay', 'credit'].includes(
            String(s?.paymentMethod)
          )
            ? (s.paymentMethod as PaymentMethod)
            : 'cash';
          return {
            id: allocateId(s?.id, idx, 'sale', usedSaleIds),
            ownerId: uid,
            voucherNo: clampString(s?.voucherNo, 48) || `INV-${idx + 1}`,
            date: sanitizeDate(String(s?.date || '')),
            customerName: clampString(s?.customerName, 120),
            customerPhone: clampString(s?.customerPhone, 40),
            paymentMethod: pm,
            items: safeItems,
            subtotal: clampNumber(s?.subtotal, 0),
            discount: clampNumber(s?.discount, 0),
            total: clampNumber(s?.total, 0),
            totalCost: clampNumber(s?.totalCost, 0),
            profit: Number.isFinite(Number(s?.profit)) ? Number(s.profit) : 0,
            paidAmount: clampNumber(s?.paidAmount, 0),
            note: clampString(s?.note, 240),
          } as Sale;
        })
        .filter((s): s is Sale => s !== null);

      const usedPurchaseIds = new Set<string>();
      const normalizedPurchases: Purchase[] = rawPurchases
        .map((p, idx) => {
          const safeItems: PurchaseItem[] = Array.isArray(p?.items)
            ? p.items.slice(0, 100).map((it) => {
                const legacy = it as unknown as { subtotal?: number };
                const qty = clampNumber(it?.qty, 0, 1000000);
                const costPrice = clampNumber(it?.costPrice, 0, 1000000000);
                const lineTotal = clampNumber(
                  it?.lineTotal ?? legacy?.subtotal ?? qty * costPrice,
                  0,
                  1000000000
                );
                const item: PurchaseItem = {
                  productId:
                    productIdMap.get(String(it?.productId || '')) ||
                    sanitizeId(String(it?.productId || 'general')),
                  sku: clampString(it?.sku, 64),
                  name: clampString(it?.name, 140) || 'Item',
                  qty,
                  costPrice,
                  lineTotal,
                };
                if (it?.purchaseMode === 'wholesale' || it?.purchaseMode === 'retail') {
                  item.purchaseMode = it.purchaseMode;
                }
                if (Number.isFinite(Number(it?.packCount))) {
                  item.packCount = clampNumber(it.packCount, 0, 1000000);
                }
                if (Number.isFinite(Number(it?.unitsPerPack))) {
                  item.unitsPerPack = clampNumber(it.unitsPerPack, 0, 1000000);
                }
                if (Number.isFinite(Number(it?.packCost))) {
                  item.packCost = clampNumber(it.packCost, 0, 1000000000);
                }
                if (Number.isFinite(Number(it?.wholesaleDiscount))) {
                  item.wholesaleDiscount = clampNumber(it.wholesaleDiscount, 0, 1000000000);
                }
                const cleanExp = sanitizeOptionalDate(it?.expiryDate);
                if (cleanExp) {
                  item.expiryDate = cleanExp;
                }
                return item;
              })
            : [];
          if (safeItems.length === 0) return null;
          return {
            id: allocateId(p?.id, idx, 'pur', usedPurchaseIds),
            ownerId: uid,
            refNo: clampString(p?.refNo, 48) || `PO-${idx + 1}`,
            date: sanitizeDate(String(p?.date || '')),
            supplierName: clampString(p?.supplierName, 120) || 'Supplier',
            items: safeItems,
            totalAmount: clampNumber(p?.totalAmount, 0),
            paidAmount: clampNumber(p?.paidAmount, 0),
            status: p?.status === 'credit' ? 'credit' : 'paid',
            note: clampString(p?.note, 240),
          } as Purchase;
        })
        .filter((p): p is Purchase => p !== null);

      const usedLogIds = new Set<string>();
      const normalizedLogs: StockLog[] = rawLogs.map((l, idx) => {
        const logType: StockLog['type'] = ['in', 'out', 'adjust'].includes(String(l?.type))
          ? (l.type as StockLog['type'])
          : 'adjust';
        const mappedProdId =
          productIdMap.get(String(l?.productId || '')) ||
          sanitizeId(String(l?.productId || 'general'));
        return {
          id: allocateId(l?.id, idx, 'log', usedLogIds),
          ownerId: uid,
          productId: mappedProdId,
          productName: clampString(l?.productName, 140) || 'Product',
          type: logType,
          quantity: Number.isFinite(Number(l?.quantity)) ? Number(l.quantity) : 0,
          previousStock: Number.isFinite(Number(l?.previousStock)) ? Number(l.previousStock) : 0,
          newStock: Number.isFinite(Number(l?.newStock)) ? Number(l.newStock) : 0,
          reason: clampString(l?.reason, 200) || 'Restore backup',
          date: sanitizeDate(String(l?.date || '')),
        };
      });

      const usedDebtIds = new Set<string>();
      const normalizedDebts: Debt[] = rawDebts.map((d, idx) => {
        const debtStatus: Debt['status'] = ['pending', 'partial', 'settled'].includes(
          String(d?.status)
        )
          ? (d.status as Debt['status'])
          : 'pending';
        return {
          id: allocateId(d?.id, idx, 'debt', usedDebtIds),
          ownerId: uid,
          type: d?.type === 'payable' ? 'payable' : 'receivable',
          partyName: clampString(d?.partyName, 120) || 'Customer',
          phone: clampString(d?.phone, 40),
          referenceNo: clampString(d?.referenceNo, 48),
          totalAmount: clampNumber(d?.totalAmount, 0),
          paidAmount: clampNumber(d?.paidAmount, 0),
          remainingAmount: clampNumber(d?.remainingAmount, 0),
          dueDate: sanitizeDate(String(d?.dueDate || '')),
          status: debtStatus,
          note: clampString(d?.note, 240),
        };
      });

      const usedExpenseIds = new Set<string>();
      const normalizedExpenses: Expense[] = rawExpenses.map((e, idx) => ({
        id: allocateId(e?.id, idx, 'exp', usedExpenseIds),
        ownerId: uid,
        date: sanitizeDate(String(e?.date || '')),
        category: clampString(e?.category, 64) || 'General',
        title: clampString(e?.title, 140) || 'Expense',
        amount: clampNumber(e?.amount, 0),
        note: clampString(e?.note, 240),
      }));

      const usedDeliveryIds = new Set<string>();
      const normalizedDeliveries: Delivery[] = rawDeliveries.map((d, idx) => {
        const delStatus: DeliveryStatus = [
          'pending',
          'dispatched',
          'delivered',
          'cancelled',
        ].includes(String(d?.status))
          ? (d.status as DeliveryStatus)
          : 'pending';
        return {
          id: allocateId(d?.id, idx, 'deliv', usedDeliveryIds),
          ownerId: uid,
          voucherNo: clampString(d?.voucherNo, 48) || `DEL-${idx + 1}`,
          date: sanitizeDate(String(d?.date || '')),
          customerName: clampString(d?.customerName, 120) || 'Customer',
          phone: clampString(d?.phone, 40),
          address: clampString(d?.address, 240) || '-',
          courierName: clampString(d?.courierName, 80) || 'Courier',
          deliveryFee: clampNumber(d?.deliveryFee, 0),
          codAmount: clampNumber(d?.codAmount, 0),
          status: delStatus,
          note: clampString(d?.note, 240),
        };
      });

      const applyRestoredState = () => {
        setShop(nextShop);
        setProducts(normalizedProducts);
        setSales(normalizedSales);
        setPurchases(normalizedPurchases);
        setStockLogs(normalizedLogs);
        setDebts(normalizedDebts);
        setExpenses(normalizedExpenses);
        setDeliveries(normalizedDeliveries);
        setBranches((prev) =>
          prev.map((b) =>
            b.shopId === uid
              ? {
                  ...b,
                  shopName: nextShop.shopName,
                  shopSubtitle: nextShop.shopSubtitle,
                  phone: nextShop.phone,
                  address: nextShop.address,
                  defaultMarginPercent: nextShop.defaultMarginPercent,
                }
              : b
          )
        );
      };

      if (!user) {
        try {
          localStorage.setItem(
            getLocalStorageKeyForShop(uid),
            JSON.stringify({
              shop: nextShop,
              products: normalizedProducts,
              sales: normalizedSales,
              purchases: normalizedPurchases,
              stockLogs: normalizedLogs,
              debts: normalizedDebts,
              expenses: normalizedExpenses,
              deliveries: normalizedDeliveries,
            })
          );
        } catch {
          // Ignore storage quota warning while still updating memory state
        }
        applyRestoredState();
        showToast(lang === 'my' ? 'Backup မှ ဒေတာများ ပြန်သွင်းပြီးပါပြီ။' : 'Backup restored locally.');
        return true;
      }

      if (user.provider === 'supabase') {
        const res = await pushPosDataDirectToSupabase({
          ownerId: uid,
          shop: nextShop,
          products: normalizedProducts,
          sales: normalizedSales,
          purchases: normalizedPurchases,
          stockLogs: normalizedLogs,
          debts: normalizedDebts,
          expenses: normalizedExpenses,
          deliveries: normalizedDeliveries,
        });
        if (!res.ok) {
          showToast(res.error || 'Supabase restore failed', 'error');
          return false;
        }
        saveCachedCloudShopData(uid, {
          shop: nextShop,
          products: normalizedProducts,
          sales: normalizedSales,
          purchases: normalizedPurchases,
          stockLogs: normalizedLogs,
          debts: normalizedDebts,
          expenses: normalizedExpenses,
          deliveries: normalizedDeliveries,
        });
        applyRestoredState();
        showToast(
          lang === 'my'
            ? 'Backup ဖိုင်မှ Supabase Cloud သို့ ပြန်သွင်းပြီးပါပြီ။'
            : 'Backup restored to Supabase Cloud.'
        );
        return true;
      }

      try {
        await ensureShopDoc(uid, user.displayName);
        await setDoc(
          doc(db, 'shops', uid),
          {
            ownerId: getShopOwnerUid(uid),
            shopName: nextShop.shopName,
            shopSubtitle: nextShop.shopSubtitle,
            phone: nextShop.phone,
            address: nextShop.address,
            receiptFooter: nextShop.receiptFooter,
            currency: 'MMK',
            defaultMarginPercent: nextShop.defaultMarginPercent,
            telegramEnabled: nextShop.telegramEnabled,
            enableExpiryTracking: nextShop.enableExpiryTracking !== false,
            expiryAlertDays: nextShop.expiryAlertDays ?? 30,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );

        type QueuedOp = {
          kind: 'set' | 'update';
          ref: ReturnType<typeof doc>;
          data: Record<string, unknown>;
          approxBytes: number;
        };
        const ops: QueuedOp[] = [];
        const fbOwnerUid = getShopOwnerUid(uid);

        const fetchExistingMap = async (colName: string) => {
          const snap = await getDocs(
            query(collection(db, 'shops', uid, colName), where('ownerId', '==', fbOwnerUid))
          );
          const map = new Map<string, Record<string, unknown>>();
          snap.docs.forEach((d) => map.set(d.id, d.data() as Record<string, unknown>));
          return map;
        };

        const [
          existingProducts,
          existingSales,
          existingPurchases,
          existingLogs,
          existingDebts,
          existingExpenses,
          existingDeliveries,
        ] = await Promise.all([
          fetchExistingMap('products'),
          fetchExistingMap('sales'),
          fetchExistingMap('purchases'),
          fetchExistingMap('stockLogs'),
          fetchExistingMap('debts'),
          fetchExistingMap('expenses'),
          fetchExistingMap('deliveries'),
        ]);

        const queueRecord = (
          colName: string,
          existingMap: Map<string, Record<string, unknown>>,
          docId: string,
          fields: Record<string, unknown>,
          isStockLog = false
        ) => {
          const existing = existingMap.get(docId);
          const approxBytes = JSON.stringify(fields).length + 256;

          if (existing) {
            if (isStockLog && existing.productId !== fields.productId) {
              const uniqueDocId = sanitizeId(`${docId}_${ops.length}`);
              ops.push({
                kind: 'set',
                ref: doc(db, 'shops', uid, colName, uniqueDocId),
                data: {
                  ...fields,
                  ownerId: fbOwnerUid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
                approxBytes,
              });
              return;
            }
            const updatePayload = { ...fields };
            if (isStockLog) delete updatePayload.productId;
            ops.push({
              kind: 'update',
              ref: doc(db, 'shops', uid, colName, docId),
              data: {
                ...updatePayload,
                updatedAt: serverTimestamp(),
              },
              approxBytes,
            });
          } else {
            ops.push({
              kind: 'set',
              ref: doc(db, 'shops', uid, colName, docId),
              data: {
                ...fields,
                ownerId: fbOwnerUid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              approxBytes,
            });
          }
        };

        normalizedProducts.forEach((p) => {
          const { id, ownerId: _o, ...fields } = p;
          queueRecord('products', existingProducts, id, fields);
        });
        normalizedSales.forEach((s) => {
          const { id, ownerId: _o, ...fields } = s;
          queueRecord('sales', existingSales, id, fields);
        });
        normalizedPurchases.forEach((p) => {
          const { id, ownerId: _o, ...fields } = p;
          queueRecord('purchases', existingPurchases, id, fields);
        });
        normalizedLogs.forEach((l) => {
          const { id, ownerId: _o, ...fields } = l;
          queueRecord('stockLogs', existingLogs, id, fields, true);
        });
        normalizedDebts.forEach((d) => {
          const { id, ownerId: _o, ...fields } = d;
          queueRecord('debts', existingDebts, id, fields);
        });
        normalizedExpenses.forEach((e) => {
          const { id, ownerId: _o, ...fields } = e;
          queueRecord('expenses', existingExpenses, id, fields);
        });
        normalizedDeliveries.forEach((d) => {
          const { id, ownerId: _o, ...fields } = d;
          queueRecord('deliveries', existingDeliveries, id, fields);
        });

        const MAX_OPS_PER_BATCH = 180;
        const MAX_BYTES_PER_BATCH = 3_200_000;
        let idx = 0;
        while (idx < ops.length) {
          const batch = writeBatch(db);
          let count = 0;
          let bytes = 0;
          while (idx < ops.length && count < MAX_OPS_PER_BATCH) {
            const op = ops[idx];
            if (count > 0 && bytes + op.approxBytes > MAX_BYTES_PER_BATCH) break;
            if (op.kind === 'update') {
              batch.update(op.ref, op.data);
            } else {
              batch.set(op.ref, op.data);
            }
            bytes += op.approxBytes;
            count += 1;
            idx += 1;
          }
          await batch.commit();
        }

        saveCachedCloudShopData(uid, {
          shop: nextShop,
          products: normalizedProducts,
          sales: normalizedSales,
          purchases: normalizedPurchases,
          stockLogs: normalizedLogs,
          debts: normalizedDebts,
          expenses: normalizedExpenses,
          deliveries: normalizedDeliveries,
        });
        applyRestoredState();
        showToast(
          lang === 'my'
            ? 'Backup ဖိုင်မှ Firebase Cloud သို့ ပြန်သွင်းပြီးပါပြီ။'
            : 'Backup restored to Firebase Cloud.'
        );
        return true;
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : lang === 'my'
            ? 'Firebase Restore မအောင်မြင်ပါ။'
            : 'Firebase restore failed.';
        showToast(msg, 'error');
        return false;
      }
    },
    [user, activeShopId, ensureShopDoc, activeRole, effectivePermissions.viewSettings, denyPermission, lang, showToast]
  );

  const importProductsBatch = useCallback(
    async (
      items: ParsedSheetProductInput[]
    ): Promise<{ added: number; updated: number }> => {
      if (!effectivePermissions.manageProducts) {
        denyPermission();
        return { added: 0, updated: 0 };
      }
      if (!Array.isArray(items) || items.length === 0) {
        return { added: 0, updated: 0 };
      }

      const uid = activeShopId;
      const fbOwnerUid = getShopOwnerUid(uid);
      const existingBySku = new Map<string, Product>();
      products.forEach((p) => {
        if (p.sku.trim()) existingBySku.set(p.sku.trim().toLowerCase(), p);
      });

      let added = 0;
      let updated = 0;
      const upsertedMap = new Map<string, Product>();
      products.forEach((p) => upsertedMap.set(p.id, p));

      const toPersist: { product: Product; isUpdate: boolean }[] = [];

      items.forEach((item, idx) => {
        const cleanSku = clampString(item.sku, 64) || `GS-${Date.now().toString().slice(-4)}-${idx + 1}`;
        const match = existingBySku.get(cleanSku.toLowerCase());
        const targetId = match ? match.id : sanitizeId(generateDocId('prod'));
        const nextProduct: Product = {
          id: targetId,
          ownerId: uid,
          sku: cleanSku,
          name: clampString(item.name, 140, 'Imported Item'),
          category: clampString(item.category, 64, 'General'),
          unit: clampString(item.unit, 32, 'pcs'),
          costPrice: clampNumber(item.costPrice, 0, 1000000000),
          marginPercent: clampNumber(item.marginPercent, 0, 10000),
          sellPrice: clampNumber(item.sellPrice, 0, 1000000000),
          stock: clampNumber(item.stock, -1000000, 100000000),
          minStock: clampNumber(item.minStock, 0, 10000000),
          imageUrl: match?.imageUrl || '',
          purchaseDate: match?.purchaseDate || '',
          expiryDate: match?.expiryDate || '',
        };
        if (match) {
          updated += 1;
        } else {
          added += 1;
        }
        existingBySku.set(cleanSku.toLowerCase(), nextProduct);
        upsertedMap.set(targetId, nextProduct);
        toPersist.push({ product: nextProduct, isUpdate: Boolean(match) });
      });

      const nextProductsList = Array.from(upsertedMap.values());

      if (!user) {
        setProducts(nextProductsList);
        showToast(
          lang === 'my'
            ? `Google Sheets မှ ပစ္စည်း ${added + updated} မျိုး ထည့်သွင်းပြီးပါပြီ။`
            : `Imported ${added + updated} products from Google Sheets.`
        );
        return { added, updated };
      }

      if (user.provider === 'supabase') {
        const res = await pushPosDataDirectToSupabase({
          ownerId: uid,
          shop,
          products: toPersist.map((entry) => entry.product),
          sales: [],
          purchases: [],
          stockLogs: [],
          debts: [],
          expenses: [],
          deliveries: [],
        });
        if (!res.ok) {
          showToast(res.error || 'Supabase import failed', 'error');
          return { added: 0, updated: 0 };
        }
        setProducts(nextProductsList);
        showToast(
          lang === 'my'
            ? `Google Sheets မှ ပစ္စည်း ${added + updated} မျိုး Supabase သို့ သိမ်းဆည်းပြီးပါပြီ။`
            : `Imported ${added + updated} products to Supabase.`
        );
        return { added, updated };
      }

      try {
        await ensureShopDoc(uid, user.displayName);
        const CHUNK = 180;
        for (let i = 0; i < toPersist.length; i += CHUNK) {
          const batch = writeBatch(db);
          toPersist.slice(i, i + CHUNK).forEach(({ product, isUpdate }) => {
            const { id, ownerId: _o, ...fields } = product;
            const ref = doc(db, 'shops', uid, 'products', sanitizeId(id));
            if (isUpdate) {
              batch.update(ref, { ...fields, updatedAt: serverTimestamp() });
            } else {
              batch.set(ref, {
                ownerId: fbOwnerUid,
                ...fields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });
          await batch.commit();
        }
        setProducts(nextProductsList);
        showToast(
          lang === 'my'
            ? `Google Sheets မှ ပစ္စည်း ${added + updated} မျိုး Firebase Cloud သို့ သိမ်းဆည်းပြီးပါပြီ။`
            : `Imported ${added + updated} products to Firebase Cloud.`
        );
        return { added, updated };
      } catch (error) {
        showToast(
          error instanceof Error ? error.message : 'Google Sheets import failed',
          'error'
        );
        return { added: 0, updated: 0 };
      }
    },
    [user, activeShopId, shop, products, ensureShopDoc, effectivePermissions.manageProducts, denyPermission, lang, showToast]
  );

  // ---------------------------------------------------------------------------
  // 10. Telegram & Supabase Server-Side Proxy Actions
  // ---------------------------------------------------------------------------
  const pushToSupabase = useCallback(async (): Promise<boolean> => {
    if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
      denyPermission();
      return false;
    }
    const ownerId = activeShopId;
    const payload = {
      ownerId,
      shop,
      products,
      sales,
      purchases,
      stockLogs,
      debts,
      expenses,
      deliveries,
    };

    const markSuccess = () => {
      const now = new Date().toISOString();
      setSupabaseReachable(true);
      setSupabaseError(null);
      setLastCheckedAt(now);
      setLastSyncedAt(now);
    };

    const markFailure = (errText: string) => {
      setSupabaseReachable(false);
      setSupabaseError(errText);
      setLastCheckedAt(new Date().toISOString());
    };

    const tryDirectClientSync = async (): Promise<boolean> => {
      const direct = await pushPosDataDirectToSupabase(payload);
      if (!direct.ok) {
        const msg =
          direct.error ||
          (lang === 'my'
            ? 'SUPABASE_URL နှင့် SUPABASE_ANON_KEY (သို့) VITE_SUPABASE_* ကို Environment Variables တွင် ထည့်သွင်းပေးပါ။'
            : 'Configure SUPABASE_URL & SUPABASE_ANON_KEY (or VITE_SUPABASE_*) in environment variables.');
        markFailure(msg);
        showToast(msg, 'error');
        return false;
      }
      markSuccess();
      showToast(
        lang === 'my' ? 'Supabase PostgreSQL သို့ Sync တင်ပြီးပါပြီ။' : 'Synced all POS data to Supabase.'
      );
      return true;
    };

    setSyncingSupabase(true);
    try {
      // If running on static Web hosting (Vercel / Netlify / Electron) with client keys, sync directly
      if (integrations.supabaseMode === 'client') {
        return await tryDirectClientSync();
      }

      const supaClient = getClientSupabase();
      const accessToken = supaClient
        ? (await supaClient.auth.getSession()).data.session?.access_token || ''
        : '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/supabase/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        if (isClientSupabaseConfigured()) return await tryDirectClientSync();
        throw new Error('Server API route not available on static hosting.');
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        if (res.status === 400 && isClientSupabaseConfigured()) {
          return await tryDirectClientSync();
        }
        const msg =
          data.error ||
          (lang === 'my'
            ? 'SUPABASE_URL နှင့် SUPABASE_ANON_KEY ကို Server Env တွင် ထည့်သွင်းပေးပါ။'
            : 'Configure SUPABASE_URL & SUPABASE_ANON_KEY in server secrets.');
        markFailure(msg);
        showToast(msg, 'error');
        return false;
      }
      markSuccess();
      showToast(
        lang === 'my' ? 'Supabase PostgreSQL သို့ Sync တင်ပြီးပါပြီ။' : 'Synced all POS data to Supabase.'
      );
      return true;
    } catch {
      if (isClientSupabaseConfigured()) {
        return await tryDirectClientSync();
      }
      const msg =
        lang === 'my'
          ? 'Supabase Sync မအောင်မြင်ပါ။ Web Deploy တွင် VITE_SUPABASE_URL နှင့် VITE_SUPABASE_ANON_KEY ထည့်ပြီး Redeploy လုပ်ပါ။'
          : 'Supabase sync failed. For static Web deploys, add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY and redeploy.';
      markFailure(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setSyncingSupabase(false);
    }
  }, [
    user,
    activeShopId,
    shop,
    products,
    sales,
    purchases,
    stockLogs,
    debts,
    expenses,
    deliveries,
    integrations.supabaseMode,
    activeRole,
    effectivePermissions.viewSettings,
    denyPermission,
    lang,
    showToast,
  ]);

  const pullFromSupabase = useCallback(async (): Promise<boolean> => {
    if (activeRole !== 'admin' && !effectivePermissions.viewSettings) {
      denyPermission();
      return false;
    }
    const ownerId = activeShopId;

    const markSuccess = () => {
      const now = new Date().toISOString();
      setSupabaseReachable(true);
      setSupabaseError(null);
      setLastCheckedAt(now);
      setLastSyncedAt(now);
    };

    const markFailure = (errText: string) => {
      setSupabaseReachable(false);
      setSupabaseError(errText);
      setLastCheckedAt(new Date().toISOString());
    };

    const tryDirectClientPull = async (): Promise<boolean> => {
      const direct = await pullPosDataDirectFromSupabase(ownerId);
      if (!direct.ok || !direct.data) {
        const msg = direct.error || 'Supabase pull failed.';
        markFailure(msg);
        showToast(msg, 'error');
        return false;
      }
      markSuccess();
      if (!direct.data.shop) {
        showToast(
          lang === 'my' ? 'Supabase တွင် ဒေတာမရှိသေးပါ။' : 'No records found in Supabase for this account.',
          'info'
        );
        return false;
      }
      await restoreBackupJson(direct.data);
      return true;
    };

    setSyncingSupabase(true);
    try {
      if (integrations.supabaseMode === 'client') {
        return await tryDirectClientPull();
      }

      const supaClient = getClientSupabase();
      const accessToken = supaClient
        ? (await supaClient.auth.getSession()).data.session?.access_token || ''
        : '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/supabase/pull', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ownerId }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        if (isClientSupabaseConfigured()) return await tryDirectClientPull();
        throw new Error('Server API route not available on static hosting.');
      }
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: PosBackupPayload;
      };
      if (!res.ok || !payload.ok || !payload.data) {
        if (res.status === 400 && isClientSupabaseConfigured()) {
          return await tryDirectClientPull();
        }
        const msg = payload.error || 'Supabase pull failed.';
        markFailure(msg);
        showToast(msg, 'error');
        return false;
      }
      markSuccess();
      if (!payload.data.shop) {
        showToast(
          lang === 'my' ? 'Supabase တွင် ဒေတာမရှိသေးပါ။' : 'No records found in Supabase for this account.',
          'info'
        );
        return false;
      }
      await restoreBackupJson(payload.data);
      return true;
    } catch {
      if (isClientSupabaseConfigured()) {
        return await tryDirectClientPull();
      }
      const msg = lang === 'my' ? 'Supabase မှ ဆွဲယူမှု မအောင်မြင်ပါ။' : 'Supabase pull failed.';
      markFailure(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setSyncingSupabase(false);
    }
  }, [user, activeShopId, restoreBackupJson, integrations.supabaseMode, activeRole, effectivePermissions.viewSettings, denyPermission, lang, showToast]);

  const value: PosContextValue = {
    user,
    authReady,
    supabaseAuthReady,
    signingIn,
    authError,
    isAdmin,
    accessStatus,
    activeLicense,
    activePass,
    subscriptionExpiry,
    isSubscriptionExpired,
    subscriptionDaysRemaining,
    refreshSubscriptionStatus,
    activeShopId,
    branches,
    selectBranch,
    createBranch,
    updateBranchInfo,
    deleteBranch,
    adminTargetShopId,
    adminTargetShopLabel,
    adminSelectShop,
    redeemAccessPass,
    isCloudMode,
    loadingData,
    lang,
    setLang,
    darkMode,
    toggleDarkMode,
    fontScale,
    setFontScale,
    cycleFontScale,
    integrations,
    cloudHealth,
    refreshCloudHealth,
    toast,
    showToast,
    shop,
    products,
    sales,
    purchases,
    stockLogs,
    debts,
    expenses,
    deliveries,
    staffMembers,
    activeRole,
    activeStaff,
    effectivePermissions,
    hasAdminPin,
    setAdminPin,
    switchToStaff,
    switchToAdmin,
    saveStaffMember,
    deleteStaffMember,
    toggleStaffActive,
    loginWithSupabase,
    loginWithPassLink,
    registerWithSupabase,
    loginWithGoogle,
    logout,
    seedCloudWithSampleData,
    updateShopSettings,
    saveProduct,
    importProductsBatch,
    deleteProduct,
    createSale,
    updateSale,
    deleteSale,
    createPurchase,
    updatePurchase,
    deletePurchase,
    adjustProductStock,
    updateStockLog,
    deleteStockLog,
    createDebt,
    updateDebt,
    recordDebtPayment,
    deleteDebt,
    saveExpense,
    deleteExpense,
    createDelivery,
    updateDelivery,
    updateDeliveryStatus,
    deleteDelivery,
    exportBackupJson,
    restoreBackupJson,
    sendTelegramMessage,
    pushToSupabase,
    pullFromSupabase,
  };

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
};

export function usePos() {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error('usePos must be used within PosProvider');
  return ctx;
}
