import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { getAnalytics, rangeSegments } from '../src/db/analyticsRepository';
import { localDay } from '../src/db/rollups';
import { IntelligenceDatabase, type StoredSegment } from '../src/db/schema';
import { shiftDay } from '../src/dashboard/dateRanges';

it('uses the day and compound activity indexes with 100,000 viewing segments', async () => {
  const store = new IntelligenceDatabase(crypto.randomUUID());
  const origin = localDay(new Date(2025, 0, 1, 12).getTime()).start;
  const dates = Array.from({ length: 400 }, (_, index) => localDay(shiftDay(origin, index)));
  try {
    for (let offset = 0; offset < 100_000; offset += 5000) {
      const batch = Array.from({ length: 5000 }, (_, index): StoredSegment => {
        const n = offset + index;
        const day = dates[n % dates.length]!;
        const startTs = day.start + Math.floor(n / dates.length) * 60_000;
        return {
          segmentId: 'range-' + n, sessionId: day.key, visitId: null, videoId: null, kind: 'browse', videoType: null, pageContext: 'home',
          playbackContext: 'foreground', startTs, endTs: startTs + 1000, activeWatchMs: 1000, startVideoTimeSec: 0, endVideoTimeSec: 0,
          videoDurationSec: 0, playbackRate: 1, isFullscreen: false, isPip: false, loopCount: 0, finalized: true, open: 0, dayKeys: [day.key],
        };
      });
      await store.viewingSegments.bulkAdd(batch);
    }
    expect(await store.viewingSegments.count()).toBe(100_000);
    const target = dates[200]!;
    const start = performance.now();
    const rows = await rangeSegments(target, store);
    const rangeMs = performance.now() - start;
    const compound = await store.viewingSegments.where('[kind+startTs]').between(['browse', target.start], ['browse', target.end], true, false).count();
    const aggregateStarted = performance.now();
    const data = await getAnalytics(target, store);
    const aggregateMs = performance.now() - aggregateStarted;
    expect(rows).toHaveLength(250);
    expect(compound).toBe(250);
    expect(data.totals.browseMs).toBe(250_000);
    console.info('100,000 segment fixture: day query ' + rangeMs.toFixed(1) + ' ms; one-day analytics ' + aggregateMs.toFixed(1) + ' ms');
  } finally { await store.delete(); }
}, 30_000);
