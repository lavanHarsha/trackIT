import { isYouTube } from '../shared/foregroundLease';
import type { PageContext, VideoMetadata } from '../types/telemetry';

export interface Route {
  page: PageContext;
  videoId: string | null;
  playlistId?: string;
}

export function youtubeRoute(url: URL): Route {
  const { pathname, searchParams } = url;
  if (pathname === '/watch') {
    return { page: 'watch', videoId: validId(searchParams.get('v')), playlistId: validPlaylist(searchParams.get('list')) };
  }
  if (pathname.startsWith('/shorts/')) return { page: 'shorts', videoId: validId(pathname.split('/')[2]) };
  if (pathname === '/shorts') return { page: 'shorts', videoId: null };
  if (pathname === '/') return { page: 'home', videoId: null };
  if (pathname === '/results') return { page: 'search', videoId: null };
  if (pathname === '/feed/subscriptions') return { page: 'subscriptions', videoId: null };
  if (/^\/(?:@|channel\/|c\/|user\/)/.test(pathname)) return { page: 'channel', videoId: null };
  return { page: 'other', videoId: null };
}

function validId(id: string | null | undefined): string | null {
  return id && /^[\w-]{1,32}$/.test(id) ? id : null;
}

function validPlaylist(id: string | null): string | undefined {
  return id && /^[\w-]{1,128}$/.test(id) ? id : undefined;
}

function resolveChannel(owner: HTMLAnchorElement | null | undefined) {
  const attribute = owner?.getAttribute('href');
  if (!attribute) return '';
  try {
    const url = new URL(attribute, location.origin);
    const path = url.pathname.slice(1).replace(/\/$/, '');
    return isYouTube(url.href) && /^(?:@[^/]+|(?:channel|c|user)\/[\w-]+)$/.test(path) ? path.slice(0, 250) : '';
  } catch { return ''; }
}

export function visiblePlayer(route: Route): { video: HTMLVideoElement | null; scope: Element | null } {
  if (!route.videoId) return { video: null, scope: null };
  if (route.page === 'shorts') {
    const active = [...document.querySelectorAll('ytd-reel-video-renderer[is-active], ytm-reel-video-renderer[is-active]')];
    const reel = active.find(element => element.getAttribute('video-id') === route.videoId)
      ?? (active.length === 1 && !active[0]?.getAttribute('video-id') ? active[0] : undefined);
    return { video: reel?.querySelector('video') ?? null, scope: reel ?? null };
  }
  const watchPage = document.querySelector('ytd-watch-flexy, ytm-watch');
  const id = watchPage?.getAttribute('video-id');
  if (id && id !== route.videoId) return { video: null, scope: null };
  return { video: (watchPage ?? document).querySelector('#movie_player video, video.html5-main-video'), scope: watchPage };
}

export function readMetadata(route: Route, player: HTMLVideoElement, scope: Element | null): VideoMetadata | null {
  if (!route.videoId) return null;
  const playerRoot = player.closest('#movie_player');
  const liveBadge = playerRoot?.querySelector<HTMLElement>('.ytp-live-badge:not([disabled])');
  const kind = route.page === 'shorts' ? 'short' : (
    player.duration === Infinity || playerRoot?.classList.contains('ytp-live')
      || scope?.hasAttribute('is-live') || Boolean(liveBadge?.getClientRects().length) ? 'live' : 'regular');
  const titleNode = scope?.querySelector<HTMLElement>(route.page === 'shorts'
    ? 'ytd-reel-player-header-renderer h2, .ytShortsVideoTitleViewModelShortsVideoTitle, .ytReelMetapanelViewModelTitle'
    : '#title h1, ytd-watch-metadata h1, ytm-slim-video-metadata-section-renderer h2');
  const owner = scope?.querySelector<HTMLAnchorElement>(route.page === 'shorts'
    ? 'ytd-reel-player-header-renderer a[href^="/@"], a[href^="/@"], a[href^="/channel/"]'
    : '#owner a[href^="/@"], #owner a[href^="/channel/"], ytd-video-owner-renderer a[href^="/c/"], ytd-video-owner-renderer a[href^="/user/"]');
  const media = navigator.mediaSession?.metadata;
  const title = titleNode?.textContent?.trim()
    || (route.page === 'watch' ? document.title.replace(/\s+-\s+YouTube$/, '').trim() : '');
  // Media Session can briefly retain the previous video on SPA transitions.
  const matchingMedia = media && title && media.title.trim() === title ? media : null;
  const channelId = resolveChannel(owner);
  const channelTitle = owner?.textContent?.trim() || owner?.getAttribute('aria-label') || matchingMedia?.artist || '';
  return {
    videoId: route.videoId, title: title === 'YouTube' ? '' : title.slice(0, 1000), channelId, channelTitle: channelTitle.slice(0, 500),
    videoType: kind, durationSec: kind === 'live' || !Number.isFinite(player.duration) ? 0 : player.duration,
    playlistId: route.playlistId,
  };
}
