import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { getAnalytics } from '../src/db/analyticsRepository';
import { completionBands, channelPatterns } from '../src/dashboard/viewingPatterns';
import { IntelligenceDatabase } from '../src/db/schema';
import { encodeSettings, decodeSettings } from '../src/db/settingsStorage';
import { saveCheckpoint, newVideo, wipeDatabase } from '../src/db/repositories';
import { agencyTotals, entrySource, pageSource } from '../src/engine/discovery';
import { defaultSettings } from '../src/types/analytics';
import type { SegmentDraft, VideoMetadata } from '../src/types/telemetry';

const range = { start: 100_000, end: 500_000 };
const video: VideoMetadata = { videoId: 'one', title: 'Private lesson', channelId: '@school', channelTitle: 'School', durationSec: 120, videoType: 'regular' };
function segment(id: string, start: number, ms: number, overrides: Partial<SegmentDraft> = {}): SegmentDraft {
  return { segmentId: id, visitId: id, kind: 'playback', videoId: 'one', videoType: 'regular', pageContext: 'watch',
    playbackContext: 'foreground', startTs: start, endTs: start + ms, activeWatchMs: ms, startVideoTimeSec: 0,
    endVideoTimeSec: ms / 1000, videoDurationSec: 120, playbackRate: 1, isFullscreen: false, isPip: false,
    loopCount: 0, finalized: true, ...overrides };
}

describe('discovery and viewing patterns', () => {
  it('only attributes recognized starts and keeps unknown playback out of the denominator', () => {
    expect(pageSource(new URL('https://www.youtube.com/results?search_query=private'))).toBe('search');
    expect(pageSource(new URL('https://www.youtube.com/feed/subscriptions'))).toBe('subscriptions');
    expect(pageSource(new URL('https://www.youtube.com/playlist?list=WL'))).toBe('saved');
    expect(pageSource(new URL('https://other.test/results'))).toBeUndefined();
    expect(entrySource('https://school.test/lesson/123', 'navigate')).toBe('direct');
    expect(entrySource('https://www.youtube.com/watch?v=x', 'navigate')).toBeUndefined();
    expect(entrySource('https://www.youtube.com/', 'reload')).toBeUndefined();
    expect(agencyTotals({ search: 3100, home: 2000, autoplay: 4900, unknown: 9000 }, {})).toMatchObject({ chosenPct: 31, known: 10000, unknown: 9000 });
    expect(agencyTotals({ home: 1000 }, { home: 'sought' }).chosenPct).toBe(100);
    expect(agencyTotals({ unknown: 1000 }, {}).chosenPct).toBeNull();
  });

  it('separates concurrent background, foreground and PiP and counts distinct Short visits across segment splits', async () => {
    const store = new IntelligenceDatabase(crypto.randomUUID());
    const short = { ...video, videoId: 'short', videoType: 'short' as const, durationSec: 20 };
    const shorts = { videoId: 'short', pageContext: 'shorts', videoType: 'short', discovery: 'shorts' } as const;
    try {
      await saveCheckpoint([
        segment('early', 101000, 6000, { ...shorts, visitId: 'first' }),
        segment('split', 107000, 4000, { ...shorts, visitId: 'first' }),
        segment('next', 113000, 8000, shorts),
        segment('away', 122000, 5000, { discovery: 'search' }),
        segment('later', 128000, 2000, shorts),
        segment('background', 125000, 10000, { playbackContext: 'background', discovery: 'home' }),
        segment('pip', 140000, 1000, { playbackContext: 'pip' }),
      ], [video, short], [], defaultSettings, store);
      const data = await getAnalytics(range, store);
      expect(data).toMatchObject({ backgroundMs: 10000, pipMs: 1000, discovery: { search: 5000, home: 10000, shorts: 20000, unknown: 1000 } });
      expect(data.shorts).toMatchObject({ longestStreak: 18000, views: 3, unique: 1, averageMs: 20000 / 3 });
      expect(completionBands(data)).toMatchObject([{ count: 1, average: 8, finishRate: 0 }]);
      expect(channelPatterns(data, null, range.start, range.end)).toMatchObject({ novelty: 100, concentration: 100, faded: [] });
    } finally { await store.delete(); }
  });

  it('protects historical identifiers, notes, queued imports, license credentials and channel budgets across reopen', async () => {
    const name = crypto.randomUUID();
    const old = new Dexie(name);
    old.version(4).stores({ videos: '&videoId, channelId, lastWatchedTs', shortsTransitions: '&transitionId, timestamp' });
    await old.table('videos').add(newVideo(video));
    await old.table('shortsTransitions').add({ transitionId: 'a', timestamp: 1, fromVideoId: 'secret1', toVideoId: 'secret2' });
    old.close();
    let store = new IntelligenceDatabase(name);
    try {
      expect((await store.videos.where('channelId').equals('@school').first())?.title).toBe('Private lesson');
      expect(await store.shortsTransitions.get('a')).toEqual({ transitionId: 'a', timestamp: 1 });
      await store.notes.add({ noteId: 'n', videoId: 'one', timestampSec: 2, content: 'confidential note', tags: ['secret'], kind: 'note', createdTs: 1, updatedTs: 1 });
      await store.privateState.put({ key: 'polar-device', value: { key: 'unit-license-input' } });
      await store.restoreQueue.add({ jobId: 'import', createdTs: 1, file: new Blob(['private import']) });
      const record = await encodeSettings({ ...defaultSettings, budgets: [{ category: 'channel:@school', enabled: true, dailyLimitMin: 3, enforcement: 'progress' }] }, store);
      expect(JSON.stringify(record)).not.toContain('@school');
      const native = store.backendDB();
      for (const table of ['videos', 'notes', 'restoreQueue', 'privateState']) {
        const raw = await new Promise<Record<string,unknown>[]>((resolve, reject) => {
          const req = native.transaction(table).objectStore(table).getAll();
          req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
        });
        expect(raw[0]?.sealed).toBeInstanceOf(Uint8Array);
        expect(JSON.stringify(raw)).not.toMatch(/Private lesson|confidential note|unit-license-input|@school|private import/);
        if (table === 'videos') expect(typeof raw[0]?.videoId).not.toBe('string');
      }
      store.close(); store = new IntelligenceDatabase(name);
      expect((await store.videos.bulkGet(['one']))[0]?.title).toBe('Private lesson');
      expect((await store.notes.where('videoId').equals('one').first())?.content).toBe('confidential note');
      expect(await (await store.restoreQueue.get('import'))!.file.text()).toBe('private import');
      expect((await decodeSettings(record, store)).budgets[0]?.category).toBe('channel:@school');
      await wipeDatabase(store);
      expect(await store.videos.count()).toBe(0);
      expect(await store.privateState.count()).toBe(0);
    } finally { await store.delete(); }
  });
});
