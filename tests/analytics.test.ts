import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { describe, expect, it, vi } from 'vitest';
import { getAnalytics, rangeSegments } from '../src/db/analyticsRepository';
import { localDay } from '../src/db/rollups';
import { IntelligenceDatabase } from '../src/db/schema';
import { saveCheckpoint } from '../src/db/repositories';
import { defaultSettings } from '../src/types/analytics';
import type { SegmentDraft, VideoMetadata } from '../src/types/telemetry';
import { classifyWithRules } from '../src/engine/classifier';
import { classifyBatch } from '../src/engine/aiClassifier';
import { calendarDays, resolveRange } from '../src/dashboard/dateRanges';

const video: VideoMetadata = { videoId: 'sample', title: 'Python demo', channelTitle: 'Studio', channelId: '@studio', videoType: 'short', durationSec: 100 };
const midnight = localDay(new Date(2026, 11, 2, 12).getTime()).start;
const segment: SegmentDraft = { segmentId: 'segment', visitId: 'visit', videoId: video.videoId, kind: 'playback', videoType: 'short',
  pageContext: 'shorts', playbackContext: 'foreground', startTs: midnight - 1000, endTs: midnight + 2000,
  activeWatchMs: 3000, startVideoTimeSec: 10, endVideoTimeSec: 13, videoDurationSec: 100, playbackRate: 1,
  isFullscreen: false, isPip: false, loopCount: 0, finalized: true };

describe('historical analytics', () => {
  it('clips midnight playback and watched coverage, and reads the segment once across both days', async () => {
    const store = new IntelligenceDatabase(crypto.randomUUID());
    try {
      await saveCheckpoint([segment], [video], [{ transitionId: 'swipe', fromVideoId: 'old', toVideoId: video.videoId, timestamp: midnight + 500 }], defaultSettings, store);
      const today = await getAnalytics({ start: midnight, end: midnight + 86_400_000 }, store);
      expect(today.totals.watchMs).toBe(2000);
      expect(today.totals.byVideoType.short).toBe(2000);
      expect(today.shorts).toMatchObject({ views: 1, sessions: 1, swipes: 1 });
      expect(today.averageCompletion).toBe(2);
      expect(today.channelStats[0]).toMatchObject({ id: '@studio', days: 1, ms: 2000 });
      expect(today.heatmap.flat().reduce((sum, ms) => sum + ms, 0)).toBe(2000);
      expect(await rangeSegments({ start: midnight - 5000, end: midnight + 5000 }, store)).toHaveLength(1);
    } finally { await store.delete(); }
  });

  it('migrates an existing v1 database to the intersecting day index', async () => {
    const name = crypto.randomUUID();
    const before = new Dexie(name);
    before.version(1).stores({ viewingSegments: '&segmentId' });
    await before.table('viewingSegments').add({ ...segment, sessionId: 'legacy', open: 0 });
    before.close();
    const store = new IntelligenceDatabase(name);
    try {
      expect(await rangeSegments({ start: midnight, end: midnight + 1000 }, store)).toHaveLength(1);
    } finally { await store.delete(); }
  });

  it('validates date inputs and keeps the end day inclusive', () => {
    const valid = resolveRange('Custom', '2026-12-01', '2026-12-02', midnight);
    expect(valid?.end).toBe(localDay(midnight).end);
    expect(calendarDays(valid!)).toBe(2);
    expect(resolveRange('Custom', '2026-02-30', '2026-03-02', midnight)).toBeNull();
  });

  it('prioritizes user channel and specific keyword rules over the defaults', () => {
    const rules = [{ pattern: 'channel:@studio', category: 'Music' }, { pattern: 'keyword:python', category: 'Gaming' }, { pattern: 'keyword:python demo', category: 'Science' }];
    expect(classifyWithRules(video, rules)).toBe('Music');
    expect(classifyWithRules(video, rules.slice(1))).toBe('Science');
    expect(classifyWithRules(video, [])).toBe('Programming');
  });

  it('sends only selected titles and channels and accepts only registered categories', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ categories: ['Programming', 'Unexpected'] }) } }] })));
    expect(await classifyBatch('openai', 'gpt-4o-mini', 'sample-key', [video, video], fetcher)).toEqual(['Programming', null]);
    const request = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(request[0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(request[1].body).not.toContain('durationSec');
    expect(request[1].body).not.toContain('sample-key');
  });
});
