export function formatPrice(amount: number, currency = "$"): string {
  const formatted = Number.isInteger(amount)
    ? amount.toLocaleString()
    : amount.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

  const clean = currency.trim();
  if (!clean) return formatted;
  if (/^[a-zA-Z]{2,}$/.test(clean)) {
    return `${formatted} ${clean}`;
  }
  return `${clean}${formatted}`;
}
