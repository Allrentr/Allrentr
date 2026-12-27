export type PromoTargetPages = 'all' | 'listings' | 'landing';
export type BannerDisplayMode = 'carousel' | 'popup' | 'both';

export interface PromoScheduleFields {
  active?: boolean;
  start_at?: string | null;
  end_at?: string | null;
  target_pages?: string | null;
  max_impressions?: number | null;
  repeat_interval_minutes?: number | null;
  start_delay_seconds?: number | null;
}

const STORAGE_PREFIX = 'allrentr_promo_seen_';

interface SeenRecord {
  count: number;
  lastShownAt: number;
}

export function isWithinSchedule(item: PromoScheduleFields, nowMs = Date.now()): boolean {
  if (item.start_at) {
    const startMs = new Date(item.start_at).getTime();
    if (!Number.isNaN(startMs) && nowMs < startMs) return false;
  }
  if (item.end_at) {
    const endMs = new Date(item.end_at).getTime();
    if (!Number.isNaN(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function matchesTargetPage(targetPages: string | null | undefined, pathname: string): boolean {
  // Never show promo popups on admin or auth routes
  if (
    pathname.startsWith('/admin') ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/reset-password' ||
    pathname === '/auth/callback'
  ) {
    return false;
  }

  const target = (targetPages || 'listings') as PromoTargetPages;
  if (target === 'all') return true;
  if (target === 'landing') return pathname === '/';
  // Default: 'listings'
  return pathname === '/listings' || pathname.startsWith('/listings/');
}

export function getSeenRecord(key: string): SeenRecord {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return { count: 0, lastShownAt: 0 };
    const parsed = JSON.parse(raw);
    return {
      count: Number(parsed?.count) || 0,
      lastShownAt: Number(parsed?.lastShownAt) || 0,
    };
  } catch {
    return { count: 0, lastShownAt: 0 };
  }
}

export function recordPromoImpression(key: string): void {
  try {
    const prev = getSeenRecord(key);
    const next: SeenRecord = {
      count: prev.count + 1,
      lastShownAt: Date.now(),
    };
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function canShowPromo(key: string, item: PromoScheduleFields, nowMs = Date.now()): boolean {
  if (!isWithinSchedule(item, nowMs)) return false;

  const maxImpressions = item.max_impressions ?? 1; // 0 = unlimited
  const repeatMinutes = item.repeat_interval_minutes ?? 60; // 0 = no cooldown
  const record = getSeenRecord(key);

  if (maxImpressions > 0 && record.count >= maxImpressions) {
    return false;
  }

  if (record.lastShownAt > 0 && repeatMinutes > 0) {
    const elapsedMs = nowMs - record.lastShownAt;
    if (elapsedMs < repeatMinutes * 60 * 1000) {
      return false;
    }
  }

  return true;
}

export function clearAllPromoImpressions(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    sessionStorage.removeItem('hasSeenAd');
  } catch {
    // Ignore storage errors
  }
}

export function normalizeVideoEmbedUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '');

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return id ? `https://www.youtube.com/embed/${id}` : trimmed;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (parsed.pathname.startsWith('/embed/')) return trimmed;
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}`;
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/shorts/')[1]?.split('/')[0];
        return id ? `https://www.youtube.com/embed/${id}` : trimmed;
      }
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function isMissingColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('could not find') && msg.includes('column') ||
    msg.includes('does not exist') && msg.includes('column')
  );
}

export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDatetimeLocalValue(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

