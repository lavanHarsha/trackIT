import { classifyWithRules } from '../engine/classifier';
import { emptyTotals, type Settings } from '../types/analytics';
import type {
  CategoryRule, SegmentDraft, ShortsTransition, TimestampNote, VideoMetadata, ViewingSession,
} from '../types/telemetry';
import { addActivity, addCoverage, completion, localDateKey, splitByDay } from './rollups';
import { db, type IntelligenceDatabase, type StoredSegment, type StoredVideo } from './schema';

const noteLimit = 25;

export function newVideo(metadata: VideoMetadata, rules: CategoryRule[] = []): StoredVideo {
  return {
    ...metadata, category: classifyWithRules(metadata, rules), categorySource: 'rule',
    coverage: [], completionPct: 0, totalWatchMs: 0, maxPositionSec: 0, lastPositionSec: 0,
    watchCount: 0, firstWatchedTs: 0, lastWatchedTs: 0, isFavorite: false, inLearningLibrary: false,
    watchedDays: [], typeWatchMs: { regular: 0, short: 0, live: 0 },
  };
}

function withMetadata(video: StoredVideo, metadata: VideoMetadata, rules: CategoryRule[]): StoredVideo {
  const title = metadata.title || video.title;
  const channelId = metadata.channelId || video.channelId;
  const channelTitle = metadata.channelTitle || video.channelTitle;
  const durationSec = metadata.videoType === 'live' ? 0 : metadata.durationSec || video.durationSec;
  return {
    ...video, ...metadata, title, channelId, channelTitle, durationSec,
    playlistId: metadata.playlistId ?? video.playlistId,
    category: video.categorySource === 'rule' ? classifyWithRules({ title, channelTitle, channelId }, rules) : video.category,
    completionPct: completion(video.coverage, durationSec),
  };
}

async function sessionFor(store: IntelligenceDatabase, segment: SegmentDraft, gapMs: number) {
  const match = await store.sessions.where('endTs').aboveOrEqual(segment.startTs - gapMs)
    .filter(session => session.startTs <= segment.endTs + gapMs).first();
  return match ?? {
    sessionId: segment.segmentId, dateKey: localDateKey(segment.startTs),
    startTs: segment.startTs, endTs: segment.endTs, totalElapsedMs: 0,
    activeWatchMs: 0, browseMs: 0, shortsWatchMs: 0, shortsBrowseMs: 0,
    videoIds: [], channelIds: [],
  } satisfies ViewingSession;
}

async function updateSession(store: IntelligenceDatabase, segment: StoredSegment, session: ViewingSession, video: StoredVideo | undefined, delta: number) {
  session.startTs = Math.min(session.startTs, segment.startTs);
  session.endTs = Math.max(session.endTs, segment.endTs);
  session.dateKey = localDateKey(session.startTs);
  session.totalElapsedMs = session.endTs - session.startTs;
  if (segment.kind === 'playback') {
    session.activeWatchMs += delta;
    if (segment.videoType === 'short') session.shortsWatchMs += delta;
    if (segment.videoId && !session.videoIds.includes(segment.videoId)) session.videoIds.push(segment.videoId);
    if (video?.channelId && !session.channelIds.includes(video.channelId)) session.channelIds.push(video.channelId);
  } else if (segment.kind === 'ad') {
    session.adMs = (session.adMs ?? 0) + delta;
  } else {
    session.browseMs += delta;
    if (segment.pageContext === 'shorts') session.shortsBrowseMs += delta;
  }
  await store.sessions.put(session);
}

async function updateDays(store: IntelligenceDatabase, segment: StoredSegment, previous?: StoredSegment) {
  const nextAmounts = splitByDay(segment);
  const priorAmounts = previous ? splitByDay(previous) : new Map<string, number>();
  for (const [dateKey, amount] of nextAmounts) {
    const delta = amount - (priorAmounts.get(dateKey) ?? 0);
    if (Math.abs(delta) < 0.0001) continue;
    const rollup = await store.dailyRollups.get(dateKey) ?? { dateKey, ...emptyTotals() };
    addActivity(rollup, segment, delta);
    await store.dailyRollups.put(rollup);
  }
  return [...nextAmounts.keys()];
}

async function refreshChannel(store: IntelligenceDatabase, channelId: string) {
  const videos = await store.videos.where('channelId').equals(channelId).filter(video => video.watchCount > 0).toArray();
  if (!videos.length) {
    await store.channels.delete(channelId);
    return;
  }
  const previous = await store.channels.get(channelId);
  const latest = videos.reduce((a, b) => a.lastWatchedTs >= b.lastWatchedTs ? a : b);
  const totals = videos.reduce((sum, video) => {
    sum.totalWatchMs += video.totalWatchMs;
    sum.regularWatchMs += video.typeWatchMs.regular;
    sum.shortsWatchMs += video.typeWatchMs.short;
    sum.liveWatchMs += video.typeWatchMs.live;
    sum.videosWatchedCount += Number(video.typeWatchMs.regular > 0 || video.typeWatchMs.live > 0);
    sum.shortsWatchedCount += Number(video.typeWatchMs.short > 0);
    sum.firstWatchedTs = Math.min(sum.firstWatchedTs, video.firstWatchedTs);
    return sum;
  }, { totalWatchMs: 0, regularWatchMs: 0, shortsWatchMs: 0, liveWatchMs: 0,
    videosWatchedCount: 0, shortsWatchedCount: 0, firstWatchedTs: latest.firstWatchedTs });
  await store.channels.put({
    channelId, channelTitle: latest.channelTitle, tag: previous?.tag ?? 'neutral',
    ...totals, distinctDays: [...new Set(videos.flatMap(video => video.watchedDays))].sort(),
    lastWatchedTs: latest.lastWatchedTs,
  });
}

export async function saveCheckpoint(
  drafts: SegmentDraft[],
  metadata: VideoMetadata[],
  transitions: ShortsTransition[],
  settings: Settings,
  store = db,
): Promise<void> {
  await store.transaction('rw', [
    store.viewingSegments, store.videos, store.channels, store.sessions, store.visits, store.dailyRollups, store.shortsTransitions, store.categoryRules, store.collections,
  ], async () => {
    const rules = metadata.length ? await store.categoryRules.toArray() : [];
    const affectedChannels = new Set<string>();
    const affectedSessions = new Set<string>();
    for (const details of metadata) {
      const previous = await store.videos.get(details.videoId);
      const video = previous ? withMetadata(previous, details, rules) : newVideo(details, rules);
      await store.videos.put(video);
      if (previous?.watchCount && previous.channelId !== video.channelId) {
        if (previous.channelId) affectedChannels.add(previous.channelId);
        for (const item of await store.viewingSegments.where('videoId').equals(video.videoId).distinct().toArray()) {
          affectedSessions.add(item.sessionId);
        }
      }
      if (video.channelId && video.watchCount) affectedChannels.add(video.channelId);
    }

    const touchedPlaylists = new Map<string, Set<string>>();
    for (const draft of drafts) {
      const previous = await store.viewingSegments.get(draft.segmentId);
      if ((previous?.finalized && !previous.recovered)
        || (previous && (draft.activeWatchMs < previous.activeWatchMs || draft.endTs < previous.endTs))
        || draft.activeWatchMs <= 0 || draft.endTs <= draft.startTs) continue;
      const delta = draft.activeWatchMs - (previous?.activeWatchMs ?? 0);
      if (previous && delta === 0 && (!draft.finalized || previous.finalized)) continue;
      const session = (previous && await store.sessions.get(previous.sessionId))
        ?? await sessionFor(store, draft, settings.idleGapMin * 60_000);
      const segment: StoredSegment = { ...draft, sessionId: session.sessionId, open: draft.finalized ? 0 : 1, dayKeys: [...splitByDay(draft).keys()] };
      await store.viewingSegments.put(segment);
      if (!delta) continue;

      const days = await updateDays(store, segment, previous);
      let video: StoredVideo | undefined;
      if (draft.videoId && draft.videoType && draft.visitId) {
        video = await store.videos.get(draft.videoId) ?? newVideo({
          videoId: draft.videoId, title: '', channelId: '', channelTitle: '',
          videoType: draft.videoType, durationSec: draft.videoDurationSec,
        });
        if (!await store.visits.get(draft.visitId)) {
          video.watchCount += 1;
          await store.visits.add({ visitId: draft.visitId, videoId: draft.videoId });
        }
        video.coverage = addCoverage(video.coverage, draft.startVideoTimeSec, draft.endVideoTimeSec);
        video.completionPct = completion(video.coverage, video.durationSec);
        video.maxPositionSec = Math.max(video.maxPositionSec, draft.endVideoTimeSec);
        if (draft.endTs >= video.lastWatchedTs) video.lastPositionSec = draft.endVideoTimeSec;
        video.firstWatchedTs = Math.min(video.firstWatchedTs || draft.startTs, draft.startTs);
        video.lastWatchedTs = Math.max(video.lastWatchedTs, draft.endTs);
        video.totalWatchMs += delta;
        video.typeWatchMs[draft.videoType] += delta;
        video.watchedDays = [...new Set([...video.watchedDays, ...days])].sort();
        await store.videos.put(video);
        if (draft.playlistId) {
          const watched = touchedPlaylists.get(draft.playlistId) ?? new Set<string>();
          watched.add(video.videoId);
          touchedPlaylists.set(draft.playlistId, watched);
        }
        if (video.channelId) affectedChannels.add(video.channelId);
      }
      await updateSession(store, segment, session, video, delta);
    }
    for (const [playlistId, watched] of touchedPlaylists) {
      await store.collections.where('playlistId').equals(playlistId).modify(collection => {
        const existing = new Set(collection.videoIds);
        const additions = [...watched].filter(id => !existing.has(id));
        if (additions.length) collection.videoIds.push(...additions);
      });
    }
    for (const sessionId of affectedSessions) {
      const session = await store.sessions.get(sessionId);
      if (!session) continue;
      const videos = await store.videos.bulkGet(session.videoIds);
      const channelIds = [...new Set(videos.flatMap(video => video?.channelId ? [video.channelId] : []))];
      await store.sessions.update(sessionId, { channelIds });
    }
    for (const channelId of affectedChannels) await refreshChannel(store, channelId);
    if (transitions.length) await store.shortsTransitions.bulkPut(transitions.map(({ transitionId, timestamp }) => ({ transitionId, timestamp })));
  });
}

export async function recoverUnfinalizedSegments(now = Date.now(), store = db): Promise<number> {
  return store.viewingSegments.where('[open+endTs]').between([1, 0], [1, now - 15_000])
    .modify({ open: 0, finalized: true, recovered: true });
}

export async function saveNote(note: TimestampNote, metadata: VideoMetadata, store = db, unlimited = false): Promise<void> {
  await store.transaction('rw', store.notes, store.videos, async () => {
    if (!unlimited && await store.notes.count() >= noteLimit) throw new Error('All 25 free timestamp slots are used. Remove a note or activate Pro in Budgets & Settings.');
    if (note.kind === 'note' && !note.content.trim()) throw new Error('Enter a note before saving.');
    if (!await store.videos.get(metadata.videoId)) await store.videos.add(newVideo(metadata));
    await store.notes.add(note);
  });
}

export async function wipeDatabase(store = db): Promise<void> {
  await store.transaction('rw', store.tables, () => Promise.all(store.tables.filter(table => table.name !== 'archiveKeys').map(table => table.clear())));
}
