import type { Analytics } from '../db/analyticsRepository';

// The curve uses the fraction of distinct runtime actually played inside the selected dates.
export function completionBands(data: Analytics) {
  const bands = [
    { label: 'Under 5 min', limit: 300, count: 0, total: 0, finished: 0 },
    { label: '5–15 min', limit: 900, count: 0, total: 0, finished: 0 },
    { label: '15–30 min', limit: 1800, count: 0, total: 0, finished: 0 },
    { label: '30 min or more', limit: Infinity, count: 0, total: 0, finished: 0 },
  ];
  for (const video of data.videoStats.values()) {
    const seconds = data.records.get(video.id)?.durationSec;
    if (video.type !== 'regular' || !seconds || seconds <= 0) continue;
    const band = bands.find(item => seconds < item.limit)!;
    band.count++;
    band.total += video.completion;
    if (video.completion >= 90) band.finished++;
  }
  return bands.filter(band => band.count).map(band => ({
    ...band, average: Math.round(band.total / band.count), finishRate: Math.round(100 * band.finished / band.count),
  }));
}

export function channelPatterns(data: Analytics, prior: Analytics | null, start: number, end: number) {
  const channels = data.channelStats;
  const namedTime = channels.reduce((sum, channel) => sum + channel.ms, 0);
  const newTime = channels.filter(channel => channel.first >= start && channel.first < end).reduce((sum, c) => sum + c.ms, 0);
  const current = new Map(channels.map(channel => [channel.id, channel.ms]));
  const faded = prior?.channelStats.filter(channel => channel.ms >= 300_000 && channel.visits >= 2 &&
    (current.get(channel.id) ?? 0) <= channel.ms / 4).slice(0, 3) ?? [];
  return { novelty: namedTime ? Math.round(100 * newTime / namedTime) : null,
    concentration: namedTime ? Math.round(100 * channels.reduce((sum, c) => sum + (c.ms / namedTime) ** 2, 0)) : null, faded };
}
