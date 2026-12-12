/**
 * Locale-aware date and number formatting.
 */

import { getIntlTag, type Locale } from './locales/registry.js';

export function formatDateTime(date: Date, locale: Locale): string {
  return date.toLocaleString(getIntlTag(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number, locale: Locale): string {
  const intl = getIntlTag(locale);
  const nf = new Intl.NumberFormat(intl, { maximumFractionDigits: 1 });
  // Units are SI symbols (B/KB/MB/GB/TB) — intentionally not translated;
  // numbers themselves are locale-aware via Intl.NumberFormat.
  const units: Array<[threshold: number, divisor: number, suffix: string]> = [
    [1024 ** 4, 1024 ** 4, 'TB'],
    [1024 ** 3, 1024 ** 3, 'GB'],
    [1024 ** 2, 1024 ** 2, 'MB'],
    [1024, 1024, 'KB'],
  ];
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  for (const [threshold, divisor, suffix] of units) {
    if (safe >= threshold) {
      return `${nf.format(safe / divisor)} ${suffix}`;
    }
  }
  return `${nf.format(safe)} B`;
}
