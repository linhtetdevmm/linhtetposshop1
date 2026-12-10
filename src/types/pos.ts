export type Language = 'my' | 'en';
export type FontScaleLevel = 'normal' | 'large' | 'xlarge';

export type NavTab =
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'barcodes'
  | 'purchases'
  | 'stock'
  | 'debts'
  | 'expenses'
  | 'delivery'
  | 'reports'
  | 'branches'
  | 'staff'
  | 'settings'
  | 'admin';

export type OperatorRole = 'admin' | 'staff';

export interface StaffPermissions {
  // Page / Navigation Access (12)
  viewDashboard: boolean;
  usePos: boolean;
  viewProducts: boolean;
  useBarcodes: boolean;
  viewPurchases: boolean;
  viewStock: boolean;
  viewDebts: boolean;
  viewExpenses: boolean;
  viewDelivery: boolean;
  viewReports: boolean;
  switchBranches: boolean;
  viewSettings: boolean;
  // Financial & Action Controls (8)
  viewCostAndProfit: boolean;
  manageProducts: boolean;
  deleteProducts: boolean;
  giveDiscounts: boolean;
  editOrDeleteSales: boolean;
  adjustStock: boolean;
  manageDebtsAndExpenses: boolean;
  deleteRecords: boolean;
}

export type StaffPresetKey = 'cashier' | 'stock_clerk' | 'manager' | 'full_staff';

export const ADMIN_ALL_PERMISSIONS: StaffPermissions = {
  viewDashboard: true,
  usePos: true,
  viewProducts: true,
  useBarcodes: true,
  viewPurchases: true,
  viewStock: true,
  viewDebts: true,
  viewExpenses: true,
  viewDelivery: true,
  viewReports: true,
  switchBranches: true,
  viewSettings: true,
  viewCostAndProfit: true,
  manageProducts: true,
  deleteProducts: true,
  giveDiscounts: true,
  editOrDeleteSales: true,
  adjustStock: true,
  manageDebtsAndExpenses: true,
  deleteRecords: true,
};

export const RESTRICTED_FALLBACK_PERMISSIONS: StaffPermissions = {
  viewDashboard: false,
  usePos: true,
  viewProducts: true,
  useBarcodes: false,
  viewPurchases: false,
  viewStock: false,
  viewDebts: false,
  viewExpenses: false,
  viewDelivery: false,
  viewReports: false,
  switchBranches: false,
  viewSettings: false,
  viewCostAndProfit: false,
  manageProducts: false,
  deleteProducts: false,
  giveDiscounts: false,
  editOrDeleteSales: false,
  adjustStock: false,
  manageDebtsAndExpenses: false,
  deleteRecords: false,
};

export const STAFF_PRESET_PERMISSIONS: Record<StaffPresetKey, StaffPermissions> = {
  cashier: {
    viewDashboard: false,
    usePos: true,
    viewProducts: true,
    useBarcodes: false,
    viewPurchases: false,
    viewStock: false,
    viewDebts: true,
    viewExpenses: false,
    viewDelivery: true,
    viewReports: false,
    switchBranches: false,
    viewSettings: false,
    viewCostAndProfit: false,
    manageProducts: false,
    deleteProducts: false,
    giveDiscounts: false,
    editOrDeleteSales: false,
    adjustStock: false,
    manageDebtsAndExpenses: false,
    deleteRecords: false,
  },
  stock_clerk: {
    viewDashboard: false,
    usePos: false,
    viewProducts: true,
    useBarcodes: true,
    viewPurchases: true,
    viewStock: true,
    viewDebts: false,
    viewExpenses: false,
    viewDelivery: true,
    viewReports: false,
    switchBranches: false,
    viewSettings: false,
    viewCostAndProfit: false,
    manageProducts: true,
    deleteProducts: false,
    giveDiscounts: false,
    editOrDeleteSales: false,
    adjustStock: true,
    manageDebtsAndExpenses: false,
    deleteRecords: false,
  },
  manager: {
    viewDashboard: true,
    usePos: true,
    viewProducts: true,
    useBarcodes: true,
    viewPurchases: true,
    viewStock: true,
    viewDebts: true,
    viewExpenses: true,
    viewDelivery: true,
    viewReports: true,
    switchBranches: true,
    viewSettings: false,
    viewCostAndProfit: false,
    manageProducts: true,
    deleteProducts: false,
    giveDiscounts: true,
    editOrDeleteSales: true,
    adjustStock: true,
    manageDebtsAndExpenses: true,
    deleteRecords: false,
  },
  full_staff: {
    viewDashboard: true,
    usePos: true,
    viewProducts: true,
    useBarcodes: true,
    viewPurchases: true,
    viewStock: true,
    viewDebts: true,
    viewExpenses: true,
    viewDelivery: true,
    viewReports: true,
    switchBranches: true,
    viewSettings: false,
    viewCostAndProfit: true,
    manageProducts: true,
    deleteProducts: true,
    giveDiscounts: true,
    editOrDeleteSales: true,
    adjustStock: true,
    manageDebtsAndExpenses: true,
    deleteRecords: true,
  },
};

export interface ShopStaffMember {
  id: string;
  ownerId: string;
  name: string;
  position: string;
  pinHash?: string;
  active: boolean;
  permissions: StaffPermissions;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ShopBranch {
  shopId: string;
  ownerId: string;
  shopName: string;
  shopSubtitle: string;
  phone: string;
  address: string;
  defaultMarginPercent: number;
  isMain: boolean;
}

export type AccessGateStatus =
  | 'loading'
  | 'unauthenticated'
  | 'needs_pass'
  | 'expired'
  | 'revoked'
  | 'device_limit'
  | 'granted';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  provider: 'supabase' | 'firebase';
}

export interface AccessPass {
  code: string;
  label: string;
  note: string;
  status: 'active' | 'revoked';
  durationDays: number;
  expiresAtMs: number;
  subscriptionExpiryMs?: number;
  maxDevices: number;
  boundDevices: string[];
  assignedUid: string;
  assignedEmail: string;
  createdBy: string;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface UserLicense {
  userId: string;
  email: string;
  displayName: string;
  passCode: string;
  label: string;
  status: 'active' | 'revoked';
  expiresAtMs: number;
  subscriptionExpiryMs?: number;
  maxDevices: number;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export type PaymentMethod = 'cash' | 'kbzpay' | 'wavepay' | 'credit';

export interface ShopSettings {
  ownerId: string;
  shopName: string;
  shopSubtitle: string;
  phone: string;
  address: string;
  receiptFooter: string;
  currency: 'MMK';
  defaultMarginPercent: number;
  telegramEnabled: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  adminPinHash?: string;
  enableExpiryTracking?: boolean;
  expiryAlertDays?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  ownerId: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  marginPercent: number;
  sellPrice: number;
  stock: number;
  minStock: number;
  imageUrl?: string;
  purchaseDate?: string; // YYYY-MM-DD
  expiryDate?: string;   // YYYY-MM-DD
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaleItem {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  qty: number;
  costPrice: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Sale {
  id: string;
  ownerId: string;
  voucherNo: string;
  date: string; // YYYY-MM-DD
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod;
  items: SaleItem[];
  subtotal: number;
  discount: number;
  total: number;
  totalCost: number;
  profit: number;
  paidAmount: number;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PurchaseItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  costPrice: number;
  lineTotal: number;
  purchaseMode?: 'retail' | 'wholesale';
  packCount?: number;
  unitsPerPack?: number;
  packCost?: number;
  wholesaleDiscount?: number;
  expiryDate?: string; // YYYY-MM-DD
}

export interface Purchase {
  id: string;
  ownerId: string;
  refNo: string;
  date: string; // YYYY-MM-DD
  supplierName: string;
  items: PurchaseItem[];
  totalAmount: number;
  paidAmount: number;
  status: 'paid' | 'credit';
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockLog {
  id: string;
  ownerId: string;
  productId: string;
  productName: string;
  type: 'in' | 'out' | 'adjust';
  quantity: number;
  previousStock: number;
  newStock: number;
  reason: string;
  date: string; // YYYY-MM-DD
  createdAt?: unknown;
}

export interface Debt {
  id: string;
  ownerId: string;
  type: 'receivable' | 'payable';
  partyName: string;
  phone: string;
  referenceNo: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate: string; // YYYY-MM-DD
  status: 'pending' | 'partial' | 'settled';
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  ownerId: string;
  date: string; // YYYY-MM-DD
  category: string;
  title: string;
  amount: number;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DeliveryStatus = 'pending' | 'dispatched' | 'delivered' | 'cancelled';

export interface Delivery {
  id: string;
  ownerId: string;
  voucherNo: string;
  date: string; // YYYY-MM-DD
  customerName: string;
  phone: string;
  address: string;
  courierName: string;
  deliveryFee: number;
  codAmount: number;
  status: DeliveryStatus;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PosBackupPayload {
  version: string;
  exportedAt: string;
  sourceShopId?: string;
  shop: Omit<ShopSettings, 'ownerId' | 'createdAt' | 'updatedAt'>;
  products: Omit<Product, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  sales: Omit<Sale, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  purchases: Omit<Purchase, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  stockLogs: Omit<StockLog, 'ownerId' | 'createdAt'>[];
  debts: Omit<Debt, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  expenses: Omit<Expense, 'ownerId' | 'createdAt' | 'updatedAt'>[];
  deliveries: Omit<Delivery, 'ownerId' | 'createdAt' | 'updatedAt'>[];
}

// Defensive payload truncation & sanitization matching firebase-blueprint.json verbatim
export function clampString(val: unknown, maxLength: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLength);
}

export function clampNumber(val: unknown, min = 0, max = 1000000000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeId(val: string): string {
  const cleaned = val.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

export function sanitizeDate(val: string): string {
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(val)) return val;
  return new Date().toISOString().slice(0, 10);
}

export function sanitizeOptionalDate(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(trimmed) ? trimmed : '';
}

export function getShopOwnerUid(shopId: string): string {
  const idx = shopId.indexOf('__br_');
  return idx > 0 ? shopId.slice(0, idx) : shopId;
}

export function isBranchShopId(shopId: string): boolean {
  const parts = shopId.split('__br_');
  return parts.length === 2 && parts[0].length > 0 && parts[1].length > 0;
}

export function isOwnedShopId(shopId: string, ownerUid: string): boolean {
  if (!ownerUid || !shopId) return false;
  if (shopId === ownerUid) return true;
  const parts = shopId.split('__br_');
  return parts.length === 2 && parts[0] === ownerUid && parts[1].length >= 1;
}

export function createBranchShopId(ownerUid: string): string {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 16);
  const safeOwner = ownerUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) || 'shop';
  return `${safeOwner}__br_${suffix}`;
}

