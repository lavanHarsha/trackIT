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
    const channel = /^(@[^/]+|(?:channel|c|user)\/[\w-]+)(?:\/(?:shorts|videos|streams|featured|playlists|community|posts|about))?$/.exec(path);
    return isYouTube(url.href) && channel?.[1] ? channel[1].slice(0, 250) : '';
  } catch { return ''; }
}

const reels = 'ytd-reel-video-renderer, ytm-reel-video-renderer, yt-reel-video-renderer';
const shortsRoots = 'ytd-shorts, ytm-shorts, #shorts-container, reels-app';

function reelId(reel: Element): string | null {
  return validId(reel.getAttribute('video-id') ?? reel.getAttribute('data-video-id'));
}

function isActiveReel(reel: Element): boolean {
  const active = reel.getAttribute('is-active');
  return active !== null && active !== 'false' && active !== '0'
    || reel.getAttribute('aria-current') === 'true' || reel.classList.contains('is-active');
}

function visibleFraction(video: HTMLVideoElement): number {
  if (video.closest('[hidden], [aria-hidden="true"]')) return 0;
  const rect = video.getBoundingClientRect();
  const width = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
  const height = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
  return width > 0 && height > 0 ? width * height / (rect.width * rect.height) : 0;
}

function shortsPlayer(videoId: string) {
  const empty = { video: null, scope: null };
  const rendered = [...document.querySelectorAll(reels)];
  const active = rendered.filter(isActiveReel);
  const match = active.find(reel => reelId(reel) === videoId);
  if (!match && active.some(reel => reelId(reel))) return empty; // The player moved before the route, or vice versa.
  const reel = match ?? (active.length === 1 ? active[0] : undefined);
  const ownPlayer = reel?.querySelector<HTMLVideoElement>('video.html5-main-video') ?? reel?.querySelector('video');
  if (ownPlayer && !ownPlayer.closest('[hidden], [aria-hidden="true"]')) return { video: ownPlayer, scope: reel ?? null };

  // Some Shorts layouts keep one shared player outside the active reel and preload other videos.
  const main = [...document.querySelectorAll<HTMLVideoElement>('#shorts-player video, ytd-shorts video.html5-main-video, ytm-shorts video.html5-main-video')];
  const candidates = main.filter(video => {
    const parent = video.closest(reels);
    if (parent && parent !== reel) {
      const id = reelId(parent);
      // The hydrated desktop feed can put the shared player in an unmarked reel.
      if (id ? id !== videoId : reel || !video.closest('#shorts-player')) return false;
    }
    return Boolean(video.closest(shortsRoots) || video.closest('#shorts-player')) && visibleFraction(video) >= 0.5;
  });
  if (candidates.length !== 1) return empty;
  const video = candidates[0]!;
  return { video, scope: reel ?? video.closest(reels) ?? video.closest(shortsRoots) };
}

export function isPlayerAd(video: HTMLVideoElement | null): boolean {
  return Boolean(video?.closest('.ad-showing, .ad-interrupting'));
}

export function visiblePlayer(route: Route): { video: HTMLVideoElement | null; scope: Element | null } {
  if (!route.videoId) return { video: null, scope: null };
  if (route.page === 'shorts') return shortsPlayer(route.videoId);
  const watchPage = document.querySelector('ytd-watch-flexy, ytm-watch');
  const id = watchPage?.getAttribute('video-id');
  if (id && id !== route.videoId) return { video: null, scope: null };
  const root = watchPage ?? document;
  const video = root.querySelector<HTMLVideoElement>('#movie_player video.html5-main-video, video.html5-main-video')
    ?? root.querySelector<HTMLVideoElement>('#movie_player video');
  return { video, scope: watchPage };
}

export function readMetadata(route: Route, player: HTMLVideoElement, scope: Element | null): VideoMetadata | null {
  if (!route.videoId) return null;
  const playerRoot = player.closest('#movie_player');
  const liveBadge = playerRoot?.querySelector<HTMLElement>('.ytp-live-badge:not([disabled])');
  const kind = route.page === 'shorts' ? 'short' : (
    player.duration === Infinity || playerRoot?.classList.contains('ytp-live')
      || scope?.hasAttribute('is-live') || Boolean(liveBadge?.getClientRects().length) ? 'live' : 'regular');
  const titleNode = scope?.querySelector<HTMLElement>(route.page === 'shorts'
    ? 'ytd-reel-player-header-renderer h2, .ytShortsVideoTitleViewModelShortsVideoTitle, .ytReelMetapanelViewModelTitle, h2.shortsLockupViewModelHostMetadataTitle'
    : '#title h1, ytd-watch-metadata h1, ytm-slim-video-metadata-section-renderer h2');
  const owner = scope?.querySelector<HTMLAnchorElement>(route.page === 'shorts'
    ? 'ytd-reel-player-header-renderer a[href^="/@"], a[href^="/@"], a[href^="/channel/"]'
    : '#owner a[href^="/@"], #owner a[href^="/channel/"], ytd-video-owner-renderer a[href^="/c/"], ytd-video-owner-renderer a[href^="/user/"]');
  const media = navigator.mediaSession?.metadata;
  const title = titleNode?.textContent?.trim()
    || (route.page === 'watch' ? document.title.replace(/\s+-\s+YouTube$/, '').trim() : '');
  // Media Session can briefly retain the previous video on SPA transitions.
  const matchingMedia = media && title && media.title?.trim() === title ? media : null;
  const channelId = resolveChannel(owner);
  const channelTitle = owner?.textContent?.trim() || owner?.getAttribute('aria-label') || matchingMedia?.artist || '';
  return {
    videoId: route.videoId, title: title === 'YouTube' ? '' : title.slice(0, 1000), channelId, channelTitle: channelTitle.slice(0, 500),
    videoType: kind, durationSec: kind === 'live' || !Number.isFinite(player.duration) ? 0 : player.duration,
    playlistId: route.playlistId,
  };
}
