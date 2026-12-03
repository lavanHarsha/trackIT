import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reportMetrics, reportRankings, wrappedRange } from '../src/dashboard/reports';
import { shiftDay } from '../src/dashboard/dateRanges';
import { budgetUsage, getAnalytics } from '../src/db/analyticsRepository';
import { createCollection } from '../src/db/knowledgeRepository';
import { getLearningSnapshot } from '../src/db/learningRepository';
import { saveCheckpoint } from '../src/db/repositories';
import { localDay } from '../src/db/rollups';
import { IntelligenceDatabase } from '../src/db/schema';
import { defaultSettings } from '../src/types/analytics';
import type { SegmentDraft, VideoMetadata } from '../src/types/telemetry';

const now = new Date(2026, 11, 3, 12).getTime();
const today = localDay(now);
const music: VideoMetadata = {
  videoId: 'music000001', title: 'Official music video', channelId: '@music', channelTitle: 'Music', videoType: 'regular', durationSec: 3600,
};
const lesson: VideoMetadata = {
  videoId: 'lesson00001', title: 'A weekend diary', channelId: '@author', channelTitle: 'Author', videoType: 'regular', durationSec: 600,
};
let store: IntelligenceDatabase;

function play(id: string, video: VideoMetadata, start: number, duration: number, rate = 1): SegmentDraft {
  return {
    segmentId: id, visitId: id, videoId: video.videoId, videoType: video.videoType, playlistId: video.playlistId,
    pageContext: 'watch', playbackContext: 'foreground', kind: 'playback', startTs: start, endTs: start + duration,
    activeWatchMs: duration, startVideoTimeSec: 0, endVideoTimeSec: duration / 1000 * rate, videoDurationSec: video.durationSec,
    playbackRate: rate, isFullscreen: false, isPip: false, loopCount: 0, finalized: true,
  };
}

describe('trackIT analytics and Learning Studio', () => {
  beforeEach(() => { store = new IntelligenceDatabase(crypto.randomUUID()); });
  afterEach(async () => { await store.delete(); });

  it('separates measured ads from watch time, budgets, topic stats and speed savings', async () => {
    const video = play('speed', music, today.start, 1_800_000, 2);
    const ad: SegmentDraft = {
      ...play('ad', music, today.start + 1_800_000, 30_000, 2), kind: 'ad', visitId: null,
      videoId: null, videoType: null, startVideoTimeSec: 0, endVideoTimeSec: 0, videoDurationSec: 0,
    };
    await saveCheckpoint([video, ad, ad], [music], [], { ...defaultSettings, trackAds: true }, store);
    const totals = { watchMs: 1_800_000, adMs: 30_000, browseMs: 0, speedSavedMs: 1_800_000 };
    const analytics = await getAnalytics(today, store);
    expect(analytics.totals).toMatchObject(totals);
    expect(analytics.days[0]).toMatchObject(totals);
    expect(await store.dailyRollups.get(today.key)).toMatchObject(totals);
    expect(analytics.sessionStats[0]).toMatchObject({ watchMs: 1_800_000, adMs: 30_000, videos: 1 });
    expect(await budgetUsage(today, store)).toEqual({ 'All playback': 1_800_000, Music: 1_800_000, 'channel:@music': 1_800_000 });
    expect([...analytics.videoStats.keys()]).toEqual([music.videoId]);
  });

  it('ranks viewing time separately from repeat plays and respects privacy and plan gates', async () => {
    const start = today.start;
    await saveCheckpoint([
      play('1', lesson, start, 360_000),
      play('2', music, start + 400_000, 120_000),
      play('3', music, start + 550_000, 120_000),
    ], [lesson, music], [], defaultSettings, store);
    const data = await getAnalytics(today, store);
    const ranks = reportRankings(data);
    expect(ranks.videos[0]?.id).toBe(lesson.videoId);
    expect(ranks.videosByVisits[0]?.id).toBe(music.videoId);
    expect(ranks.channels[0]?.id).toBe('@author');
    expect(ranks.channelsByVisits[0]?.id).toBe('@music');
    expect(ranks.musicByVisits[0]?.visits).toBe(2);
    expect(reportMetrics(data, null, today, true)).toContainEqual(expect.objectContaining({ key: 'revisit-share', value: '33%' }));
    expect(reportMetrics(data, null, today).some(metric => metric.key === 'revisit-share')).toBe(false);
    const filtered = await getAnalytics(today, store, { channels: ['@music'], topics: [] });
    expect(reportRankings(filtered).music).toEqual([]);
    expect(filtered.totals.watchMs).toBe(360_000);
  });

  it('uses full historical calendar periods and clips an ongoing recap at today', () => {
    expect(wrappedRange('Monthly', new Date(2026, 9, 4).getTime(), now)).toEqual({
      start: new Date(2026, 9, 1).getTime(), end: new Date(2026, 10, 1).getTime(),
    });
    expect(wrappedRange('Yearly', new Date(2025, 2, 4).getTime(), now).end).toBe(new Date(2026, 0, 1).getTime());
    expect(wrappedRange('Monthly', new Date(2026, 11, 1).getTime(), now).end).toBe(today.end);
  });

  it('measures learning from educational channel tags and explicit overrides independently of the report date', async () => {
    const twoDaysAgo = shiftDay(today.start, -2);
    const yesterday = shiftDay(today.start, -1);
    const tagged = play('tagged', lesson, yesterday, 15_000);
    const excluded = play('excluded', music, today.start, 10_000);
    await saveCheckpoint([tagged, excluded], [lesson, music], [], defaultSettings, store);
    await store.channels.update(lesson.channelId, { tag: 'educational' });
    await store.videos.update(music.videoId, { learningOverride: 'exclude', inLearningLibrary: true });
    const snapshot = await getLearningSnapshot({ start: twoDaysAgo, end: yesterday }, 0, now, store);
    expect(snapshot).toMatchObject({ watch: 0, weekly: 15_000, streak: 1 });
    expect(await getLearningSnapshot(null, 0, shiftDay(now, 2), store)).toMatchObject({ watch: 0, weekly: 15_000, streak: 0 });
    await store.videos.update(music.videoId, { learningOverride: 'include' });
    expect(await getLearningSnapshot(today, 0, now, store)).toMatchObject({ watch: 10_000, weekly: 25_000, streak: 2 });
  });

  it('seeds a linked playlist from local playback and appends future lessons once per video', async () => {
    const playlist = { ...lesson, playlistId: 'PLtrackit' };
    await saveCheckpoint([play('first', playlist, today.start, 5000)], [playlist], [], defaultSettings, store);
    const link = 'https://www.youtube.com/playlist?list=PLtrackit';
    await createCollection('Lessons', '', link, false, store);
    await expect(createCollection('More', '', '', false, store)).rejects.toThrow('one learning collection');
    await createCollection('Another course', '', '', true, store);
    const second = { ...music, playlistId: playlist.playlistId };
    await saveCheckpoint([play('second', second, today.start + 5000, 5000), play('repeat', second, today.start + 10_000, 5000)],
      [second], [], defaultSettings, store);
    const data = await getLearningSnapshot(today, 0, now, store);
    expect(data.collections.find(item => item.playlistId === playlist.playlistId)?.videoIds).toEqual([lesson.videoId, second.videoId]);
    expect(data.watch).toBe(15_000);
  });

  it('starts a new session only after the configured idle gap', async () => {
    const start = today.start;
    await saveCheckpoint([
      play('first', lesson, start, 5000),
      play('same', lesson, start + 20 * 60_000, 5000),
      play('new', lesson, start + 41 * 60_000, 5000),
    ], [lesson], [], defaultSettings, store);
    expect(await store.sessions.count()).toBe(2);
    expect(await store.sessions.get('first')).toMatchObject({ activeWatchMs: 10_000, totalElapsedMs: 20 * 60_000 + 5000 });
    expect(await store.sessions.get('new')).toMatchObject({ activeWatchMs: 5000 });
  });
});
