import { rangeSegments } from './analyticsRepository';
import { countsAsLearning } from './knowledgeRepository';
import { activityInRange, localDateKey, localDay } from './rollups';
import { db } from './schema';
import { shiftDay, type DateRange } from '../dashboard/dateRanges';

export async function getLearningSnapshot(range: DateRange | null, earliest: number, now: number, store = db) {
  return store.transaction('r', [store.collections, store.videos, store.channels, store.viewingSegments], async () => {
    const [collections, recentVideos, channels] = await Promise.all([
      store.collections.orderBy('createdTs').toArray(),
      store.videos.orderBy('lastWatchedTs').reverse().limit(250).toArray(),
      store.channels.where('tag').equals('educational').primaryKeys(),
    ]);
    const collected = new Set(collections.flatMap(collection => collection.videoIds));
    const educational = new Set(channels);
    const catalog = new Map(recentVideos.map(video => [video.videoId, video]));
    async function loadVideos(ids: Iterable<string>) {
      for (const video of await store.videos.bulkGet([...new Set(ids)].filter(id => !catalog.has(id)))) {
        if (video) catalog.set(video.videoId, video);
      }
    }
    await loadVideos(collected);
    async function learned(period: DateRange) {
      const rows = await rangeSegments(period, store);
      await loadVideos(rows.flatMap(row => row.videoId ? [row.videoId] : []));
      const topics = new Map<string, number>();
      const days = new Map<string, number>();
      const studied = new Set<string>();
      let watch = 0;
      for (const row of rows) {
        const video = row.videoId ? catalog.get(row.videoId) : undefined;
        if (!video || !countsAsLearning(video, collected, educational)) continue;
        const ms = activityInRange(row, period.start, period.end);
        if (!ms) continue;
        watch += ms;
        studied.add(video.videoId);
        topics.set(video.category, (topics.get(video.category) ?? 0) + ms);
        for (let cursor = Math.max(period.start, row.startTs), end = Math.min(period.end, row.endTs); cursor < end;) {
          const day = localDay(cursor);
          const stop = Math.min(end, day.end);
          days.set(day.key, (days.get(day.key) ?? 0) + activityInRange(row, cursor, stop));
          cursor = stop;
        }
      }
      return { watch, studied, topics, days };
    }
    const today = localDay(now);
    const weekStart = shiftDay(today.start, -6);
    const week = { start: Math.max(earliest, weekStart), end: today.end };
    const recent = await learned(week);
    const selected = !range ? null : range.start === week.start && range.end === week.end ? recent : await learned(range);
    let cursor = recent.days.has(today.key) ? today.start : shiftDay(today.start, -1);
    let activity = recent.days;
    let streak = 0;
    let from = week.start;
    while (cursor >= earliest) {
      if (cursor < from) {
        const previous = Math.max(earliest, shiftDay(from, -30));
        if (previous === from) break;
        activity = (await learned({ start: previous, end: from })).days;
        from = previous;
      }
      if (!activity.get(localDateKey(cursor))) break;
      streak++;
      cursor = shiftDay(cursor, -1);
    }
    return {
      collections, allVideos: [...catalog.values()], catalog, streak, weekly: recent.watch,
      watch: selected?.watch ?? 0, studied: selected?.studied ?? new Set<string>(),
      topics: [...(selected?.topics ?? [])].sort((a, b) => b[1] - a[1]),
      days: [...(selected?.days ?? [])].sort(([a], [b]) => a.localeCompare(b)).map(([date, ms]) => ({ date, ms })),
    };
  });
}
