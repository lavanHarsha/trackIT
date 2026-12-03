import { describe, expect, it } from 'vitest';
import { nextForegroundLease, type ForegroundLease } from '../src/shared/foregroundLease';
import { TrackingMachine, type PlaybackFrame } from '../src/engine/stateMachine';
import { addCoverage, completion, speedSavings } from '../src/db/rollups';
import type { Coverage, VideoMetadata } from '../src/types/telemetry';

const regular: VideoMetadata = {
  videoId: 'test-video', title: 'A lesson', channelId: '@author', channelTitle: 'Author',
  videoType: 'regular', durationSec: 1800,
};
const base = 1_800_000_000_000;

function frame(seconds: number, position: number, overrides: Partial<PlaybackFrame> = {}): PlaybackFrame {
  return {
    monotonicMs: seconds * 1000, timestamp: base + seconds * 1000,
    video: regular, visitId: 'visit-1', page: 'watch', position, rate: 1,
    playing: true, buffering: false, seeking: false, foreground: true,
    pip: false, fullscreen: false, allowBackground: false, allowPip: false,
    enabled: true, ignore: false, lastInteractionMs: 0, ...overrides,
  };
}

describe('playback accounting', () => {
  it('records 20 wall-clock minutes and full completion for 30 minutes at 1.5×', () => {
    const tracker = new TrackingMachine('document');
    for (let seconds = 0; seconds <= 1200; seconds++) {
      tracker.sample(frame(seconds, seconds * 1.5, { rate: 1.5, playing: seconds < 1200 }));
    }
    const [segment] = tracker.drain();
    expect(segment?.activeWatchMs).toBe(1_200_000);
    expect(segment?.endVideoTimeSec).toBe(1800);
    expect(segment?.finalized).toBe(true);
    expect(speedSavings(segment!, segment!.activeWatchMs)).toBe(600_000);
  });

  it('scales 2× playback to wall time and keeps paused seeks out of playback', () => {
    const tracker = new TrackingMachine('browser');
    tracker.sample(frame(0, 0, { rate: 2 }));
    tracker.sample(frame(1, 2, { rate: 2 }));
    tracker.sample(frame(2, 4, { rate: 2, playing: false }));
    tracker.sample(frame(3, 60, { rate: 2, playing: false, seeking: true }));
    tracker.sample(frame(4, 60, { rate: 2 }));
    tracker.sample(frame(5, 62, { rate: 2 }));
    tracker.reset();
    const watched = tracker.drain().filter(segment => segment.kind === 'playback');
    expect(watched.map(segment => [segment.activeWatchMs, segment.startVideoTimeSec, segment.endVideoTimeSec])).toEqual([[2000, 0, 4], [1000, 60, 62]]);
  });

  it('clips a delayed lease handoff and accepts a single foreground owner across three tabs', () => {
    const url = 'https://www.youtube.com/watch?v=tracked';
    let lease: ForegroundLease | undefined;
    const owners = [1, 2, 3].map((id, index) => {
      lease = nextForegroundLease({ id, active: true, url }, true, lease, base + index * 1000);
      return lease;
    });
    expect(owners.map(owner => owner.tabId)).toEqual([1, 2, 3]);
    expect(nextForegroundLease({ id: 3, active: true, url }, false, lease, base + 4000).tabId).toBeNull();
    const tracker = new TrackingMachine('old-owner');
    tracker.sample(frame(0, 0));
    tracker.sample(frame(1, 1));
    tracker.sample(frame(2, 2, { foreground: false, foregroundChangedAt: base + 1500 }));
    expect(tracker.drain().map(segment => segment.activeWatchMs).reduce((sum, value) => sum + value, 0)).toBe(1500);
  });

  it('does not credit forward or backward seeks and only counts unique content coverage', () => {
    const tracker = new TrackingMachine('document');
    tracker.sample(frame(0, 0));
    tracker.sample(frame(1, 1));
    tracker.sample(frame(2, 20, { seeking: true }));
    tracker.sample(frame(2, 20));
    tracker.sample(frame(3, 21));
    tracker.sample(frame(4, 0));
    tracker.sample(frame(5, 1));
    tracker.reset();
    const segments = tracker.drain();
    const coverage = segments.reduce<Coverage>((ranges, segment) =>
      addCoverage(ranges, segment.startVideoTimeSec, segment.endVideoTimeSec), []);
    expect(segments.map(segment => segment.activeWatchMs)).toEqual([1000, 1000, 1000]);
    expect(coverage).toEqual([[0, 1], [20, 21]]);
    expect(completion(coverage, 30)).toBeCloseTo(100 * 2 / 30);
  });

  it('finalizes on SPA changes and sets a new segment after a rate change', () => {
    const tracker = new TrackingMachine('document');
    tracker.sample(frame(0, 0));
    tracker.sample(frame(1, 1, { rate: 2 }));
    tracker.sample(frame(2, 3, { rate: 2 }));
    const next = { video: { ...regular, videoId: 'next' }, visitId: 'visit-2' };
    tracker.sample(frame(3, 0, next));
    tracker.sample(frame(4, 1, next));
    tracker.reset();
    expect(tracker.drain().map(segment => [segment.videoId, segment.playbackRate, segment.activeWatchMs]))
      .toEqual([['test-video', 1, 1000], ['test-video', 2, 1000], ['next', 1, 1000]]);
  });

  it('records browsing only with focus and does not relabel background playback as browsing', () => {
    const tracker = new TrackingMachine('document');
    tracker.sample(frame(0, 0));
    tracker.sample(frame(1, 1, { foreground: false }));
    tracker.sample(frame(2, 2, { foreground: false }));
    tracker.sample(frame(3, 3, { foreground: false, allowBackground: true }));
    tracker.sample(frame(4, 4, { foreground: false, allowBackground: true, pip: true, allowPip: true }));
    tracker.sample(frame(5, 5, { playing: false, foreground: true }));
    tracker.sample(frame(6, 5, { playing: false, foreground: false }));
    tracker.sample(frame(7, 5, { playing: false, foreground: false }));
    expect(tracker.drain().map(segment => [segment.kind, segment.playbackContext, segment.activeWatchMs]))
      .toEqual([
        ['playback', 'foreground', 1000], ['playback', 'background', 1000],
        ['playback', 'pip', 1000], ['browse', 'foreground', 1000],
      ]);
  });

  it('stops browsing after inactivity and leaves buffer and sleep gaps uncredited', () => {
    const tracker = new TrackingMachine('document');
    const home: Partial<PlaybackFrame> = { video: null, visitId: null, page: 'home', playing: false };
    for (let seconds = 0; seconds <= 68; seconds++) tracker.sample(frame(seconds, 0, home));
    expect(tracker.drain()[0]?.activeWatchMs).toBe(60_000);
    tracker.sample(frame(69, 0));
    tracker.sample(frame(70, 0, { buffering: true }));
    tracker.sample(frame(71, 0));
    tracker.sample(frame(91, 20));
    tracker.sample(frame(92, 21));
    tracker.reset();
    expect(tracker.drain().map(segment => segment.activeWatchMs)).toEqual([1000]);
  });

  it('measures advancing ads only after opt-in and never ties them to the content video', () => {
    const tracker = new TrackingMachine('ads');
    const ad = { adShowing: true, trackAds: true };
    tracker.sample(frame(0, 0));
    tracker.sample(frame(1, 1));
    tracker.sample(frame(2, 0, { ...ad, trackAds: false }));
    tracker.sample(frame(3, 1, { ...ad, trackAds: false }));
    tracker.sample(frame(4, 2, ad));
    tracker.sample(frame(5, 3, ad));
    tracker.sample(frame(6, 3, { ...ad, buffering: true }));
    tracker.sample(frame(7, 3, ad));
    tracker.sample(frame(8, 4, { ...ad, trackAds: false }));
    tracker.sample(frame(9, 25));
    tracker.sample(frame(10, 26));
    tracker.reset();
    const rows = tracker.drain();
    expect(rows.map(row => [row.kind, row.activeWatchMs])).toEqual([['playback', 1000], ['ad', 1000], ['playback', 1000]]);
    expect(rows[1]).toMatchObject({ videoId: null, videoType: null, visitId: null, startVideoTimeSec: 0, endVideoTimeSec: 0 });
  });

  it('caps two short native loops even when the last user input was only seconds ago', () => {
    const tracker = new TrackingMachine('quick-loops');
    const options = { video: { ...regular, videoType: 'short' as const, durationSec: 3 }, page: 'shorts' as const, looping: true };
    for (let second = 0; second <= 8; second++) {
      if ([3, 6].includes(second)) tracker.sample(frame(second, 0, { ...options, seeking: true }));
      tracker.sample(frame(second, second % 3, options));
    }
    expect(tracker.current()).toBeNull();
    expect(tracker.drain().reduce((total, segment) => total + segment.activeWatchMs, 0)).toBe(6000);
    tracker.sample(frame(8, 2, { ...options, lastLoopInputMs: 8000 }));
    tracker.sample(frame(8.5, 2.5, { ...options, lastLoopInputMs: 8000 }));
    expect(tracker.current()?.activeWatchMs).toBe(500);
  });

  it('caps unattended Shorts playback after two loops and resumes on interaction', () => {
    const tracker = new TrackingMachine('document');
    const short: Partial<PlaybackFrame> = { video: { ...regular, videoType: 'short', durationSec: 20 }, page: 'shorts' };
    for (let seconds = 0; seconds <= 44; seconds++) tracker.sample(frame(seconds, seconds % 20, short));
    expect(tracker.drain().map(segment => [segment.loopCount, segment.activeWatchMs, segment.endVideoTimeSec]))
      .toEqual([[1, 20_000, 20], [2, 20_000, 20]]);
    tracker.sample(frame(45, 5, { ...short, lastInteractionMs: 45_000 }));
    tracker.sample(frame(46, 6, { ...short, lastInteractionMs: 45_000 }));
    expect(tracker.current()).toMatchObject({ loopCount: 2, activeWatchMs: 1000 });
  });
});
