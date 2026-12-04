import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recoverUnfinalizedSegments, saveCheckpoint, saveNote, wipeDatabase } from '../src/db/repositories';
import { localDay } from '../src/db/rollups';
import { IntelligenceDatabase } from '../src/db/schema';
import { defaultSettings } from '../src/types/analytics';
import type { SegmentDraft, VideoMetadata } from '../src/types/telemetry';

let store: IntelligenceDatabase;
const day = localDay(new Date(2026, 9, 20, 12).getTime());
const video: VideoMetadata = {
  videoId: 'video', title: 'Learn Python', channelId: '@developer', channelTitle: 'Developer',
  videoType: 'regular', durationSec: 100,
};
function draft(overrides: Partial<SegmentDraft> = {}): SegmentDraft {
  return {
    segmentId: 'first', visitId: 'visit', videoId: video.videoId, videoType: 'regular',
    kind: 'playback', pageContext: 'watch', playbackContext: 'foreground',
    startTs: day.start, endTs: day.start + 5000, activeWatchMs: 5000,
    startVideoTimeSec: 0, endVideoTimeSec: 5, videoDurationSec: 100,
    playbackRate: 1, isFullscreen: false, isPip: false, loopCount: 0, finalized: false,
    ...overrides,
  };
}

describe('extension database', () => {
  beforeEach(() => { store = new IntelligenceDatabase(crypto.randomUUID()); });
  afterEach(async () => { await store.delete(); });

  it('extends a checkpoint in place and applies retries exactly once to every aggregate', async () => {
    const first = draft();
    const second = draft({ endTs: day.start + 10_000, endVideoTimeSec: 10, activeWatchMs: 10_000, finalized: true });
    await saveCheckpoint([first, first], [video], [], defaultSettings, store);
    await saveCheckpoint([second, first, second], [video], [], defaultSettings, store);
    expect(await store.viewingSegments.count()).toBe(1);
    expect(await store.videos.get('video')).toMatchObject({
      totalWatchMs: 10_000, watchCount: 1, coverage: [[0, 10]], completionPct: 10, category: 'Programming',
    });
    expect(await store.channels.get('@developer')).toMatchObject({ totalWatchMs: 10_000, videosWatchedCount: 1 });
    expect(await store.sessions.get('first')).toMatchObject({ activeWatchMs: 10_000, channelIds: ['@developer'] });
    expect(await store.dailyRollups.get(day.key)).toMatchObject({ watchMs: 10_000, browseMs: 0 });
  });

  it('recovers a stale segment at its last checkpoint without charging crash downtime', async () => {
    const segment = draft();
    await saveCheckpoint([segment], [video], [], defaultSettings, store);
    expect(await recoverUnfinalizedSegments(segment.endTs + 14_000, store)).toBe(0);
    expect(await recoverUnfinalizedSegments(segment.endTs + 16_000, store)).toBe(1);
    expect(await recoverUnfinalizedSegments(segment.endTs + 30_000, store)).toBe(0);
    expect(await store.viewingSegments.get(segment.segmentId)).toMatchObject({
      finalized: true, endTs: segment.endTs, activeWatchMs: segment.activeWatchMs,
    });
    expect(await store.dailyRollups.get(day.key)).toMatchObject({ watchMs: 5000 });
  });

  it('accepts a newer checkpoint after recovery and cannot charge a replay twice', async () => {
    const first = draft();
    await saveCheckpoint([first], [video], [], defaultSettings, store);
    await recoverUnfinalizedSegments(first.endTs + 20_000, store);
    const next = draft({ endTs: first.endTs + 1000, endVideoTimeSec: 6, activeWatchMs: 6000 });
    await Promise.all([saveCheckpoint([next], [], [], defaultSettings, store), saveCheckpoint([next], [], [], defaultSettings, store)]);
    expect(await store.viewingSegments.get(first.segmentId)).toMatchObject({ activeWatchMs: 6000, open: 1 });
    expect(await store.dailyRollups.get(day.key)).toMatchObject({ watchMs: 6000 });
    await saveCheckpoint([{ ...next, finalized: true }], [], [], defaultSettings, store);
    expect(await store.viewingSegments.get(first.segmentId)).toMatchObject({ finalized: true, open: 0 });
  });

  it('splits midnight rollups, records independent visits, and updates late channel metadata', async () => {
    const first = draft({ startTs: day.end - 3000, endTs: day.end + 2000, finalized: true });
    const second = draft({ segmentId: 'second', visitId: 'second-visit',
      startTs: day.end + 11_000, endTs: day.end + 16_000, finalized: true });
    await saveCheckpoint([first, second], [], [], defaultSettings, store);
    await saveCheckpoint([], [video], [], defaultSettings, store);
    expect(await store.dailyRollups.get(day.key)).toMatchObject({ watchMs: 3000 });
    expect(await store.dailyRollups.get(localDay(day.end).key)).toMatchObject({ watchMs: 7000 });
    expect(await store.videos.get(video.videoId)).toMatchObject({ watchCount: 2, completionPct: 5 });
    expect(await store.sessions.count()).toBe(1);
    expect(await store.sessions.get('first')).toMatchObject({ channelIds: ['@developer'] });
  });

  it('keeps notes local and deletes all tables together', async () => {
    await saveCheckpoint([draft()], [video], [], defaultSettings, store);
    await saveNote({
      noteId: 'note', videoId: video.videoId, timestampSec: 5, content: '**Important**',
      tags: ['review'], kind: 'note', createdTs: day.start, updatedTs: day.start,
    }, video, store);
    expect((await store.notes.get('note'))?.content).toBe('**Important**');
    await wipeDatabase(store);
    const userTables = store.tables.filter(table => table.name !== 'archiveKeys');
    expect(await Promise.all(userTables.map(table => table.count()))).toEqual(userTables.map(() => 0));
    expect((await store.table('archiveKeys').get('profile')).wrapping.extractable).toBe(false);
  });
});
