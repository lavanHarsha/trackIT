import type { PageContext, PlaybackContext, SegmentDraft, VideoMetadata } from '../types/telemetry';
import type { LiveActivity } from '../shared/protocol';

export interface PlaybackFrame {
  discovery?: SegmentDraft['discovery'];
  monotonicMs: number;
  timestamp: number;
  page: PageContext;
  video: VideoMetadata | null;
  visitId: string | null;
  position: number;
  rate: number;
  playing: boolean;
  adShowing?: boolean;
  trackAds?: boolean;
  buffering: boolean;
  seeking: boolean;
  foreground: boolean;
  foregroundChangedAt?: number;
  looping?: boolean;
  pip: boolean;
  fullscreen: boolean;
  allowBackground: boolean;
  allowPip: boolean;
  enabled: boolean;
  ignore: boolean;
  lastInteractionMs: number;
  lastLoopInputMs?: number;
}

type Lane = { kind: SegmentDraft['kind']; context: PlaybackContext };
const MAX_SAMPLE_MS = 15_000;
const BROWSE_IDLE_MS = 60_000;

// Integrates the interval between samples using the preceding state. Event
// handlers can thus close an interval even when the player has already paused.
export class TrackingMachine {
  private previous: PlaybackFrame | null = null;
  private segment: SegmentDraft | null = null;
  private sequence = 0;
  private loops = 0;
  private unattendedLoops = 0;
  private finished: SegmentDraft[] = [];

  constructor(private readonly documentId: string) {}

  sample(frame: PlaybackFrame): LiveActivity['status'] {
    const previous = this.previous;
    const sameVisit = previous?.visitId === frame.visitId && previous?.page === frame.page
      && previous?.video?.videoId === frame.video?.videoId && previous?.video?.videoType === frame.video?.videoType
      && Boolean(previous?.adShowing) === Boolean(frame.adShowing);
    const priorLane = previous && this.lane(previous);
    this.previous = frame;

    if (previous && sameVisit && priorLane && frame.enabled && (priorLane.kind !== 'ad' || frame.trackAds)) {
      const elapsed = frame.monotonicMs - previous.monotonicMs;
      if (elapsed > 0 && elapsed <= MAX_SAMPLE_MS) {
        const handover = priorLane.context === 'foreground' && !frame.foreground ? frame.foregroundChangedAt : undefined;
        const owned = handover === undefined ? elapsed : Math.min(elapsed, Math.max(0, handover - previous.timestamp));
        if (priorLane.kind === 'browse') {
          const active = Math.min(owned, previous.lastInteractionMs + BROWSE_IDLE_MS - previous.monotonicMs);
          if (active > 0) this.credit(previous, priorLane, 0, 0, active, previous.timestamp + active);
        } else {
          this.creditPlayback(previous, frame, priorLane, elapsed, owned);
        }
      } else if (elapsed !== 0) {
        this.close();
      }
    }

    if (!sameVisit) this.loops = 0;
    if (!sameVisit || previous && (frame.lastLoopInputMs ?? frame.lastInteractionMs) > (previous.lastLoopInputMs ?? previous.lastInteractionMs)) this.unattendedLoops = 0;
    const lane = this.lane(frame);
    if (!sameVisit || !lane || this.segment?.kind !== lane.kind
      || this.segment?.playbackContext !== lane.context
      || (lane.kind !== 'browse' && (this.segment.playbackRate !== frame.rate
        || this.segment.isFullscreen !== frame.fullscreen || this.segment.isPip !== frame.pip
        || this.segment.discovery !== frame.discovery && lane.kind === 'playback'
        || frame.seeking || frame.ignore))) this.close();

    if (!frame.enabled) return 'private';
    if (frame.adShowing) return 'ad';
    if (lane?.kind === 'playback') return 'playing';
    if (lane?.kind === 'browse') return 'browsing';
    if (frame.buffering && frame.video) return 'buffering';
    return frame.video ? 'paused' : 'idle';
  }

  current(): SegmentDraft | null {
    return this.segment && { ...this.segment };
  }

  drain(): SegmentDraft[] {
    const finished = this.finished;
    this.finished = [];
    return finished;
  }

  reset(discard = false): void {
    this.close();
    this.previous = null;
    this.loops = 0;
    this.unattendedLoops = 0;
    if (discard) this.finished = [];
  }

  private lane(frame: PlaybackFrame): Lane | null {
    if (!frame.enabled || frame.ignore) return null;
    if (frame.adShowing || frame.video && frame.playing) {
      if (!frame.playing || frame.buffering || frame.seeking) return null;
      if (frame.adShowing && !frame.trackAds || !frame.adShowing && frame.video?.videoType === 'short' && this.unattendedLoops >= 2) return null;
      const kind = frame.adShowing ? 'ad' : 'playback';
      if (frame.pip) return frame.allowPip ? { kind, context: 'pip' } : null;
      if (frame.foreground) return { kind, context: 'foreground' };
      return frame.allowBackground ? { kind, context: 'background' } : null;
    }
    if (frame.foreground && frame.monotonicMs - frame.lastInteractionMs < BROWSE_IDLE_MS) {
      return { kind: 'browse', context: 'foreground' };
    }
    return null;
  }

  private creditPlayback(previous: PlaybackFrame, frame: PlaybackFrame, lane: Lane, elapsed: number, owned: number) {
    const expected = elapsed * previous.rate / 1000;
    const advanced = frame.position - previous.position;
    const duration = previous.video?.durationSec ?? 0;
    const wrapped = lane.kind === 'playback' && previous.video?.videoType === 'short' && duration > 0
      && advanced < 0 && frame.position < Math.max(1, expected + 0.25)
      && previous.position >= duration - expected - 1
      && Math.abs(duration + advanced - expected) <= Math.min(2.5, expected + 0.35);

    const unattendedWrap = wrapped && (frame.looping || frame.monotonicMs - (frame.lastLoopInputMs ?? -Infinity) >= 500);
    if ((frame.seeking && !unattendedWrap) || frame.ignore || Math.abs((wrapped ? duration + advanced : advanced) - expected) > 2.5) {
      this.close();
      return;
    }
    if (wrapped) {
      const beforeWrap = Math.min(elapsed, (duration - previous.position) * 1000 / previous.rate);
      const before = Math.min(owned, beforeWrap);
      this.credit(previous, lane, previous.position, Math.min(duration, previous.position + before * previous.rate / 1000), before, previous.timestamp + before);
      this.loops += 1;
      this.unattendedLoops += 1;
      if (this.segment) this.segment.loopCount = this.loops;
      this.close();
      const afterWrap = Math.max(0, owned - beforeWrap);
      const currentLane = this.lane(frame);
      if (currentLane?.context === lane.context && !frame.seeking && frame.position > 0) {
        this.credit(previous, lane, 0, Math.min(frame.position, afterWrap * previous.rate / 1000), afterWrap, previous.timestamp + owned);
      }
    } else if (advanced > 0) {
      const active = Math.min(owned, advanced >= expected * 0.85 ? elapsed : advanced * 1000 / previous.rate);
      if (active < elapsed) this.close();
      const position = previous.position + advanced * owned / elapsed;
      this.credit(previous, lane, previous.position, position, active, frame.timestamp - (elapsed - owned));
    } else if (elapsed >= 250) {
      this.close();
    }
  }

  private credit(frame: PlaybackFrame, lane: Lane, from: number, to: number, elapsed: number, endTs: number) {
    if (elapsed <= 0) return;
    const video = lane.kind === 'playback' ? frame.video : null;
    const startTs = Math.max(0, endTs - elapsed);
    if (!this.segment || this.segment.kind !== lane.kind || this.segment.playbackContext !== lane.context
      || Math.abs(this.segment.endTs - startTs) > 250) {
      this.close();
      this.segment = {
        ...(video && frame.discovery ? { discovery: frame.discovery } : {}),
        segmentId: `${this.documentId}:${++this.sequence}`,
        visitId: video ? frame.visitId : null,
        kind: lane.kind,
        videoId: video?.videoId ?? null,
        videoType: video?.videoType ?? null,
        pageContext: frame.page,
        playbackContext: lane.context,
        startTs,
        endTs,
        activeWatchMs: 0,
        startVideoTimeSec: video ? from : 0,
        endVideoTimeSec: video ? to : 0,
        videoDurationSec: video?.durationSec ?? 0,
        playlistId: video?.playlistId,
        playbackRate: lane.kind === 'browse' ? 1 : frame.rate,
        isFullscreen: lane.kind !== 'browse' && frame.fullscreen,
        isPip: lane.kind !== 'browse' && frame.pip,
        loopCount: video ? this.loops : 0,
        finalized: false,
      };
    }
    this.segment.activeWatchMs += elapsed;
    this.segment.endTs = Math.max(this.segment.endTs, endTs);
    this.segment.endVideoTimeSec = video ? to : 0;
    if (video?.durationSec) this.segment.videoDurationSec = video.durationSec;
  }

  private close(): void {
    if (this.segment) this.finished.push({ ...this.segment, finalized: true });
    this.segment = null;
  }
}
