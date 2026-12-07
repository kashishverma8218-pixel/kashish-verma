export function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  const paddedMins = minutes.toString().padStart(2, '0');
  const paddedSecs = secs.toString().padStart(2, '0');

  if (hours > 0) {
    const paddedHours = hours.toString().padStart(2, '0');
    return `${paddedHours}:${paddedMins}:${paddedSecs}`;
  }

  return `${paddedMins}:${paddedSecs}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || isNaN(bytes)) return 'Unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatLocalizedDate(
  input: Date | number | string | undefined,
  locale = 'en-US',
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }
): string {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  if (isNaN(date.getTime())) return typeof input === 'string' ? input : '';
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return date.toLocaleDateString('en-US', options);
  }
}

export function formatLocalizedRelativeTime(
  timestampMs: number | undefined,
  locale = 'en-US'
): string {
  if (!timestampMs || isNaN(timestampMs)) return '';
  const diffSeconds = Math.round((timestampMs - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);

  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    if (abs < 60) return rtf.format(diffSeconds, 'second');
    if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
    if (abs < 2592000) return rtf.format(Math.round(diffSeconds / 86400), 'day');
    if (abs < 31536000) return rtf.format(Math.round(diffSeconds / 2592000), 'month');
    return rtf.format(Math.round(diffSeconds / 31536000), 'year');
  } catch {
    return formatLocalizedDate(timestampMs, locale);
  }
}

export function formatLocalizedCompactNumber(value: number, locale = 'en-US'): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(locale, {
      notation: 'compact',
      maximumFractionDigits: safe >= 10000 ? 1 : 1,
    }).format(safe);
  } catch {
    return safe.toLocaleString();
  }
}
