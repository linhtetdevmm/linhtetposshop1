import { BrowserQRCodeReader, BrowserQRCodeSvgWriter } from '@zxing/browser';
import { compressProductImageFile, sanitizeProductImageUrl } from './imageUtils';

const qrWriter = new BrowserQRCodeSvgWriter();

/**
 * Generates an inline scannable QR SVG string for valid QR payloads.
 */
export function generateQrSvgMarkup(payload: string, size = 220): string {
  const safeText = payload.trim() || '09970340032';
  const svgEl = qrWriter.write(safeText, size, size);
  svgEl.setAttribute('width', String(size));
  svgEl.setAttribute('height', String(size));
  svgEl.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svgEl.setAttribute('style', 'display:block;width:100%;height:100%;background:#ffffff;');
  return new XMLSerializer().serializeToString(svgEl);
}

function loadImageUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to load image.'));
    img.src = src;
  });
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

/**
 * Processes an uploaded KBZPay / WavePay QR screenshot:
 * 1. Scans the full-resolution image with BrowserQRCodeReader to locate & verify the QR code.
 * 2. If detected with bounding points, crops tightly around the QR square (+quiet zone)
 *    so full-screen phone screenshots (e.g. 1080x2400) become a razor-sharp ~560px QR image.
 * 3. Falls back to high-resolution crisp compression (920px) if bounding crop is unavailable.
 */
export async function processUploadedQrImage(file: File): Promise<{
  dataUrl: string;
  detectedText: string;
  cropped: boolean;
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid QR image (PNG, JPG, WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('QR image is too large (max 15 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageUrl(objectUrl);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;

    const reader = new BrowserQRCodeReader();
    let detectedText = '';
    let croppedDataUrl = '';

    try {
      const fullCanvas = document.createElement('canvas');
      const maxScanDim = 1400;
      const scanScale = Math.min(1, maxScanDim / Math.max(natW, natH));
      fullCanvas.width = Math.max(1, Math.round(natW * scanScale));
      fullCanvas.height = Math.max(1, Math.round(natH * scanScale));
      const fCtx = fullCanvas.getContext('2d');
      if (fCtx) {
        fCtx.fillStyle = '#ffffff';
        fCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
        fCtx.drawImage(img, 0, 0, fullCanvas.width, fullCanvas.height);

        const result = reader.decodeFromCanvas(fullCanvas);
        detectedText = (result?.getText() || '').trim();
        const pts = result?.getResultPoints?.() || [];

        if (detectedText && pts.length >= 3) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          pts.forEach((p) => {
            const x = p.getX();
            const y = p.getY();
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          });

          const span = Math.max(maxX - minX, maxY - minY);
          if (span >= 40) {
            // Finder patterns sit slightly inside the outer QR border; add 28% padding around them
            const pad = span * 0.28;
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            const side = span + pad * 2;
            const sx = Math.max(0, Math.round(cx - side / 2));
            const sy = Math.max(0, Math.round(cy - side / 2));
            const sw = Math.min(fullCanvas.width - sx, Math.round(side));
            const sh = Math.min(fullCanvas.height - sy, Math.round(side));

            if (sw >= 60 && sh >= 60) {
              const outSize = 560;
              const cropCanvas = document.createElement('canvas');
              cropCanvas.width = outSize;
              cropCanvas.height = outSize;
              const cCtx = cropCanvas.getContext('2d');
              if (cCtx) {
                cCtx.fillStyle = '#ffffff';
                cCtx.fillRect(0, 0, outSize, outSize);
                const drawSide = outSize - 40;
                cCtx.drawImage(fullCanvas, sx, sy, sw, sh, 20, 20, drawSide, drawSide);

                // Re-verify the cropped QR is 100% scannable
                try {
                  const verify = reader.decodeFromCanvas(cropCanvas);
                  if ((verify?.getText() || '').trim() === detectedText) {
                    const pngUrl = cropCanvas.toDataURL('image/png');
                    const safePng = sanitizeProductImageUrl(pngUrl);
                    if (safePng) {
                      croppedDataUrl = safePng;
                    } else {
                      const jpgUrl = cropCanvas.toDataURL('image/jpeg', 0.92);
                      const safeJpg = sanitizeProductImageUrl(jpgUrl);
                      if (safeJpg) croppedDataUrl = safeJpg;
                    }
                  }
                } catch {
                  // Cropped region missed alignment pattern — fall back to high-res full image below
                }
              }
            }
          }
        }
      }
    } catch {
      // QR decode from screenshot failed (user may still crop/upload manually)
    }

    if (croppedDataUrl) {
      return { dataUrl: croppedDataUrl, detectedText, cropped: true };
    }

    const fallbackUrl = await compressProductImageFile(file, 920, 0.88);
    return { dataUrl: fallbackUrl, detectedText, cropped: false };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Exports a clean PNG QR image (from uploaded custom QR or SVG payload) that saves
 * reliably across Android mobile browsers, iOS, and Desktop for KBZPay / WavePay gallery scan.
 */
export function downloadQrImage(options: {
  filename: string;
  customImageUrl?: string;
  payload: string;
  title: string;
  accountLine: string;
}): void {
  const pngFilename = options.filename.replace(/\.[^.]+$/, '') + '.png';

  if (options.customImageUrl) {
    void loadImageUrl(options.customImageUrl)
      .then((img) => {
        const w = Math.max(480, Math.min(900, img.naturalWidth || 560));
        const h = Math.max(480, Math.min(1100, img.naturalHeight || 560));
        const scale = Math.min(640 / w, 640 / h, 1.5);
        const drawW = Math.round(w * scale);
        const drawH = Math.round(h * scale);

        const canvas = document.createElement('canvas');
        canvas.width = drawW + 48;
        canvas.height = drawH + 116;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(options.title, canvas.width / 2, 36);

        ctx.drawImage(img, 24, 52, drawW, drawH);

        ctx.fillStyle = '#334155';
        ctx.font = 'bold 17px sans-serif';
        ctx.fillText(options.accountLine, canvas.width / 2, drawH + 84);

        ctx.fillStyle = '#64748b';
        ctx.font = '13px sans-serif';
        ctx.fillText('Lin Pos System Payment', canvas.width / 2, drawH + 106);

        canvas.toBlob(
          (blob) => {
            if (blob) {
              triggerBlobDownload(blob, pngFilename);
            }
          },
          'image/png'
        );
      })
      .catch(() => {
        const link = document.createElement('a');
        link.href = options.customImageUrl!;
        link.download = pngFilename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      });
    return;
  }

  const svgMarkup = generateQrSvgMarkup(options.payload, 360);
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 440;
    canvas.height = 510;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(options.title, canvas.width / 2, 38);

      ctx.drawImage(img, 40, 58, 360, 360);

      ctx.fillStyle = '#334155';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(options.accountLine, canvas.width / 2, 452);

      ctx.fillStyle = '#64748b';
      ctx.font = '14px sans-serif';
      ctx.fillText('Lin Pos System Payment QR', canvas.width / 2, 482);

      canvas.toBlob((blob) => {
        if (blob) {
          triggerBlobDownload(blob, pngFilename);
        }
      }, 'image/png');
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
