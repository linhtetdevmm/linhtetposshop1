import { jsPDF } from 'jspdf';
import type { Product } from '../types/pos';
import { formatMMK } from './format';

/**
 * Standard ISO/IEC 15417 Code 128 patterns (indices 0..106) matching ZXing Code128Reader.
 */
const CODE128_PATTERNS: readonly number[][] = [
  [2, 1, 2, 2, 2, 2],
  [2, 2, 2, 1, 2, 2],
  [2, 2, 2, 2, 2, 1],
  [1, 2, 1, 2, 2, 3],
  [1, 2, 1, 3, 2, 2],
  [1, 3, 1, 2, 2, 2],
  [1, 2, 2, 2, 1, 3],
  [1, 2, 2, 3, 1, 2],
  [1, 3, 2, 2, 1, 2],
  [2, 2, 1, 2, 1, 3],
  [2, 2, 1, 3, 1, 2],
  [2, 3, 1, 2, 1, 2],
  [1, 1, 2, 2, 3, 2],
  [1, 2, 2, 1, 3, 2],
  [1, 2, 2, 2, 3, 1],
  [1, 1, 3, 2, 2, 2],
  [1, 2, 3, 1, 2, 2],
  [1, 2, 3, 2, 2, 1],
  [2, 2, 3, 2, 1, 1],
  [2, 2, 1, 1, 3, 2],
  [2, 2, 1, 2, 3, 1],
  [2, 1, 3, 2, 1, 2],
  [2, 2, 3, 1, 1, 2],
  [3, 1, 2, 1, 3, 1],
  [3, 1, 1, 2, 2, 2],
  [3, 2, 1, 1, 2, 2],
  [3, 2, 1, 2, 2, 1],
  [3, 1, 2, 2, 1, 2],
  [3, 2, 2, 1, 1, 2],
  [3, 2, 2, 2, 1, 1],
  [2, 1, 2, 1, 2, 3],
  [2, 1, 2, 3, 2, 1],
  [2, 3, 2, 1, 2, 1],
  [1, 1, 1, 3, 2, 3],
  [1, 3, 1, 1, 2, 3],
  [1, 3, 1, 3, 2, 1],
  [1, 1, 2, 3, 1, 3],
  [1, 3, 2, 1, 1, 3],
  [1, 3, 2, 3, 1, 1],
  [2, 1, 1, 3, 1, 3],
  [2, 3, 1, 1, 1, 3],
  [2, 3, 1, 3, 1, 1],
  [1, 1, 2, 1, 3, 3],
  [1, 1, 2, 3, 3, 1],
  [1, 3, 2, 1, 3, 1],
  [1, 1, 3, 1, 2, 3],
  [1, 1, 3, 3, 2, 1],
  [1, 3, 3, 1, 2, 1],
  [3, 1, 3, 1, 2, 1],
  [2, 1, 1, 3, 3, 1],
  [2, 3, 1, 1, 3, 1],
  [2, 1, 3, 1, 1, 3],
  [2, 1, 3, 3, 1, 1],
  [2, 1, 3, 1, 3, 1],
  [3, 1, 1, 1, 2, 3],
  [3, 1, 1, 3, 2, 1],
  [3, 3, 1, 1, 2, 1],
  [3, 1, 2, 1, 1, 3],
  [3, 1, 2, 3, 1, 1],
  [3, 3, 2, 1, 1, 1],
  [3, 1, 4, 1, 1, 1],
  [2, 2, 1, 4, 1, 1],
  [4, 3, 1, 1, 1, 1],
  [1, 1, 1, 2, 2, 4],
  [1, 1, 1, 4, 2, 2],
  [1, 2, 1, 1, 2, 4],
  [1, 2, 1, 4, 2, 1],
  [1, 4, 1, 1, 2, 2],
  [1, 4, 1, 2, 2, 1],
  [1, 1, 2, 2, 1, 4],
  [1, 1, 2, 4, 1, 2],
  [1, 2, 2, 1, 1, 4],
  [1, 2, 2, 4, 1, 1],
  [1, 4, 2, 1, 1, 2],
  [1, 4, 2, 2, 1, 1],
  [2, 4, 1, 2, 1, 1],
  [2, 2, 1, 1, 1, 4],
  [4, 1, 3, 1, 1, 1],
  [2, 4, 1, 1, 1, 2],
  [1, 3, 4, 1, 1, 1],
  [1, 1, 1, 2, 4, 2],
  [1, 2, 1, 1, 4, 2],
  [1, 2, 1, 2, 4, 1],
  [1, 1, 4, 2, 1, 2],
  [1, 2, 4, 1, 1, 2],
  [1, 2, 4, 2, 1, 1],
  [4, 1, 1, 2, 1, 2],
  [4, 2, 1, 1, 1, 2],
  [4, 2, 1, 2, 1, 1],
  [2, 1, 2, 1, 4, 1],
  [2, 1, 4, 1, 2, 1],
  [4, 1, 2, 1, 2, 1],
  [1, 1, 1, 1, 4, 3],
  [1, 1, 1, 3, 4, 1],
  [1, 3, 1, 1, 4, 1],
  [1, 1, 4, 1, 1, 3],
  [1, 1, 4, 3, 1, 1],
  [4, 1, 1, 1, 1, 3],
  [4, 1, 1, 3, 1, 1],
  [1, 1, 3, 1, 4, 1],
  [1, 1, 4, 1, 3, 1],
  [3, 1, 1, 1, 4, 1],
  [4, 1, 1, 1, 3, 1],
  [2, 1, 1, 4, 1, 2],
  [2, 1, 1, 2, 1, 4],
  [2, 1, 1, 2, 3, 2],
  [2, 3, 3, 1, 1, 1, 2],
];

const START_B = 104;
const STOP_CODE = 106;
const QUIET_ZONE_MODULES = 10;

export interface EncodedBarcode {
  text: string;
  bars: { x: number; width: number }[];
  totalModules: number;
}

export function normalizeBarcodeText(raw: string, fallback = 'SKU-0001'): string {
  const ascii = raw
    .trim()
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('')
    .slice(0, 40);
  if (ascii.length > 0) return ascii;

  const fallbackAscii = fallback
    .trim()
    .split('')
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('')
    .slice(0, 40);
  return fallbackAscii || 'SKU-0001';
}

export function encodeCode128B(rawText: string, fallback = 'SKU-0001'): EncodedBarcode {
  const text = normalizeBarcodeText(rawText, fallback);
  const symbols: number[] = [START_B];
  let checksum = START_B;

  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    symbols.push(val);
    checksum += val * (i + 1);
  }
  symbols.push(checksum % 103);
  symbols.push(STOP_CODE);

  const bars: { x: number; width: number }[] = [];
  let cursor = QUIET_ZONE_MODULES;

  for (const sym of symbols) {
    const pattern = CODE128_PATTERNS[sym] || CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j++) {
      const w = pattern[j];
      if (j % 2 === 0) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  return {
    text,
    bars,
    totalModules: cursor + QUIET_ZONE_MODULES,
  };
}

export interface StickerRenderOptions {
  shopName: string;
  showShopName: boolean;
  showPrice: boolean;
  size: 'compact' | 'standard';
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export async function renderProductStickerDataUrl(
  product: Product,
  options: StickerRenderOptions
): Promise<{ dataUrl: string; widthPx: number; heightPx: number }> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const isCompact = options.size === 'compact';
  const widthPx = isCompact ? 540 : 720;
  const heightPx = isCompact ? 340 : 440;

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  // Crisp white sticker background + subtle border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, widthPx - 8, heightPx - 8);

  const padX = isCompact ? 28 : 38;
  const innerWidth = widthPx - padX * 2;
  let y = isCompact ? 34 : 44;

  // Optional Shop Name Header
  if (options.showShopName && options.shopName.trim()) {
    ctx.fillStyle = '#1e3a8a';
    ctx.font = `700 ${isCompact ? 20 : 24}px "PaOhMyanmarPyum", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(fitText(ctx, options.shopName.trim(), innerWidth), widthPx / 2, y);
    y += isCompact ? 28 : 34;
  }

  // Product Name
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 ${isCompact ? 24 : 30}px "PaOhMyanmarPyum", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(fitText(ctx, product.name, innerWidth), widthPx / 2, y);
  y += isCompact ? 18 : 22;

  // Barcode Bars (integer module width for razor-sharp scanning)
  const encoded = encodeCode128B(product.sku || product.id, product.id);
  const availBarWidth = innerWidth;
  const modulePx = Math.max(2, Math.floor(availBarWidth / encoded.totalModules));
  const barcodeDrawWidth = encoded.totalModules * modulePx;
  const startX = Math.round((widthPx - barcodeDrawWidth) / 2);

  const footerSpace = options.showPrice ? (isCompact ? 86 : 108) : isCompact ? 48 : 62;
  const barHeight = Math.max(84, heightPx - y - footerSpace);

  ctx.fillStyle = '#000000';
  for (const bar of encoded.bars) {
    ctx.fillRect(startX + bar.x * modulePx, y, bar.width * modulePx, barHeight);
  }

  // Human-readable SKU below bars
  y += barHeight + (isCompact ? 26 : 32);
  ctx.fillStyle = '#0f172a';
  ctx.font = `600 ${isCompact ? 22 : 26}px "PaOhMyanmarPyum", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(encoded.text, widthPx / 2, y);

  // Optional MMK Sell Price Footer
  if (options.showPrice) {
    y += isCompact ? 34 : 42;
    ctx.fillStyle = '#1e3a8a';
    ctx.font = `700 ${isCompact ? 26 : 32}px "PaOhMyanmarPyum", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(formatMMK(product.sellPrice), widthPx / 2, y);
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPx,
    heightPx,
  };
}

export async function downloadProductBarcodePng(
  product: Product,
  options: StickerRenderOptions
): Promise<void> {
  const { dataUrl } = await renderProductStickerDataUrl(product, options);
  const safeName = (product.sku || product.name || 'barcode')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${safeName}-barcode.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function downloadSingleBarcodePdf(
  product: Product,
  options: StickerRenderOptions
): Promise<void> {
  const { dataUrl } = await renderProductStickerDataUrl(product, options);
  const labelW = options.size === 'compact' ? 45 : 58;
  const labelH = options.size === 'compact' ? 28 : 36;
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [labelW, labelH],
  });
  pdf.addImage(dataUrl, 'PNG', 1, 1, labelW - 2, labelH - 2);
  const safeName = (product.sku || product.name || 'barcode')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 48);
  pdf.save(`${safeName}-barcode.pdf`);
}

export async function downloadBarcodeSheetPdf(
  entries: { product: Product; copies: number }[],
  options: StickerRenderOptions
): Promise<void> {
  const activeEntries = entries.filter((e) => e.copies > 0);
  if (activeEntries.length === 0) return;

  // Render each unique product sticker once for fast multi-copy PDF generation
  const renderedMap = new Map<string, string>();
  for (const entry of activeEntries) {
    if (!renderedMap.has(entry.product.id)) {
      const { dataUrl } = await renderProductStickerDataUrl(entry.product, options);
      renderedMap.set(entry.product.id, dataUrl);
    }
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 10;
  const marginY = 10;
  const gapX = 4;
  const gapY = 4;
  const cols = options.size === 'compact' ? 4 : 3;
  const rows = options.size === 'compact' ? 9 : 7;
  const cellW = (pageW - marginX * 2 - gapX * (cols - 1)) / cols;
  const cellH = (pageH - marginY * 2 - gapY * (rows - 1)) / rows;
  const perPage = cols * rows;

  let slotIndex = 0;

  for (const entry of activeEntries) {
    const img = renderedMap.get(entry.product.id);
    if (!img) continue;

    for (let c = 0; c < entry.copies; c++) {
      if (slotIndex > 0 && slotIndex % perPage === 0) {
        pdf.addPage();
      }
      const pageSlot = slotIndex % perPage;
      const col = pageSlot % cols;
      const row = Math.floor(pageSlot / cols);
      const x = marginX + col * (cellW + gapX);
      const y = marginY + row * (cellH + gapY);

      pdf.addImage(img, 'PNG', x, y, cellW, cellH);
      slotIndex += 1;
    }
  }

  const dateTag = new Date().toISOString().slice(0, 10);
  pdf.save(`Lin-Pos-Barcodes-${dateTag}.pdf`);
}
