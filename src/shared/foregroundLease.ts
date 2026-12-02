export type ForegroundLease = { tabId: number | null; changedAt: number };

export function isYouTube(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && (parsed.hostname === 'youtube.com' || parsed.hostname.endsWith('.youtube.com'));
  } catch { return false; }
}

export function nextForegroundLease(
  tab: { id?: number; url?: string; active?: boolean } | undefined,
  windowFocused: boolean, previous: ForegroundLease | undefined, now: number,
): ForegroundLease {
  const tabId = tab?.active && windowFocused && isYouTube(tab.url) ? tab.id ?? null : null;
  return previous?.tabId === tabId ? previous : { tabId, changedAt: now };
}
