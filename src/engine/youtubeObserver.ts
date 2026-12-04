import { request, type Checkpoint, type LiveActivity, type PlayerRequest } from '../shared/protocol';
import type { ForegroundLease } from '../shared/foregroundLease';
import { defaultSettings, LEASE_KEY, SETTINGS_KEY, type Settings } from '../types/analytics';
import type { SegmentDraft, ShortsTransition, VideoMetadata } from '../types/telemetry';
import { FocusOverlay, type BudgetMatch } from './budgetEnforcer';
import { TrackingMachine } from './stateMachine';
import { isPlayerAd, readMetadata, visiblePlayer, youtubeRoute } from './youtubePage';

import { clickedSource, entrySource, type Source } from './discovery';

let discovery: Source | undefined;
let clicked: { id: string; source?: Source; at: number } | undefined;
let endedAt = -Infinity;
let initialEntry = true;
const documentId = crypto.randomUUID();
const machine = new TrackingMachine(documentId);
const focusOverlay = new FocusOverlay();
let focusMatches: BudgetMatch[] = [];
let focusToken = 0;
let focusCheckedAt = 0;
const pending = new Map<string, SegmentDraft>();
const metadata = new Map<string, VideoMetadata>();
const latestMetadata = new Map<string, string>();
const playedVideos = new Set<string>();
const transitions = new Map<string, ShortsTransition>();
let settings = defaultSettings;
let budgetsEnabled = false;
let tabId: number | null = null;
let lease: ForegroundLease | null = null;
let player: HTMLVideoElement | null = null;
let scope: Element | null = null;
let route = youtubeRoute(new URL(location.href));
let visitSequence = 0;
let visitId = nextVisit();
let lastShortId: string | null = null;
let lastInteractionMs = performance.now();
let lastLoopInputMs = lastInteractionMs;
let lastWalMs = 0;
let status: LiveActivity['status'] = 'idle';
let details: VideoMetadata | null = null;
let pendingUntil = 0;
let buffering = false;
let lastSampleMs = 0;
let playerEvents: AbortController | null = null;
const playerClass = new MutationObserver(() => {
  if (isPlayerAd(player) !== lastAdShowing) refresh();
});
let lastAdShowing = false;
let pageHidden = false;
let pageGone = false;
let checkpointsInFlight = 0;
let checkpointAgain = false;

const isEnabled = () => settings.consent && !settings.paused;

function clearFocus() {
  focusToken++;
  focusCheckedAt = 0;
  focusMatches = [];
  focusOverlay.clear();
}

async function refreshFocus() {
  if (!isEnabled() || lastAdShowing || !budgetsEnabled) {
    if (focusMatches.length) clearFocus();
    return;
  }
  const foreground = tabId !== null && tabId === lease?.tabId && document.visibilityState === 'visible';
  const playing = Boolean(player && details && (!player.paused || focusMatches.some(item => item.budget.enforcement === 'hard_overlay')));
  if (!playing && (!foreground || status !== 'browsing')) { focusOverlay.clear(); return; }
  if (Date.now() - focusCheckedAt < 4000) return;
  focusCheckedAt = Date.now();
  const token = ++focusToken;
  try {
    const matches = await request<BudgetMatch[]>({ type: 'focus-check', generation: settings.generation, video: details, watching: playing, foreground });
    if (token !== focusToken || lastAdShowing || pageGone) return;
    focusMatches = matches;
    focusOverlay.show(foreground ? matches : matches.filter(item => item.budget.enforcement === 'hard_overlay'), player);
  } catch { /* Keep tracking available during worker restarts. */ }
}

function nextVisit(): string {
  return `${documentId}:visit:${++visitSequence}`;
}

function queueSegments(segments: SegmentDraft[]): void {
  for (const segment of segments) {
    pending.set(segment.segmentId, segment);
    if (segment.videoId) playedVideos.add(segment.videoId);
  }
}

function recordMetadata(video: VideoMetadata | null): void {
  if (!video || !playedVideos.has(video.videoId)) return;
  const serialized = JSON.stringify(video);
  if (latestMetadata.get(video.videoId) === serialized) return;
  latestMetadata.set(video.videoId, serialized);
  metadata.set(video.videoId, video);
}

async function checkpoint(includeActive = false, urgent = false): Promise<void> {
  queueSegments(machine.drain());
  const current = machine.current();
  if (includeActive && current) queueSegments([current]);
  recordMetadata(details);
  if (!isEnabled() || (!pending.size && !metadata.size && !transitions.size)) return;
  if (checkpointsInFlight && !urgent) {
    checkpointAgain = true;
    return;
  }
  checkpointsInFlight += 1;
  lastWalMs = performance.now();
  const segments = [...pending.values()];
  const videos = [...metadata.values()];
  const swipes = [...transitions.values()];
  try {
    await request({ type: 'checkpoint', generation: settings.generation, segments, videos, transitions: swipes });
    for (const segment of segments) {
      if (pending.get(segment.segmentId) === segment) pending.delete(segment.segmentId);
    }
    for (const video of videos) {
      if (metadata.get(video.videoId) === video) metadata.delete(video.videoId);
    }
    for (const swipe of swipes) transitions.delete(swipe.transitionId);
  } catch {
    // The next checkpoint retries the same records using their existing IDs.
  } finally {
    checkpointsInFlight -= 1;
    if (!checkpointsInFlight && checkpointAgain && !pageGone) {
      checkpointAgain = false;
      void checkpoint();
    }
  }
}

function sample(): void {
  const now = performance.now();
  const adShowing = isPlayerAd(player);
  lastAdShowing = adShowing;
  const activePlayer = Boolean(player && (details || adShowing));
  status = machine.sample({
    monotonicMs: now, timestamp: Date.now(), page: route.page, video: details,
    discovery: settings.trackDiscovery ? discovery : undefined,
    visitId: details ? visitId : null, position: player?.currentTime ?? 0, rate: player?.playbackRate || 1,
    adShowing, trackAds: settings.trackAds,
    playing: Boolean(activePlayer && !player?.paused && !player?.ended),
    buffering: Boolean(activePlayer && (buffering || (player && player.readyState < HTMLMediaElement.HAVE_CURRENT_DATA))),
    seeking: Boolean(player?.seeking),
    foreground: tabId !== null && tabId === lease?.tabId && document.visibilityState === 'visible' && !pageHidden,
    foregroundChangedAt: lease?.tabId !== tabId ? lease?.changedAt : undefined,
    looping: player?.loop,
    pip: Boolean(player && document.pictureInPictureElement === player),
    fullscreen: Boolean(document.fullscreenElement),
    allowBackground: settings.trackingMode === 'playback_inclusive'
      || (settings.trackingMode === 'custom' && settings.countBackground),
    allowPip: settings.trackingMode === 'playback_inclusive'
      || (settings.trackingMode === 'custom' && settings.countPip),
    enabled: isEnabled(),
    ignore: pageGone || (!adShowing && now < pendingUntil),
    lastInteractionMs, lastLoopInputMs,
  });
  lastSampleMs = now;
  const complete = machine.drain();
  if (complete.length) {
    queueSegments(complete);
    void checkpoint();
  } else if (isEnabled() && machine.current() && now - lastWalMs >= 5000) {
    void checkpoint(true);
  }
}

function liveActivity(): LiveActivity {
  return {
    video: isEnabled() && !isPlayerAd(player) ? details : null, status, pageContext: route.page,
    position: !isPlayerAd(player) && Number.isFinite(player?.currentTime) ? player!.currentTime : 0,
    rate: player?.playbackRate || 1, current: machine.current(), generation: settings.generation,
  };
}

function bind(video: HTMLVideoElement | null): void {
  if (video === player) return;
  machine.reset();
  void checkpoint();
  playerEvents?.abort();
  playerClass.disconnect();
  player = video;
  lastAdShowing = isPlayerAd(video);
  buffering = false;
  if (!video) return;
  playerEvents = new AbortController();
  const root = video.closest('#movie_player, #shorts-player, .html5-video-player');
  if (root) playerClass.observe(root, { attributes: true, attributeFilter: ['class'] });
  const options = { signal: playerEvents.signal };
  for (const event of ['play', 'pause', 'ended', 'seeking', 'seeked', 'ratechange', 'volumechange',
    'enterpictureinpicture', 'leavepictureinpicture', 'waiting', 'playing', 'stalled', 'timeupdate',
    'durationchange', 'loadedmetadata', 'emptied']) {
    video.addEventListener(event, () => {
      if (event === 'timeupdate' && performance.now() - lastSampleMs < 600) return;
      const actual = youtubeRoute(new URL(location.href));
      if (!sameRoute(actual) || visiblePlayer(route).video !== video) {
        refresh();
        return;
      }
      const showingAd = isPlayerAd(video);
      if (!showingAd && event === 'play' && focusMatches.some(item => item.budget.enforcement === 'hard_overlay' && item.budget.goal !== 'minimum')) video.pause();
      if (!showingAd && event === 'play' && replayPending) {
        machine.reset();
        visitId = nextVisit();
        replayPending = false;
        discovery = undefined;
        endedAt = -Infinity;
      }
      if (event === 'ended' && !showingAd) { replayPending = true; endedAt = performance.now(); }
      if (event === 'waiting' || event === 'emptied' || (event === 'stalled' && video.readyState < 3)) buffering = true;
      if (event === 'playing' || event === 'seeked' || (event === 'timeupdate' && video.readyState >= 3)) buffering = false;
      if (!showingAd && (event === 'durationchange' || event === 'loadedmetadata')) {
        if (visiblePlayer(route).video !== player || performance.now() < pendingUntil) return;
        const fresh = readMetadata(route, video, scope);
        if (fresh && details && fresh.videoType !== details.videoType) machine.reset();
        details = fresh;
      }
      sample();
    }, options);
  }
}

let replayPending = false;

function changeRoute(next: ReturnType<typeof youtubeRoute>): void {
  clearFocus();
  machine.reset();
  void checkpoint();
  latestMetadata.clear();
  playedVideos.clear();
  const now = performance.now();
  discovery = undefined;
  if (settings.trackDiscovery && isEnabled() && next.videoId) {
    if (clicked?.id === next.videoId && now - clicked.at < 10_000) discovery = clicked.source;
    else if (next.page === 'shorts') discovery = 'shorts';
    else if (route.page === 'watch' && next.page === 'watch' && now - endedAt < 15_000 && lastLoopInputMs < endedAt) discovery = 'autoplay';
  }
  clicked = undefined;
  endedAt = -Infinity;
  route = next;
  visitId = nextVisit();
  replayPending = false;
  details = null;
  pendingUntil = performance.now() + (next.page === 'shorts' ? 0 : 400);
  lastInteractionMs = performance.now();
  if (next.page !== 'shorts') lastShortId = null;
  bind(null);
}

function sameRoute(next: ReturnType<typeof youtubeRoute>): boolean {
  return next.page === route.page && next.videoId === route.videoId && next.playlistId === route.playlistId;
}

function refresh(): void {
  if (pageGone) return;
  const next = youtubeRoute(new URL(location.href));
  if (!sameRoute(next)) changeRoute(next);
  if (!isEnabled()) {
    details = null;
    bind(null);
    sample();
    return;
  }
  if (performance.now() >= pendingUntil) {
    const candidate = visiblePlayer(route);
    if (candidate.video !== player) {
      details = null;
      bind(candidate.video);
    }
    scope = candidate.scope;
    const fresh = player && !isPlayerAd(player) ? readMetadata(route, player, scope) : details;
    if (fresh && details && fresh.videoType !== details.videoType) machine.reset();
    details = fresh;
    if (details?.videoType === 'short') {
      if (lastShortId && lastShortId !== details.videoId && tabId === lease?.tabId && !pageHidden) {
        const transitionId = `${visitId}:swipe`;
        transitions.set(transitionId, { transitionId, timestamp: Date.now() });
      }
      lastShortId = details.videoId;
    }
  }
  sample();
  void refreshFocus();
}

function useSettings(next: Settings & { hasBudgets?: boolean }): void {
  budgetsEnabled = next.hasBudgets ?? next.budgets.some(budget => budget.enabled);
  clearFocus();
  const restarted = next.generation !== settings.generation;
  const stopped = !next.consent || next.paused;
  const reenabled = !isEnabled() && !stopped;
  if (restarted || stopped) {
    machine.reset(true);
    pending.clear();
    metadata.clear();
    latestMetadata.clear();
    playedVideos.clear();
    transitions.clear();
    lastShortId = null;
  }
  if (!next.trackDiscovery || stopped || restarted) {
    discovery = undefined;
    clicked = undefined;
    endedAt = -Infinity;
  }
  if (initialEntry && next.trackDiscovery && next.consent && !next.paused && route.videoId) {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    discovery = entrySource(document.referrer, navigation?.type) ?? (route.page === 'shorts' ? 'shorts' : undefined);
  }
  initialEntry = false;
  settings = next;
  if (reenabled || restarted) visitId = nextVisit();
  refresh();
}

document.addEventListener('click', event => {
  if (!event.isTrusted || !isEnabled() || !settings.trackDiscovery || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  if (!anchor || anchor.target === '_blank' || anchor.origin !== location.origin) return;
  const next = youtubeRoute(new URL(anchor.href));
  if (next.videoId) clicked = { id: next.videoId, source: clickedSource(anchor, new URL(location.href)), at: performance.now() };
}, { capture: true, passive: true });

const renderedReels = new MutationObserver(mutations => {
  if (route.page === 'shorts' && mutations.some(mutation =>
    mutation.target instanceof Element && mutation.target.matches('ytd-reel-video-renderer, ytm-reel-video-renderer, yt-reel-video-renderer'))) refresh();
});
renderedReels.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['is-active', 'aria-current', 'video-id', 'data-video-id'] });

document.addEventListener('yt-navigate-start', () => {
  clearFocus();
  const actual = youtubeRoute(new URL(location.href));
  if (sameRoute(actual) && visiblePlayer(route).video === player) sample();
  machine.reset();
  void checkpoint(false, true);
  bind(null);
  details = null;
  pendingUntil = performance.now() + (actual.page === 'shorts' ? 250 : 1500);
});
document.addEventListener('yt-navigate-finish', () => {
  const next = youtubeRoute(new URL(location.href));
  if (!sameRoute(next)) changeRoute(next);
  pendingUntil = performance.now() + (next.page === 'shorts' ? 0 : 150);
  refresh();
});
document.addEventListener('visibilitychange', () => {
  pageHidden = document.visibilityState === 'hidden';
  if (!pageHidden) { lastInteractionMs = performance.now(); void reconcileFocus(); }
  sample();
  void checkpoint(true, true);
});
document.addEventListener('fullscreenchange', sample);
window.addEventListener('popstate', refresh);
window.addEventListener('pagehide', () => {
  sample();
  machine.reset();
  clearFocus();
  pageGone = true;
  void checkpoint(false, true);
});
window.addEventListener('pageshow', () => {
  if (pageGone) {
    pageGone = false;
    lastInteractionMs = performance.now();
    refresh();
  }
});
for (const type of ['wheel', 'keydown', 'pointerdown', 'mousemove']) {
  document.addEventListener(type, event => {
    const now = performance.now();
    if (!event.isTrusted || !isEnabled()) return;
    const intentional = type !== 'mousemove';
    if (intentional) lastLoopInputMs = now;
    const dormant = now - lastInteractionMs >= 30_000;
    if (now - lastInteractionMs >= 250) lastInteractionMs = now;
    if (dormant || intentional && route.page === 'shorts' && status === 'paused') sample();
  }, { passive: true });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || tabId === null) return;
  if (changes[LEASE_KEY]) {
    lease = changes[LEASE_KEY].newValue as ForegroundLease | null;
    if (lease?.tabId === tabId) lastInteractionMs = performance.now();
  }
  if (changes[SETTINGS_KEY]) useSettings({ ...defaultSettings, ...changes[SETTINGS_KEY].newValue });
  else if (changes[LEASE_KEY]) sample();
});

chrome.runtime.onMessage.addListener((message: PlayerRequest, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab || !message || typeof message.type !== 'string') return undefined;
  if (message.type === 'live-activity') {
    if (performance.now() - lastSampleMs >= 650) refresh();
    respond(liveActivity());
  } else if (message.type === 'pause-capture') {
    refresh();
    machine.reset();
    queueSegments(machine.drain());
    recordMetadata(details);
    respond({
      generation: settings.generation, segments: [...pending.values()],
      videos: [...metadata.values()], transitions: [...transitions.values()],
    } satisfies Checkpoint);
  } else if (message.type === 'seek') {
    if (!player || isPlayerAd(player) || details?.videoId !== message.videoId || !Number.isFinite(message.seconds) || !isEnabled()) {
      respond({ ok: false, error: 'Open the original video to seek to this timestamp.' });
      return undefined;
    }
    try {
      player.currentTime = Math.max(0, Math.min(Number.isFinite(player.duration) ? player.duration : Infinity, message.seconds));
      respond({ ok: true, value: null });
    } catch {
      respond({ ok: false, error: 'The current player cannot seek to this timestamp.' });
    }
  }
  return undefined;
});

let checkingFocus = false;
async function reconcileFocus() {
  if (checkingFocus || tabId === null || !isEnabled() || document.visibilityState !== 'visible') return;
  checkingFocus = true;
  try {
    const latest = await request<ForegroundLease>({ type: 'observer-focus' });
    if (!lease || latest.changedAt >= lease.changedAt) lease = latest;
    sample();
  } catch { /* A later timer retries after service worker suspension. */ }
  finally { checkingFocus = false; }
}
window.addEventListener('focus', () => void reconcileFocus());

async function initialize(): Promise<void> {
  try {
    const initial = await request<{ settings: Settings; tabId: number; lease: ForegroundLease }>({ type: 'observer-ready' });
    tabId = initial.tabId;
    lease = initial.lease;
    const stored = await chrome.storage.local.get([SETTINGS_KEY, LEASE_KEY]);
    lease = stored[LEASE_KEY] ?? lease;
    useSettings({ ...defaultSettings, ...(stored[SETTINGS_KEY] ?? initial.settings) });
    window.setInterval(refresh, 1000);
    window.setInterval(() => {
      if (!pageGone && (pending.size || metadata.size || transitions.size)) void checkpoint();
      if (!pageGone && isEnabled() && tabId !== lease?.tabId && document.hasFocus()) void reconcileFocus();
    }, 5000);
  } catch {
    window.setTimeout(() => void initialize(), 2500);
  }
}

void initialize();
