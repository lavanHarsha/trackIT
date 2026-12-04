import { isYouTube } from '../shared/foregroundLease';

export const sourceLabels = {
  search: 'Search', subscriptions: 'Subscriptions', saved: 'Watch later', direct: 'Direct link',
  home: 'Home feed', sidebar: 'Suggested video', endscreen: 'End screen', autoplay: 'Autoplay', shorts: 'Shorts feed',
} as const;
export type Source = keyof typeof sourceLabels;
export type Tier = 'sought' | 'offered' | 'served';
export const defaultTiers: Record<Source, Tier> = {
  search: 'sought', subscriptions: 'sought', saved: 'sought', direct: 'sought', home: 'offered',
  sidebar: 'served', endscreen: 'served', autoplay: 'served', shorts: 'served',
};

// Return only a category. Paths, search terms and external domains never enter a checkpoint.
export function pageSource(url: URL): Source | undefined {
  if (!isYouTube(url.href)) return undefined;
  if (url.pathname === '/results') return 'search';
  if (url.pathname === '/feed/subscriptions') return 'subscriptions';
  if (url.pathname === '/playlist' && url.searchParams.get('list') === 'WL') return 'saved';
  if (url.pathname === '/') return 'home';
  return undefined;
}

export function entrySource(referrer: string, navigation: string | undefined): Source | undefined {
  if (navigation !== 'navigate') return undefined;
  if (!referrer) return undefined; // Reloads, copied links and stripped referrers can look identical.
  try {
    const url = new URL(referrer);
    if (isYouTube(url.href)) return pageSource(url);
    return /^https?:$/.test(url.protocol) ? 'direct' : undefined;
  } catch { return undefined; }
}

export function clickedSource(element: Element, page: URL): Source | undefined {
  if (element.closest('.ytp-endscreen-content, .ytp-ce-element, .ytp-autonav-endscreen-upnext-container')) return 'endscreen';
  if (element.closest('#related, ytd-watch-next-secondary-results-renderer, ytm-item-section-renderer[section-identifier="related-items"]')) return 'sidebar';
  if (element.closest('ytd-playlist-panel-renderer') && page.searchParams.get('list') === 'WL') return 'saved';
  return pageSource(page);
}

export function agencyTotals(amounts: Partial<Record<Source | 'unknown', number>>, overrides: Partial<Record<Source, Tier>>) {
  const tiers = { sought: 0, offered: 0, served: 0 };
  for (const source of Object.keys(sourceLabels) as Source[]) {
    tiers[overrides[source] ?? defaultTiers[source]] += amounts[source] ?? 0;
  }
  const known = tiers.sought + tiers.offered + tiers.served;
  return { ...tiers, known, unknown: amounts.unknown ?? 0, chosenPct: known ? Math.round(100 * tiers.sought / known) : null };
}
