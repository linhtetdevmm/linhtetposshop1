import React, { useMemo, useState } from 'react';
import {
  Copy,
  FileDown,
  FileText,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
} from 'lucide-react';
import type { Product } from '../../types/pos';
import { usePos } from '../../context/PosContext';
import { useT } from '../../i18n/translations';
import { formatMMK } from '../../lib/format';
import { sanitizeProductImageUrl } from '../../lib/imageUtils';
import {
  downloadBarcodeSheetPdf,
  downloadProductBarcodePng,
  downloadSingleBarcodePdf,
  encodeCode128B,
  type StickerRenderOptions,
} from '../../lib/barcodeGenerator';

const BarcodeSvgPreview: React.FC<{ code: string; fallback: string }> = ({ code, fallback }) => {
  const encoded = useMemo(() => encodeCode128B(code, fallback), [code, fallback]);
  return (
    <div className="w-full bg-white border border-titanium-200 rounded-lg px-3 py-2 flex flex-col items-center justify-center">
      <svg
        viewBox={`0 0 ${encoded.totalModules} 44`}
        className="w-full max-w-[230px] h-12"
        preserveAspectRatio="none"
        role="img"
        aria-label={encoded.text}
      >
        <rect x={0} y={0} width={encoded.totalModules} height={44} fill="#ffffff" />
        {encoded.bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={2}
            width={bar.width}
            height={40}
            fill="#000000"
          />
        ))}
      </svg>
      <span className="mt-1 text-[11px] font-mono-num font-semibold tracking-wider text-titanium-900">
        {encoded.text}
      </span>
    </div>
  );
};

export const BarcodesView: React.FC = () => {
  const { products, shop, lang, showToast } = usePos();
  const t = useT(lang);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [showShopName, setShowShopName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [labelSize, setLabelSize] = useState<'compact' | 'standard'>('standard');
  const [copiesMap, setCopiesMap] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exportingSheet, setExportingSheet] = useState(false);

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['ALL', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'ALL' || p.category === selectedCategory;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [products, search, selectedCategory]);

  const stickerOptions: StickerRenderOptions = useMemo(
    () => ({
      shopName: shop.shopName || 'Lin Pos System',
      showShopName,
      showPrice,
      size: labelSize,
    }),
    [shop.shopName, showShopName, showPrice, labelSize]
  );

  const totalSelectedCopies = useMemo(
    () =>
      products.reduce((sum, p) => sum + Math.max(0, copiesMap[p.id] || 0), 0),
    [products, copiesMap]
  );

  const setProductCopies = (id: string, next: number) => {
    const clamped = Math.max(0, Math.min(200, Math.round(next)));
    setCopiesMap((prev) => {
      if (clamped === 0) {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      }
      return { ...prev, [id]: clamped };
    });
  };

  const handleSelectAllOne = () => {
    const next: Record<string, number> = { ...copiesMap };
    filteredProducts.forEach((p) => {
      next[p.id] = Math.max(1, next[p.id] || 0);
    });
    setCopiesMap(next);
  };

  const handleClearAll = () => {
    setCopiesMap({});
  };

  const handleCopySku = async (product: Product) => {
    const code = (product.sku || product.id).trim();
    try {
      await navigator.clipboard.writeText(code);
      showToast(`${t('barcodeCopied')}: ${code}`);
    } catch {
      showToast(code, 'info');
    }
  };

  const handleDownloadPng = async (product: Product) => {
    if (busyId) return;
    setBusyId(`${product.id}:png`);
    try {
      await downloadProductBarcodePng(product, stickerOptions);
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadPdf = async (product: Product) => {
    if (busyId) return;
    setBusyId(`${product.id}:pdf`);
    try {
      await downloadSingleBarcodePdf(product, stickerOptions);
    } finally {
      setBusyId(null);
    }
  };

  const handleExportSheet = async () => {
    if (totalSelectedCopies === 0 || exportingSheet) return;
    setExportingSheet(true);
    try {
      const entries = products
        .map((product) => ({
          product,
          copies: Math.max(0, copiesMap[product.id] || 0),
        }))
        .filter((e) => e.copies > 0);
      await downloadBarcodeSheetPdf(entries, stickerOptions);
      showToast(
        lang === 'my'
          ? `A4 Sticker PDF (${totalSelectedCopies} ခု) ထုတ်ပြီးပါပြီ။`
          : `Exported A4 sticker PDF (${totalSelectedCopies} labels).`
      );
    } finally {
      setExportingSheet(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Search, Label Options & Bulk A4 PDF Export */}
      <div className="bg-white dark:bg-titanium-900 border border-titanium-200/90 dark:border-titanium-800 rounded-xl p-4 space-y-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-titanium-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className="w-full pl-9 pr-3 py-2 text-sm bg-titanium-50 dark:bg-titanium-950 border border-titanium-200 dark:border-titanium-700 rounded-lg focus:outline-none focus:border-burgundy-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllOne}
              disabled={filteredProducts.length === 0}
              className="px-3 py-2 text-xs font-medium text-titanium-700 dark:text-titanium-200 bg-titanium-100 dark:bg-titanium-800 hover:bg-titanium-200 dark:hover:bg-titanium-700 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap"
            >
              {t('barcodeSelectAll')}
            </button>
            {totalSelectedCopies > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 rounded-lg transition-colors whitespace-nowrap"
              >
                {t('barcodeClearAll')}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportSheet}
              disabled={totalSelectedCopies === 0 || exportingSheet}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 disabled:opacity-45 rounded-lg shadow-xs transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              {exportingSheet
                ? '...'
                : `${t('barcodeExportSheet')} (${totalSelectedCopies})`}
            </button>
          </div>
        </div>

        {/* Category Pills + Sticker Customization Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-titanium-100 dark:border-titanium-800">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-burgundy-700 dark:bg-burgundy-600 text-white shadow-xs'
                    : 'bg-titanium-100 dark:bg-titanium-800 text-titanium-700 dark:text-titanium-300 hover:bg-titanium-200 dark:hover:bg-titanium-700'
                }`}
              >
                {cat === 'ALL' ? t('allCategories') : cat}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-titanium-700 dark:text-titanium-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showShopName}
                onChange={(e) => setShowShopName(e.target.checked)}
                className="rounded border-titanium-300 dark:border-titanium-700 accent-burgundy-700"
              />
              <span>{t('barcodeShowShop')}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showPrice}
                onChange={(e) => setShowPrice(e.target.checked)}
                className="rounded border-titanium-300 dark:border-titanium-700 accent-burgundy-700"
              />
              <span>{t('barcodeShowPrice')}</span>
            </label>

            <div className="inline-flex items-center gap-1 p-0.5 bg-titanium-100 dark:bg-titanium-800 rounded-lg">
              <button
                type="button"
                onClick={() => setLabelSize('compact')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  labelSize === 'compact'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                    : 'text-titanium-600 dark:text-titanium-400'
                }`}
              >
                {t('barcodeCompact')}
              </button>
              <button
                type="button"
                onClick={() => setLabelSize('standard')}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  labelSize === 'standard'
                    ? 'bg-white dark:bg-titanium-900 text-burgundy-800 dark:text-burgundy-200 shadow-xs'
                    : 'text-titanium-600 dark:text-titanium-400'
                }`}
              >
                {t('barcodeStandard')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Product Barcode Grid */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white dark:bg-titanium-900 border border-titanium-200 dark:border-titanium-800 rounded-xl p-10 text-center text-sm text-titanium-500 dark:text-titanium-400">
          {t('barcodeEmpty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredProducts.map((product) => {
            const safeImg = sanitizeProductImageUrl(product.imageUrl);
            const copies = copiesMap[product.id] || 0;
            const pngBusy = busyId === `${product.id}:png`;
            const pdfBusy = busyId === `${product.id}:pdf`;

            return (
              <div
                key={product.id}
                className={`bg-white dark:bg-titanium-900 border rounded-xl p-4 space-y-3 shadow-xs transition-colors ${
                  copies > 0
                    ? 'border-burgundy-600 dark:border-burgundy-500 ring-1 ring-burgundy-600/20'
                    : 'border-titanium-200/90 dark:border-titanium-800'
                }`}
              >
                {/* Product Header */}
                <div className="flex items-start gap-2.5">
                  <div className="w-10 h-10 rounded-lg border border-titanium-200 dark:border-titanium-700 bg-titanium-50 dark:bg-titanium-950 overflow-hidden flex items-center justify-center shrink-0">
                    {safeImg ? (
                      <img
                        src={safeImg}
                        alt={product.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-4 h-4 text-titanium-300 dark:text-titanium-600" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-titanium-900 dark:text-titanium-50 truncate">
                      {product.name}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-titanium-500 dark:text-titanium-400 mt-0.5">
                      <span className="truncate">{product.category} · {product.unit}</span>
                      <span className="font-mono-num font-bold text-burgundy-800 dark:text-burgundy-300 shrink-0">
                        {formatMMK(product.sellPrice)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Live Sticker Preview Card */}
                <div className="bg-titanium-50 dark:bg-titanium-950 border border-titanium-200/80 dark:border-titanium-800 rounded-lg p-2.5 space-y-1.5 text-center">
                  {showShopName && shop.shopName && (
                    <div className="text-[10px] font-bold text-burgundy-800 dark:text-burgundy-300 truncate">
                      {shop.shopName}
                    </div>
                  )}
                  <BarcodeSvgPreview
                    code={product.sku || product.id}
                    fallback={product.id}
                  />
                  {showPrice && (
                    <div className="text-xs font-mono-num font-bold text-titanium-900 dark:text-titanium-100">
                      {formatMMK(product.sellPrice)}
                    </div>
                  )}
                </div>

                {/* Single Export Actions + Multi-Copy Selector */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-titanium-100 dark:border-titanium-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopySku(product)}
                      title={t('barcodeCopySku')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-titanium-700 dark:text-titanium-300 bg-titanium-100 dark:bg-titanium-800 hover:bg-titanium-200 dark:hover:bg-titanium-700 rounded-lg transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      SKU
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPng(product)}
                      disabled={Boolean(busyId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-burgundy-800 dark:text-burgundy-200 bg-burgundy-50 dark:bg-burgundy-950/70 border border-burgundy-200 dark:border-burgundy-800 hover:bg-burgundy-100 dark:hover:bg-burgundy-900/60 disabled:opacity-45 rounded-lg transition-colors"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {pngBusy ? '...' : t('barcodeDownloadPng')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(product)}
                      disabled={Boolean(busyId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-burgundy-700 hover:bg-burgundy-800 dark:bg-burgundy-600 dark:hover:bg-burgundy-500 disabled:opacity-45 rounded-lg transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {pdfBusy ? '...' : t('barcodeDownloadPdf')}
                    </button>
                  </div>

                  {/* Sheet Copies Counter */}
                  <div
                    className="inline-flex items-center gap-1 bg-titanium-100 dark:bg-titanium-800 rounded-lg p-0.5"
                    title={t('barcodeCopies')}
                  >
                    <button
                      type="button"
                      onClick={() => setProductCopies(product.id, copies - 1)}
                      disabled={copies <= 0}
                      className="w-6 h-6 flex items-center justify-center rounded-md text-titanium-700 dark:text-titanium-200 hover:bg-white dark:hover:bg-titanium-700 disabled:opacity-35"
                      aria-label="Decrease copies"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={copies}
                      onChange={(e) =>
                        setProductCopies(product.id, Number(e.target.value) || 0)
                      }
                      aria-label={t('barcodeCopies')}
                      className="w-9 text-center text-xs font-mono-num font-semibold bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setProductCopies(product.id, copies + 1)}
                      className="w-6 h-6 flex items-center justify-center rounded-md text-titanium-700 dark:text-titanium-200 hover:bg-white dark:hover:bg-titanium-700"
                      aria-label="Increase copies"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
