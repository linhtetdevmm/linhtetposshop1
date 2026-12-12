import { BrowserQRCodeSvgWriter } from '@zxing/browser';

const qrWriter = new BrowserQRCodeSvgWriter();

/**
 * Generates an inline scannable QR SVG string for KPay / WavePay payment payloads.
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

/**
 * Builds a clean PNG data URL from either an uploaded QR image or a generated QR SVG,
 * allowing customers to save the KPay / WavePay QR directly to their gallery.
 */
export function downloadQrImage(options: {
  filename: string;
  customImageUrl?: string;
  payload: string;
  title: string;
  accountLine: string;
}): void {
  if (options.customImageUrl) {
    const link = document.createElement('a');
    link.href = options.customImageUrl;
    link.download = options.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = options.filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
  };
  img.src = url;
}
