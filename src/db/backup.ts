import { z } from 'zod/v4';

// Extension pages and the service worker run under a no-eval CSP.
z.config({ jitless: true });
import { classifyWithRules } from '../engine/classifier';
import { parseYouTubeLink } from './knowledgeRepository';
import { newVideo } from './repositories';
import { splitByDay } from './rollups';
import { db, type ImportedWatch, type IntelligenceDatabase, type StoredSegment } from './schema';

const id = z.string().min(1).max(512);
const text = z.string().max(50_000);
const nonnegative = z.number().nonnegative();
const timestamp = z.number().nonnegative().max(8_640_000_000_000_000);
const videoType = z.enum(['regular', 'short', 'live']);
const day = z.string().regex(/^\d{4,6}-\d{2}-\d{2}$/);
const byType = z.object({ regular: nonnegative, short: nonnegative, live: nonnegative });
const page = z.enum(['watch', 'shorts', 'home', 'search', 'subscriptions', 'channel', 'other']);
const meta = z.object({
  videoId: id, title: text, channelId: text, channelTitle: text, videoType, durationSec: nonnegative, playlistId: id.optional(),
});
const source = z.enum(['search', 'subscriptions', 'saved', 'direct', 'home', 'sidebar', 'endscreen', 'autoplay', 'shorts']);
const segment = z.object({
  discovery: source.optional(),
  segmentId: id, sessionId: id, visitId: id.nullable(), kind: z.enum(['playback', 'browse', 'ad']), videoId: id.nullable(),
  videoType: videoType.nullable(), playlistId: id.optional(), pageContext: page, playbackContext: z.enum(['foreground', 'background', 'pip']),
  startTs: timestamp, endTs: timestamp, activeWatchMs: nonnegative, startVideoTimeSec: nonnegative, endVideoTimeSec: nonnegative,
  videoDurationSec: nonnegative, playbackRate: nonnegative, isFullscreen: z.boolean(), isPip: z.boolean(), loopCount: nonnegative,
  finalized: z.boolean(), recovered: z.boolean().optional(),
}).refine(row => row.endTs > row.startTs && row.endTs - row.startTs < 366 * 86_400_000 &&
  (row.kind === 'playback' ? row.videoId && row.videoType : row.videoId === null && row.videoType === null && row.playlistId === undefined) &&
  (row.kind !== 'ad' || row.visitId === null && row.startVideoTimeSec === 0 && row.endVideoTimeSec === 0 && row.videoDurationSec === 0), 'Invalid viewing segment');
const video = meta.extend({
  category: id, categorySource: z.enum(['rule', 'user', 'ai']), coverage: z.array(z.tuple([nonnegative, nonnegative])),
  completionPct: z.number().min(0).max(100), totalWatchMs: nonnegative, maxPositionSec: nonnegative, lastPositionSec: nonnegative,
  watchCount: nonnegative, firstWatchedTs: timestamp, lastWatchedTs: timestamp, isFavorite: z.boolean(), inLearningLibrary: z.boolean(),
  learningOverride: z.enum(['include', 'exclude']).optional(),
  watchedDays: z.array(day), typeWatchMs: byType, watchLater: z.boolean().optional(), labels: z.array(text).optional(), importedAt: timestamp.optional(),
});
const budget = z.object({
  category: id, dailyLimitMin: z.number().int().min(1).max(10080), enabled: z.boolean(),
  enforcement: z.enum(['progress', 'soft_nudge', 'hard_overlay']), period: z.enum(['daily', 'weekly']).optional(),
  goal: z.enum(['minimum', 'maximum']).optional(), label: text.optional(),
});
const preferences = z.object({
  trackingMode: z.enum(['foreground_only', 'playback_inclusive', 'custom']), countBackground: z.boolean(), countPip: z.boolean(),
  idleGapMin: z.number().int().min(10).max(60), budgets: z.array(budget).max(500),
  sourceTiers: z.partialRecord(source, z.enum(['sought', 'offered', 'served'])),
  learningMode: z.boolean(), appearance: z.enum(['classic', 'refined']),
}).partial();
const backupSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(3)]), settings: preferences.default({}),
  viewingSegments: z.array(segment),
  videos: z.array(video),
  channels: z.array(z.object({
    channelId: id, channelTitle: text, tag: z.enum(['neutral', 'favorite', 'educational', 'entertainment', 'watch_more', 'watch_less', 'avoid']),
    totalWatchMs: nonnegative, regularWatchMs: nonnegative, shortsWatchMs: nonnegative, liveWatchMs: nonnegative, videosWatchedCount: nonnegative,
    shortsWatchedCount: nonnegative, distinctDays: z.array(day), firstWatchedTs: timestamp, lastWatchedTs: timestamp,
  })),
  sessions: z.array(z.object({
    sessionId: id, dateKey: day, startTs: timestamp, endTs: timestamp, totalElapsedMs: nonnegative,
    activeWatchMs: nonnegative, browseMs: nonnegative, adMs: nonnegative.optional(), shortsWatchMs: nonnegative, shortsBrowseMs: nonnegative, videoIds: z.array(id), channelIds: z.array(id),
  })),
  visits: z.array(z.object({ visitId: id, videoId: id })),
  notes: z.array(z.object({
    noteId: id, videoId: id, timestampSec: nonnegative, content: text, tags: z.array(text), kind: z.enum(['note', 'bookmark']),
    createdTs: timestamp, updatedTs: timestamp,
  })),
  collections: z.array(z.object({ collectionId: id, title: text, description: text, playlistId: id.optional(), videoIds: z.array(id), createdTs: timestamp })),
  categoryRules: z.array(z.object({ pattern: id, category: id })),
  dailyRollups: z.array(z.object({ dateKey: day, watchMs: nonnegative, browseMs: nonnegative, adMs: nonnegative.optional(), speedSavedMs: nonnegative.optional(), byVideoType: byType, byBrowseContext: z.record(page, nonnegative) })),
  shortsTransitions: z.array(z.object({ transitionId: id, timestamp })),
  importedHistory: z.array(z.object({ eventId: id, videoId: id, timestamp })).default([]),
});

export const backupTables = ['viewingSegments', 'videos', 'channels', 'sessions', 'visits', 'notes', 'collections', 'categoryRules', 'dailyRollups', 'shortsTransitions', 'importedHistory'] as const;
export const RESTORED_SETTINGS = 'restored-settings';
export type Backup = z.infer<typeof backupSchema>;

export async function readImport(file: Blob): Promise<unknown> {
  if (file.size > 150 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 150 MB.');
  try { return JSON.parse(await file.text()) as unknown; }
  catch { throw new Error('This file is not valid JSON.'); }
}

export function parseBackup(value: unknown): Backup {
  const result = backupSchema.safeParse(value);
  if (!result.success) {
    const path = result.error.issues[0]?.path.join('.') || 'backup structure';
    throw new Error('This file is not a supported trackIT backup. Check ' + path + '.');
  }
  const data = result.data;
  const sessionIds = new Set(data.sessions.map(item => item.sessionId));
  const videoIds = new Set(data.videos.map(item => item.videoId));
  if (data.viewingSegments.some(item => !sessionIds.has(item.sessionId)) || data.notes.some(note => !videoIds.has(note.videoId))) {
    throw new Error('The backup has records with missing sessions or videos.');
  }
  return data;
}

export async function replaceBackup(data: Backup, store: IntelligenceDatabase = db) {
  const segments: StoredSegment[] = data.viewingSegments.map(row => ({
    ...row, open: 0, finalized: true, recovered: undefined, dayKeys: [...splitByDay(row).keys()],
  }));
  await store.transaction('rw', [...backupTables.map(name => store[name]), store.privateState], async () => {
    for (const name of backupTables) await store[name].clear();
    await store.viewingSegments.bulkAdd(segments);
    await store.videos.bulkAdd(data.videos);
    await store.channels.bulkAdd(data.channels);
    await store.sessions.bulkAdd(data.sessions);
    await store.visits.bulkAdd(data.visits);
    await store.notes.bulkAdd(data.notes);
    await store.collections.bulkAdd(data.collections);
    await store.categoryRules.bulkAdd(data.categoryRules);
    await store.dailyRollups.bulkAdd(data.dailyRollups);
    await store.shortsTransitions.bulkAdd(data.shortsTransitions);
    await store.importedHistory.bulkAdd(data.importedHistory);
    await store.privateState.put({ key: RESTORED_SETTINGS, value: data.settings });
  });
}

type TakeoutRow = { event: ImportedWatch; title: string; channelTitle: string; channelId: string; videoType: 'regular' | 'short' | 'live' };

export function parseTakeout(value: unknown): TakeoutRow[] {
  if (!Array.isArray(value)) throw new Error('Choose the watch-history.json file exported by Google Takeout.');
  const entries = new Map<string, TakeoutRow>();
  for (const row of value) {
    if (!row || typeof row !== 'object' || typeof row.titleUrl !== 'string' || typeof row.time !== 'string'
      || typeof row.title !== 'string' || !/^Watched\s/i.test(row.title)) continue;
    try {
      const { videoId, type: videoType } = parseYouTubeLink(row.titleUrl);
      const ts = Date.parse(row.time);
      if (!videoId || !Number.isFinite(ts) || ts <= 0 || ts > Date.now() + 86_400_000) continue;
      const subtitle = Array.isArray(row.subtitles) ? row.subtitles[0] : undefined;
      const eventId = videoId + ':' + ts;
      let channelId = '';
      if (typeof subtitle?.url === 'string') {
        try {
          const url = new URL(subtitle.url);
          const slug = url.pathname.slice(1).replace(/\/$/, '');
          if (url.protocol === 'https:' && ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)
            && /^(?:@[^/]+|channel\/[\w-]+|c\/[\w-]+|user\/[\w-]+)$/.test(slug)) channelId = slug.slice(0, 250);
        } catch { /* Keep video history when channel metadata is unavailable. */ }
      }
      entries.set(eventId, {
        event: { eventId, videoId, timestamp: ts }, videoType, title: row.title.replace(/^Watched\s+/i, '').trim().slice(0, 1000),
        channelTitle: typeof subtitle?.name === 'string' ? subtitle.name.slice(0, 500) : '', channelId,
      });
    } catch { /* Skip deleted videos and unsupported URLs from the export. */ }
  }
  if (!entries.size) throw new Error('No supported YouTube viewing events were found in this Takeout file.');
  return [...entries.values()];
}

export async function importTakeout(rows: TakeoutRow[], store: IntelligenceDatabase = db): Promise<number> {
  return store.transaction('rw', [store.importedHistory, store.videos, store.categoryRules], async () => {
    const rules = await store.categoryRules.toArray();
    const byVideo = new Map<string, TakeoutRow>();
    for (const row of rows) {
      const latest = byVideo.get(row.event.videoId);
      if (!latest || latest.event.timestamp <= row.event.timestamp) byVideo.set(row.event.videoId, row);
    }
    const ids = [...byVideo.keys()];
    const videos = await store.videos.bulkGet(ids);
    await store.videos.bulkPut(ids.map((id, index) => {
      const imported = byVideo.get(id)!;
      const previous = videos[index];
      const record = previous ?? newVideo({ videoId: id, title: '', durationSec: 0, channelId: '', channelTitle: '', videoType: imported.videoType }, rules);
      record.title ||= imported.title;
      record.channelId ||= imported.channelId;
      record.channelTitle ||= imported.channelTitle;
      record.importedAt = Math.max(record.importedAt ?? 0, imported.event.timestamp);
      if (record.categorySource === 'rule') record.category = classifyWithRules(record, rules);
      return record;
    }));
    const events = rows.map(row => row.event);
    const existing = await store.importedHistory.bulkGet(events.map(event => event.eventId));
    const fresh = events.filter((_event, index) => !existing[index]);
    await store.importedHistory.bulkAdd(fresh);
    return fresh.length;
  });
}
