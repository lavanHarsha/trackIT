import { activityInRange, addActivity, addCoverage, completion, localDateKey, localDay } from './rollups';
import { db, type IntelligenceDatabase, type StoredVideo } from './schema';
import { emptyTotals, type ActivityTotals } from '../types/analytics';
import type { ChannelRecord, Coverage, VideoType, ViewingSegment } from '../types/telemetry';
import { calendarDays, type DateRange } from '../dashboard/dateRanges';

const DAY = 86_400_000;
const SHORT_SESSION_GAP = 5 * 60_000;
export type VideoMetric = { id: string; ms: number; visits: number; type: VideoType; completion: number };
export type ChannelMetric = {
  id: string; title: string; ms: number; shortMs: number; liveMs: number;
  days: number; visits: number; videos: VideoMetric[]; daily: { date: string; ms: number }[];
  tag: ChannelRecord['tag']; first: number; last: number;
};
export type DayMetric = ActivityTotals & { date: string; count: number };
export type SessionMetric = { id: string; start: number; end: number; watchMs: number; browseMs: number; adMs: number; videos: number; title: string; topics: string[] };
export type Analytics = ReturnType<typeof summarize>;

export function rangeSegments(range: DateRange, store = db) {
  return store.viewingSegments.where('dayKeys').between(localDateKey(range.start), localDateKey(range.end - 1), true, true)
    .distinct().filter(row => row.endTs > range.start && row.startTs < range.end).toArray();
}

export async function getAnalytics(range: DateRange, store = db, hidden?: { channels: string[]; topics: string[] }): Promise<Analytics> {
  const snapshot = await store.transaction('r', [store.viewingSegments, store.videos, store.channels, store.shortsTransitions], async () => {
    const rows = await rangeSegments(range, store);
    const ids = [...new Set(rows.flatMap(row => row.videoId ? [row.videoId] : []))];
    const videos = new Map((await store.videos.bulkGet(ids)).flatMap(video => video ? [[video.videoId, video]] : []));
    const channelIds = [...new Set([...videos.values()].map(video => video.channelId).filter(Boolean))];
    const channels = new Map((await store.channels.bulkGet(channelIds)).flatMap(channel => channel ? [[channel.channelId, channel]] : []));
    const swipes = await store.shortsTransitions.where('timestamp').between(range.start, range.end, true, false).count();
    return { rows, videos, channels, swipes };
  });
  const rows = hidden ? snapshot.rows.filter(row => {
    const record = row.videoId ? snapshot.videos.get(row.videoId) : undefined;
    return !row.videoId || (!hidden.channels.includes(record?.channelId ?? '') && !hidden.topics.includes(record?.category ?? 'Other'));
  }) : snapshot.rows;
  return summarize(range, rows, snapshot.videos, snapshot.channels, snapshot.swipes);
}

export async function budgetUsage(range: DateRange, store: IntelligenceDatabase = db) {
  return store.transaction('r', [store.viewingSegments, store.videos], async () => {
    const rows = await rangeSegments(range, store);
    const videos = await store.videos.bulkGet([...new Set(rows.flatMap(row => row.videoId ? [row.videoId] : []))]);
    const details = new Map(videos.flatMap(video => video ? [[video.videoId, video]] : []));
    const usage: Record<string, number> = Object.create(null);
    for (const row of rows) {
      if (row.kind === 'ad') continue;
      const video = details.get(row.videoId!);
      const ms = activityInRange(row, range.start, range.end);
      const keys = row.kind === 'browse' ? ['Browsing'] : ['All playback', video?.category ?? 'Other', ...(video?.channelId ? ['channel:' + video.channelId] : []), ...(row.videoType === 'short' ? ['Shorts'] : [])];
      for (const key of keys) usage[key] = (usage[key] ?? 0) + ms;
    }
    return usage;
  });
}

function summarize(range: DateRange, rows: ViewingSegment[], records: Map<string, StoredVideo>, channels: Map<string, ChannelRecord>, swipes: number) {
  const totals = emptyTotals();
  const daily = new Map<string, { totals: ActivityTotals; videos: Set<string> }>();
  const dayTopics = new Map<string, Map<string, number>>();
  const topics = new Map<string, number>();
  const videoMap = new Map<string, { id: string; ms: number; visits: Set<string>; type: VideoType; coverage: Coverage }>();
  const byChannel = new Map<string, { ms: number; shortMs: number; liveMs: number; videos: Set<string>; daily: Map<string, number> }>();
  const sessions = new Map<string, { start: number; end: number; watchMs: number; browseMs: number; adMs: number; videos: Set<string>; titles: Map<string, number>; topics: Set<string> }>();
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const discovery: Partial<Record<import('../engine/discovery').Source | 'unknown', number>> = {};
  let backgroundMs = 0;
  let pipMs = 0;
  let streak = 0;
  let streakEnd = 0;
  let longestStreak = 0;
  const shortVisits = new Set<string>();
  let shortSessions = 0;
  let shortSessionStart = 0;
  let lastShortEnd = 0;
  let longestShortSession = 0;
  for (const row of rows.sort((a, b) => a.startTs - b.startTs)) {
    const start = Math.max(row.startTs, range.start);
    const end = Math.min(row.endTs, range.end);
    const ms = activityInRange(row, start, end);
    if (!ms) continue;
    if (row.kind === 'playback') {
      const source = row.discovery ?? 'unknown';
      discovery[source] = (discovery[source] ?? 0) + ms;
      if (row.playbackContext === 'background') backgroundMs += ms;
      if (row.playbackContext === 'pip') pipMs += ms;
    }
    if (row.playbackContext === 'foreground') {
      if (row.kind === 'playback' && row.videoType === 'short') {
        // Allow a brief player handoff during a swipe. Count playback only.
        if (start - streakEnd > 5000) streak = 0;
        streak += ms;
        streakEnd = end;
        longestStreak = Math.max(longestStreak, streak);
      } else if (row.pageContext !== 'shorts' || row.kind === 'ad') {
        streak = 0;
        streakEnd = 0;
      }
    }
    const details = row.videoId ? records.get(row.videoId) : undefined;
    const category = details?.category ?? 'Other';
    const id = row.videoId;
    addActivity(totals, row, ms);
    const session = sessions.get(row.sessionId) ?? { start, end, watchMs: 0, browseMs: 0, adMs: 0, videos: new Set<string>(), titles: new Map<string, number>(), topics: new Set<string>() };
    session.end = Math.max(session.end, end);
    if (id && row.videoType) {
      session.watchMs += ms;
      session.videos.add(id);
      session.topics.add(category);
      const title = details?.title || id;
      session.titles.set(title, (session.titles.get(title) ?? 0) + ms);
      const video = videoMap.get(id) ?? { id, ms: 0, visits: new Set<string>(), type: row.videoType, coverage: [] };
      video.ms += ms;
      if (row.visitId) video.visits.add(row.visitId);
      const interval = row.endVideoTimeSec - row.startVideoTimeSec;
      const span = row.endTs - row.startTs;
      video.coverage = addCoverage(video.coverage, row.startVideoTimeSec + interval * (start - row.startTs) / span,
        row.startVideoTimeSec + interval * (end - row.startTs) / span);
      videoMap.set(id, video);
      topics.set(category, (topics.get(category) ?? 0) + ms);
    } else if (row.kind === 'ad') session.adMs += ms;
    else session.browseMs += ms;
    sessions.set(row.sessionId, session);
    if (row.kind !== 'ad' && (row.pageContext === 'shorts' || row.videoType === 'short')) {
      if (!shortSessions || start - lastShortEnd > SHORT_SESSION_GAP) {
        shortSessions++;
        shortSessionStart = start;
      }
      lastShortEnd = Math.max(lastShortEnd, end);
      longestShortSession = Math.max(longestShortSession, lastShortEnd - shortSessionStart);
      if (row.videoType === 'short' && row.visitId) shortVisits.add(row.visitId);
    }
    const channelId = details?.channelId;
    const channel = channelId ? byChannel.get(channelId) ?? { ms: 0, shortMs: 0, liveMs: 0, videos: new Set<string>(), daily: new Map<string, number>() } : null;
    if (channel && id && channelId) {
      channel.ms += ms;
      if (row.videoType === 'short') channel.shortMs += ms;
      if (row.videoType === 'live') channel.liveMs += ms;
      channel.videos.add(id);
      byChannel.set(channelId, channel);
    }
    for (let cursor = start; cursor < end;) {
      const local = new Date(cursor);
      const endOfHour = cursor + 3_600_000 - local.getMinutes() * 60_000 - local.getSeconds() * 1000 - local.getMilliseconds();
      const boundary = Math.min(end, endOfHour, localDay(cursor).end);
      const amount = activityInRange(row, cursor, boundary);
      const key = localDateKey(cursor);
      const day = daily.get(key) ?? { totals: emptyTotals(), videos: new Set<string>() };
      addActivity(day.totals, row, amount);
      if (id) {
        day.videos.add(id);
        const breakdown = dayTopics.get(key) ?? new Map<string, number>();
        breakdown.set(category, (breakdown.get(category) ?? 0) + amount);
        dayTopics.set(key, breakdown);
        const slots = heatmap[(local.getDay() + 6) % 7]!;
        slots[local.getHours()] = (slots[local.getHours()] ?? 0) + amount;
        if (channel) channel.daily.set(key, (channel.daily.get(key) ?? 0) + amount);
      }
      daily.set(key, day);
      cursor = boundary;
    }
  }
  const videoStats = new Map<string, VideoMetric>([...videoMap].map(([id, video]) => [id, {
    id, ms: video.ms, visits: video.visits.size, type: video.type, completion: completion(video.coverage, records.get(id)?.durationSec ?? 0),
  }]));
  const channelStats: ChannelMetric[] = [...byChannel].map(([id, channel]) => {
    const profile = channels.get(id);
    const videos = [...channel.videos].map(key => videoStats.get(key)!).sort((a, b) => b.ms - a.ms);
    return {
      id, title: profile?.channelTitle || id, ms: channel.ms, shortMs: channel.shortMs, liveMs: channel.liveMs, days: channel.daily.size,
      videos, visits: videos.reduce((total, video) => total + video.visits, 0),
      daily: [...channel.daily].map(([date, ms]) => ({ date, ms })), tag: profile?.tag ?? 'neutral',
      first: profile?.firstWatchedTs ?? 0, last: profile?.lastWatchedTs ?? 0,
    };
  }).sort((a, b) => b.ms - a.ms);
  const days: DayMetric[] = [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, day]) => ({ date, ...day.totals, count: day.videos.size }));
  const sessionStats: SessionMetric[] = [...sessions].map(([id, stats]) => ({
    id, start: stats.start, end: stats.end, watchMs: stats.watchMs, browseMs: stats.browseMs, adMs: stats.adMs, videos: stats.videos.size,
    title: [...stats.titles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (stats.browseMs ? 'Browsing' : 'Ad playback'), topics: [...stats.topics],
  })).reverse();
  const completions = [...videoStats.values()].filter(video => (records.get(video.id)?.durationSec ?? 0) > 0);
  const first = days[0]?.date;
  const span = range.start > 0 ? calendarDays(range) : first ? Math.ceil((range.end - new Date(first + 'T00:00:00').getTime()) / DAY) : 1;
  return {
    backgroundMs, pipMs, discovery, totals, days, dayTopics, records, videoStats, channelStats, heatmap, sessionStats,
    topics: [...topics].sort((a, b) => b[1] - a[1]),
    shorts: { longestStreak, averageMs: shortVisits.size ? totals.byVideoType.short / shortVisits.size : 0, swipes, sessions: shortSessions, longest: longestShortSession, views: shortVisits.size,
      unique: [...videoStats.values()].filter(video => video.type === 'short').length },
    dailyAverage: totals.watchMs / Math.max(1, span),
    averageCompletion: completions.reduce((sum, video) => sum + video.completion, 0) / Math.max(1, completions.length),
  };
}
