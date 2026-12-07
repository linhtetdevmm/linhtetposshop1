import type {
  Debt,
  Delivery,
  Expense,
  Product,
  Purchase,
  Sale,
  ShopSettings,
} from '../types/pos';

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl?: string;
  sheets: SheetTabMeta[];
}

export interface ParsedSheetProductInput {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: number;
  marginPercent: number;
  sellPrice: number;
  stock: number;
  minStock: number;
}

async function googleApiJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errObj = json as { error?: { message?: string; status?: string } } | null;
    const msg =
      errObj?.error?.message ||
      (res.status === 401
        ? 'Google session expired. Please sign in with Google again.'
        : `Google API request failed (${res.status}).`);
    const error = new Error(msg) as Error & { status?: number };
    error.status = res.status;
    throw error;
  }

  return (json ?? {}) as T;
}

export async function listGoogleSpreadsheets(
  accessToken: string,
  searchQuery = ''
): Promise<DriveSpreadsheetFile[]> {
  const escapedSearch = searchQuery.trim().replace(/['\\]/g, '');
  const queryParts = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    'trashed=false',
  ];
  if (escapedSearch) {
    queryParts.push(`name contains '${escapedSearch}'`);
  }
  const params = new URLSearchParams({
    q: queryParts.join(' and '),
    fields: 'files(id,name,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const data = await googleApiJson<{ files?: DriveSpreadsheetFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return Array.isArray(data.files) ? data.files : [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const params = new URLSearchParams({
    fields:
      'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))',
  });
  const data = await googleApiJson<{
    spreadsheetId?: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: {
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?${params.toString()}`,
    accessToken
  );

  const sheets: SheetTabMeta[] = (data.sheets || []).map((s, idx) => ({
    sheetId: Number(s.properties?.sheetId ?? idx),
    title: String(s.properties?.title || `Sheet${idx + 1}`),
    rowCount: Number(s.properties?.gridProperties?.rowCount ?? 1000),
    columnCount: Number(s.properties?.gridProperties?.columnCount ?? 26),
  }));

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: String(data.properties?.title || 'Untitled Spreadsheet'),
    spreadsheetUrl: data.spreadsheetUrl,
    sheets,
  };
}

function escapeSheetNameForA1(sheetTitle: string): string {
  const safe = sheetTitle.replace(/'/g, "''");
  return `'${safe}'`;
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rangeA1 = 'A1:Z500'
): Promise<string[][]> {
  const fullRange = `${escapeSheetNameForA1(sheetTitle)}!${rangeA1}`;
  const data = await googleApiJson<{ values?: unknown[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(fullRange)}`,
    accessToken
  );
  if (!Array.isArray(data.values)) return [];
  return data.values.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []
  );
}

const POS_SHEET_TABS = [
  'Products',
  'Sales',
  'Purchases',
  'Expenses',
  'Debts',
  'Deliveries',
] as const;

export async function createPosSpreadsheet(
  accessToken: string,
  title: string
): Promise<SpreadsheetMetadata> {
  const cleanTitle = title.trim().slice(0, 120) || 'Lin Pos System Data';
  const created = await googleApiJson<{
    spreadsheetId?: string;
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: {
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: cleanTitle },
      sheets: POS_SHEET_TABS.map((tabTitle) => ({
        properties: { title: tabTitle },
      })),
    }),
  });

  const sheets: SheetTabMeta[] = (created.sheets || []).map((s, idx) => ({
    sheetId: Number(s.properties?.sheetId ?? idx),
    title: String(s.properties?.title || POS_SHEET_TABS[idx] || `Sheet${idx + 1}`),
    rowCount: Number(s.properties?.gridProperties?.rowCount ?? 1000),
    columnCount: Number(s.properties?.gridProperties?.columnCount ?? 26),
  }));

  return {
    spreadsheetId: String(created.spreadsheetId || ''),
    title: String(created.properties?.title || cleanTitle),
    spreadsheetUrl: created.spreadsheetUrl,
    sheets,
  };
}

export async function syncPosDataToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  payload: {
    shop: ShopSettings;
    products: Product[];
    sales: Sale[];
    purchases: Purchase[];
    expenses: Expense[];
    debts: Debt[];
    deliveries: Delivery[];
  }
): Promise<{ updatedSheets: string[]; totalRowsWritten: number }> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));
  const missingTabs = POS_SHEET_TABS.filter((tab) => !existingTitles.has(tab));

  if (missingTabs.length > 0) {
    await googleApiJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((tabTitle) => ({
            addSheet: { properties: { title: tabTitle } },
          })),
        }),
      }
    );
  }

  // Clear existing POS tabs before writing clean snapshots
  await googleApiJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: POS_SHEET_TABS.map((tab) => `${escapeSheetNameForA1(tab)}!A1:Z10000`),
      }),
    }
  );

  const productsRows: (string | number)[][] = [
    [
      'SKU',
      'Name',
      'Category',
      'Unit',
      'Cost Price (MMK)',
      'Margin (%)',
      'Sell Price (MMK)',
      'Stock',
      'Min Stock',
      'Shop Name',
    ],
    ...payload.products.map((p) => [
      p.sku,
      p.name,
      p.category,
      p.unit,
      p.costPrice,
      p.marginPercent,
      p.sellPrice,
      p.stock,
      p.minStock,
      payload.shop.shopName,
    ]),
  ];

  const salesRows: (string | number)[][] = [
    [
      'Voucher No',
      'Date',
      'Customer',
      'Phone',
      'Payment Method',
      'Items Summary',
      'Subtotal (MMK)',
      'Discount (MMK)',
      'Total (MMK)',
      'Total Cost (MMK)',
      'Profit (MMK)',
      'Paid (MMK)',
      'Note',
    ],
    ...payload.sales.map((s) => [
      s.voucherNo,
      s.date,
      s.customerName,
      s.customerPhone,
      s.paymentMethod,
      s.items.map((it) => `${it.name} x${it.qty}`).join(', '),
      s.subtotal,
      s.discount,
      s.total,
      s.totalCost,
      s.profit,
      s.paidAmount,
      s.note,
    ]),
  ];

  const purchaseRows: (string | number)[][] = [
    [
      'Ref No',
      'Date',
      'Supplier',
      'Items Summary',
      'Total Amount (MMK)',
      'Paid Amount (MMK)',
      'Status',
      'Note',
    ],
    ...payload.purchases.map((p) => [
      p.refNo,
      p.date,
      p.supplierName,
      p.items.map((it) => `${it.name} x${it.qty}`).join(', '),
      p.totalAmount,
      p.paidAmount,
      p.status,
      p.note,
    ]),
  ];

  const expenseRows: (string | number)[][] = [
    ['Date', 'Category', 'Title', 'Amount (MMK)', 'Note'],
    ...payload.expenses.map((e) => [e.date, e.category, e.title, e.amount, e.note]),
  ];

  const debtRows: (string | number)[][] = [
    [
      'Type',
      'Party Name',
      'Phone',
      'Reference No',
      'Total (MMK)',
      'Paid (MMK)',
      'Remaining (MMK)',
      'Due Date',
      'Status',
      'Note',
    ],
    ...payload.debts.map((d) => [
      d.type,
      d.partyName,
      d.phone,
      d.referenceNo,
      d.totalAmount,
      d.paidAmount,
      d.remainingAmount,
      d.dueDate,
      d.status,
      d.note,
    ]),
  ];

  const deliveryRows: (string | number)[][] = [
    [
      'Voucher No',
      'Date',
      'Customer',
      'Phone',
      'Address',
      'Courier',
      'Delivery Fee (MMK)',
      'COD Amount (MMK)',
      'Status',
      'Note',
    ],
    ...payload.deliveries.map((d) => [
      d.voucherNo,
      d.date,
      d.customerName,
      d.phone,
      d.address,
      d.courierName,
      d.deliveryFee,
      d.codAmount,
      d.status,
      d.note,
    ]),
  ];

  const valueData = [
    { range: `${escapeSheetNameForA1('Products')}!A1`, values: productsRows },
    { range: `${escapeSheetNameForA1('Sales')}!A1`, values: salesRows },
    { range: `${escapeSheetNameForA1('Purchases')}!A1`, values: purchaseRows },
    { range: `${escapeSheetNameForA1('Expenses')}!A1`, values: expenseRows },
    { range: `${escapeSheetNameForA1('Debts')}!A1`, values: debtRows },
    { range: `${escapeSheetNameForA1('Deliveries')}!A1`, values: deliveryRows },
  ];

  await googleApiJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueData,
      }),
    }
  );

  const totalRowsWritten =
    payload.products.length +
    payload.sales.length +
    payload.purchases.length +
    payload.expenses.length +
    payload.debts.length +
    payload.deliveries.length;

  return {
    updatedSheets: [...POS_SHEET_TABS],
    totalRowsWritten,
  };
}

function parseSheetNumber(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

export function parseImportedProductsFromSheet(
  rows: string[][]
): ParsedSheetProductInput[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const header = rows[0].map((c) => c.trim().toLowerCase());
  const hasHeader = header.some((h) =>
    ['name', 'product', 'sku', 'item', 'sell', 'price', 'cost', 'stock', 'ပစ္စည်း', 'အမည်'].some(
      (kw) => h.includes(kw)
    )
  );

  const findCol = (keywords: string[], fallbackIdx: number) => {
    if (!hasHeader) return fallbackIdx;
    const found = header.findIndex((h) => keywords.some((kw) => h.includes(kw)));
    return found >= 0 ? found : -1;
  };

  const skuIdx = findCol(['sku', 'code', 'barcode', 'ကုဒ်'], 0);
  const nameIdx = findCol(['name', 'product', 'item', 'title', 'အမည်', 'ပစ္စည်း'], 1);
  const catIdx = findCol(['category', 'group', 'အမျိုးအစား'], 2);
  const unitIdx = findCol(['unit', 'uom', 'ယူနစ်'], 3);
  const costIdx = findCol(['cost', 'buy', 'အရင်း'], 4);
  const marginIdx = findCol(['margin', 'profit%', 'အမြတ်%'], 5);
  const sellIdx = findCol(['sell', 'price', 'retail', 'ရောင်းဈေး'], 6);
  const stockIdx = findCol(['stock', 'qty', 'quantity', 'လက်ကျန်'], 7);
  const minIdx = findCol(['min', 'reorder', 'အနည်းဆုံး'], 8);

  const dataRows = hasHeader ? rows.slice(1) : rows;
  const parsed: ParsedSheetProductInput[] = [];

  dataRows.forEach((row, i) => {
    const rawName = (nameIdx >= 0 ? row[nameIdx] : row[1] ?? row[0] ?? '').trim();
    const rawSku = (skuIdx >= 0 ? row[skuIdx] : '').trim();
    if (!rawName && !rawSku) return;

    const costPrice = Math.max(0, parseSheetNumber(costIdx >= 0 ? row[costIdx] : 0, 0));
    const sellPriceRaw = Math.max(0, parseSheetNumber(sellIdx >= 0 ? row[sellIdx] : 0, 0));
    let marginPercent = Math.max(0, parseSheetNumber(marginIdx >= 0 ? row[marginIdx] : 0, 0));
    const sellPrice =
      sellPriceRaw > 0
        ? sellPriceRaw
        : costPrice > 0
        ? Math.round(costPrice * (1 + marginPercent / 100))
        : 0;
    if (marginPercent === 0 && costPrice > 0 && sellPrice >= costPrice) {
      marginPercent = Math.round(((sellPrice - costPrice) / costPrice) * 10000) / 100;
    }

    parsed.push({
      sku: (rawSku || `GS-${String(i + 1).padStart(3, '0')}`).slice(0, 64),
      name: (rawName || rawSku).slice(0, 140),
      category: (catIdx >= 0 ? row[catIdx] : '').trim().slice(0, 64) || 'General',
      unit: (unitIdx >= 0 ? row[unitIdx] : '').trim().slice(0, 32) || 'pcs',
      costPrice,
      marginPercent,
      sellPrice,
      stock: parseSheetNumber(stockIdx >= 0 ? row[stockIdx] : 0, 0),
      minStock: Math.max(0, parseSheetNumber(minIdx >= 0 ? row[minIdx] : 5, 5)),
    });
  });

  return parsed;
}
