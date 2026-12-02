import type { PageContext, TrackingMode, VideoType } from './telemetry';

export interface CategoryBudget {
  category: string;
  dailyLimitMin: number;
  enforcement: 'progress' | 'soft_nudge' | 'hard_overlay';
  period?: 'daily' | 'weekly';
  goal?: 'maximum' | 'minimum';
  label?: string;
  enabled: boolean;
}

export interface Settings {
  consent: boolean;
  paused: boolean;
  trackingMode: TrackingMode;
  countBackground: boolean;
  countPip: boolean;
  idleGapMin: number;
  budgets: CategoryBudget[];
  learningMode: boolean;
  generation: string;
}

export const SETTINGS_KEY = 'trackingSettings';
export const LEASE_KEY = 'activeYouTubeTabId';

export const defaultSettings: Settings = {
  consent: false,
  paused: false,
  trackingMode: 'foreground_only',
  countBackground: false,
  countPip: true,
  idleGapMin: 20,
  budgets: [],
  learningMode: true,
  generation: 'initial',
};

export interface ActivityTotals {
  watchMs: number;
  browseMs: number;
  byVideoType: Record<VideoType, number>;
  byBrowseContext: Record<PageContext, number>;
}

export interface DailyRollup extends ActivityTotals {
  dateKey: string;
}

export const emptyTotals = (): ActivityTotals => ({
  watchMs: 0,
  browseMs: 0,
  byVideoType: { regular: 0, short: 0, live: 0 },
  byBrowseContext: { watch: 0, shorts: 0, home: 0, search: 0, subscriptions: 0, channel: 0, other: 0 },
});
