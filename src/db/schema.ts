import Dexie, { type EntityTable } from 'dexie';
import { protectArchive } from './archiveProtection';
import { splitByDay } from './rollups';
import type { DailyRollup } from '../types/analytics';
import type {
  CategoryRule, ChannelRecord, LearningCollection, ShortsTransition, TimestampNote,
  VideoRecord, VideoType, ViewingSegment, ViewingSession,
} from '../types/telemetry';

export type StoredSegment = ViewingSegment & { open: 0 | 1; recovered?: boolean; dayKeys?: string[] };
export type StoredVideo = VideoRecord & {
  watchedDays: string[];
  typeWatchMs: Record<VideoType, number>;
};

export type ImportedWatch = { eventId: string; videoId: string; timestamp: number };

export class IntelligenceDatabase extends Dexie {
  viewingSegments!: EntityTable<StoredSegment, 'segmentId'>;
  videos!: EntityTable<StoredVideo, 'videoId'>;
  channels!: EntityTable<ChannelRecord, 'channelId'>;
  sessions!: EntityTable<ViewingSession, 'sessionId'>;
  visits!: EntityTable<{ visitId: string; videoId: string }, 'visitId'>;
  notes!: EntityTable<TimestampNote, 'noteId'>;
  collections!: EntityTable<LearningCollection, 'collectionId'>;
  categoryRules!: EntityTable<CategoryRule, 'pattern'>;
  dailyRollups!: EntityTable<DailyRollup, 'dateKey'>;
  shortsTransitions!: EntityTable<ShortsTransition, 'transitionId'>;
  importedHistory!: EntityTable<ImportedWatch, 'eventId'>;
  privateState!: EntityTable<{ key: string; value: unknown }, 'key'>;
  restoreQueue!: EntityTable<{ jobId: string; file: Blob; createdTs: number }, 'jobId'>;

  // Keep the storage name stable so renamed builds open existing archives.
  constructor(name = 'youtube-intelligence') {
    super(name);
    const migrateArchive = protectArchive(this);
    this.version(1).stores({
      viewingSegments: '&segmentId, sessionId, kind, videoId, videoType, startTs, endTs, [open+endTs], [kind+startTs], [videoType+startTs]',
      videos: '&videoId, channelId, videoType, category, lastWatchedTs, completionPct',
      channels: '&channelId, tag, totalWatchMs, lastWatchedTs',
      sessions: '&sessionId, dateKey, startTs, endTs',
      visits: '&visitId, videoId',
      notes: '&noteId, videoId, createdTs, *tags',
      collections: '&collectionId, createdTs',
      categoryRules: '&pattern, category',
      dailyRollups: '&dateKey',
      shortsTransitions: '&transitionId, timestamp',
    });
    this.version(2).stores({
      viewingSegments: '&segmentId, sessionId, kind, videoId, videoType, startTs, endTs, [open+endTs], [kind+startTs], [videoType+startTs], *dayKeys',
    }).upgrade(tx => tx.table<StoredSegment>('viewingSegments').toCollection().modify(row => {
      row.dayKeys = [...splitByDay(row).keys()];
    }));
    this.version(3).stores({ importedHistory: '&eventId, videoId, timestamp', privateState: '&key', restoreQueue: '&jobId, createdTs' });
    this.version(4).stores({
      videos: '&videoId, channelId, videoType, category, lastWatchedTs, completionPct, playlistId',
      collections: '&collectionId, createdTs, playlistId',
    });
    this.version(5).stores({
      viewingSegments: '&segmentId, sessionId, videoId, startTs, endTs, [open+endTs], [kind+startTs], *dayKeys',
      visits: '&visitId',
    }).upgrade(tx => tx.table('shortsTransitions').toCollection().modify(row => {
      delete row.fromVideoId;
      delete row.toVideoId;
    }));
    this.version(6).stores({
      archiveKeys: '&id',
      videos: '&videoId, channelId, lastWatchedTs, playlistId',
      sessions: '&sessionId, endTs',
      channels: '&channelId, tag',
      notes: '&noteId, videoId, createdTs',
    }).upgrade(migrateArchive);
  }
}

export const db = new IntelligenceDatabase();
