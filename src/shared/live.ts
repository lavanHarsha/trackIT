import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { decodeSettings } from '../db/settingsStorage';
import { db } from '../db/schema';
import { activityInRange, addActivity, addCoverage, completion, localDay, speedSavings } from '../db/rollups';
import { classify } from '../engine/classifier';
import { defaultSettings, emptyTotals, SETTINGS_KEY, type Settings } from '../types/analytics';
import type { SegmentDraft, VideoRecord, ViewingSession } from '../types/telemetry';
import { isYouTube } from './foregroundLease';
import { pageLabels } from './formatters';
import { requestPlayer, type LiveActivity } from './protocol';

export function useSettingsState(): Settings | undefined {
  const [settings, setSettings] = useState<Settings>();
  useEffect(() => {
    let mounted = true;
    let version = 0;
    const apply = async (value: Parameters<typeof decodeSettings>[0]) => {
      const reading = ++version;
      const next = await decodeSettings(value);
      if (mounted && reading === version) setSettings(next);
    };
    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === 'local' && changes[SETTINGS_KEY]) void apply(changes[SETTINGS_KEY].newValue);
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(SETTINGS_KEY).then(result => {
      if (mounted && version === 0) void apply(result[SETTINGS_KEY]);
    });
    return () => { mounted = false; chrome.storage.onChanged.removeListener(listener); };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.appearance = settings?.appearance ?? defaultSettings.appearance;
  }, [settings?.appearance]);
  return settings;
}

export function useSettings(): Settings {
  return useSettingsState() ?? defaultSettings;
}

export function useLiveTab(windowId: number | undefined, enabled: boolean, pinnedTabId?: number) {
  const [state, setState] = useState<{ tabId: number; activity: LiveActivity } | null>(null);
  useEffect(() => {
    if (!enabled || pinnedTabId === -1 || (windowId === undefined && pinnedTabId === undefined)) return;
    let mounted = true;
    let polling = false;
    async function poll() {
      if (polling) return;
      polling = true;
      try {
        const tab = pinnedTabId === undefined ? (await chrome.tabs.query({ windowId, active: true }))[0]
          : await chrome.tabs.get(pinnedTabId);
        if (tab?.id === undefined || !isYouTube(tab.url)) {
          if (mounted) setState(null);
          return;
        }
        const activity = await requestPlayer<LiveActivity>(tab.id, { type: 'live-activity' });
        if (mounted) setState(activity ? { tabId: tab.id, activity } : null);
      } catch {
        if (mounted) setState(null);
      } finally {
        polling = false;
      }
    }
    function changed(tab: { windowId: number }) {
      if (pinnedTabId === undefined && tab.windowId === windowId) {
        setState(null);
        void poll();
      }
    }
    chrome.tabs.onActivated.addListener(changed);
    void poll();
    const timer = window.setInterval(poll, 1000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
      chrome.tabs.onActivated.removeListener(changed);
    };
  }, [enabled, windowId, pinnedTabId]);
  return enabled ? state : null;
}

export function useWindowId(): number | undefined {
  const [windowId, setWindowId] = useState<number>();
  useEffect(() => { void chrome.windows.getCurrent().then(window => setWindowId(window.id)); }, []);
  return windowId;
}

export function useToday(live: LiveActivity | null) {
  const [dayKey, setDayKey] = useState(() => localDay(Date.now()).key);
  useEffect(() => {
    const timer = window.setInterval(() => setDayKey(localDay(Date.now()).key), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const stored = useLiveQuery(() => db.transaction('r', db.dailyRollups, db.viewingSegments, db.videos, async () => {
    const day = localDay(Date.now());
    const [rollup, segments] = await Promise.all([
      db.dailyRollups.get(day.key),
      db.viewingSegments.where('endTs').above(day.start).filter(segment => segment.startTs < day.end).toArray(),
    ]);
    const ids = [...new Set(segments.flatMap(segment => segment.videoId ? [segment.videoId] : []))];
    const records = await db.videos.bulkGet(ids);
    return {
      day, totals: { ...emptyTotals(), ...rollup }, segments,
      videos: new Map(records.flatMap(video => video ? [[video.videoId, video] as const] : [])),
    };
  }), [dayKey]);

  const day = stored?.day ?? localDay(Date.now());
  const totals = stored ? structuredClone(stored.totals) : emptyTotals();
  const videos = new Map<string, VideoRecord>(stored?.videos);
  const segments: SegmentDraft[] = stored?.segments.slice() ?? [];
  const current = live?.current;
  if (current && current.endTs > day.start && current.startTs < day.end) {
    const index = segments.findIndex(segment => segment.segmentId === current.segmentId);
    const previous = segments[index];
    if (!previous || current.activeWatchMs > previous.activeWatchMs) {
      if (previous) {
        addActivity(totals, previous, -activityInRange(previous, day.start, day.end));
        segments[index] = current;
      } else segments.push(current);
      addActivity(totals, current, activityInRange(current, day.start, day.end));
    }
  }

  // Older daily rollups lack speed totals, so derive this from the already-loaded segments.
  totals.speedSavedMs = 0;
  let backgroundMs = 0;
  const shorts = new Set<string>();
  const regular = new Set<string>();
  const channels = new Set<string>();
  const categoryMs: Record<string, number> = Object.create(null);
  for (const segment of segments) {
    const ms = activityInRange(segment, day.start, day.end);
    totals.speedSavedMs += speedSavings(segment, ms);
    if (segment.kind === 'playback' && segment.playbackContext === 'background') backgroundMs += ms;
    if (!segment.videoId) continue;
    (segment.videoType === 'short' ? shorts : regular).add(segment.videoId);
    const known = videos.get(segment.videoId);
    const liveVideo = live?.video?.videoId === segment.videoId ? live.video : undefined;
    const channelId = known?.channelId || liveVideo?.channelId;
    if (channelId) channels.add(channelId);
    const category = known?.category ?? (liveVideo ? classify(liveVideo.title, liveVideo.channelTitle) : 'Other');
    categoryMs[category] = (categoryMs[category] ?? 0) + activityInRange(segment, day.start, day.end);
  }
  return { day, totals, videos, segments, categoryMs, backgroundMs, shorts: shorts.size, videosWatched: regular.size, channels: channels.size };
}

export interface TimelineItem {
  id: string;
  title: string;
  detail: string;
  start: number;
  ms: number;
  kind: 'browse' | 'regular' | 'short' | 'live' | 'ad';
  progress: number | null;
}

export function useCurrentSession(live: LiveActivity | null, idleGapMin: number) {
  const stored = useLiveQuery(() => db.transaction('r', db.sessions, db.viewingSegments, db.videos, async () => {
    const session = await db.sessions.orderBy('endTs').last();
    if (!session) return null;
    const segments = await db.viewingSegments.where('sessionId').equals(session.sessionId).toArray();
    const videos = await db.videos.bulkGet(session.videoIds);
    return { session, segments, videos };
  }));
  const current = live?.current;
  if (stored === undefined) return { items: [], elapsedMs: 0, watchMs: 0, videoCount: 0, session: null };
  const recent = stored && Date.now() - stored.session.endTs <= idleGapMin * 60_000;
  const segments: SegmentDraft[] = recent ? stored.segments.slice() : [];
  if (current) {
    const index = segments.findIndex(segment => segment.segmentId === current.segmentId);
    if (index < 0) segments.push(current);
    else if (current.activeWatchMs > (segments[index]?.activeWatchMs ?? 0)) segments[index] = current;
  }
  const videos = new Map(stored?.videos.flatMap(video => video ? [[video.videoId, video] as const] : []));
  return buildTimeline(segments, videos, live, recent ? stored.session : null);
}

function buildTimeline(segments: SegmentDraft[], videos: Map<string, VideoRecord>, live: LiveActivity | null, session: ViewingSession | null) {
  const groups = new Map<string, { item: TimelineItem; segments: SegmentDraft[] }>();
  const videoIds = new Set<string>();
  let start = Infinity;
  let end = 0;
  let watchMs = 0;
  for (const segment of segments.sort((a, b) => a.startTs - b.startTs)) {
    start = Math.min(start, segment.startTs);
    end = Math.max(end, segment.endTs);
    const id = segment.visitId ?? segment.segmentId;
    if (segment.videoId) {
      videoIds.add(segment.videoId);
      watchMs += segment.activeWatchMs;
    }
    const group = groups.get(id);
    if (group) {
      group.segments.push(segment);
      group.item.ms += segment.activeWatchMs;
      continue;
    }
    const video = segment.videoId
      ? videos.get(segment.videoId) ?? (live?.video?.videoId === segment.videoId ? live.video : null) : null;
    groups.set(id, {
      item: {
        id, title: video?.title || (segment.videoId ? 'YouTube video' : segment.kind === 'ad' ? 'Ad playback' : pageLabels[segment.pageContext]),
        detail: video?.channelTitle || (segment.videoId || segment.kind === 'ad' ? '' : 'Browsing'),
        start: segment.startTs, ms: segment.activeWatchMs,
        kind: segment.videoType ?? (segment.kind === 'ad' ? 'ad' : 'browse'), progress: null,
      },
      segments: [segment],
    });
  }
  const items = [...groups.values()].reverse().map(({ item, segments }) => {
    const duration = segments.findLast(segment => segment.videoDurationSec > 0)?.videoDurationSec;
    if (duration) {
      const coverage = segments.reduce<import('../types/telemetry').Coverage>((result, segment) =>
        addCoverage(result, segment.startVideoTimeSec, segment.endVideoTimeSec), []);
      item.progress = completion(coverage, duration);
    }
    return item;
  });
  return { items, elapsedMs: Math.max(0, end - start), watchMs, videoCount: videoIds.size, session };
}
