import 'fake-indexeddb/auto';
import { afterEach, expect, it } from 'vitest';
import { db } from '../src/db/schema';
import { newVideo, saveCheckpoint, wipeDatabase } from '../src/db/repositories';
import { changeRule, setVideoCategory } from '../src/db/topicRules';
import { budgetRanges, evaluateBudgets, focusActions } from '../src/engine/budgetEnforcer';
import { defaultSettings, type CategoryBudget } from '../src/types/analytics';

afterEach(async () => { await wipeDatabase(); });

it('applies title and channel rules to current and future titles while preserving an explicit override', async () => {
  const video = { videoId: 'python', title: 'Python data', channelTitle: 'Studio', channelId: '@studio', videoType: 'regular' as const, durationSec: 45 };
  await db.videos.add(newVideo(video));
  expect((await db.videos.get('python'))?.category).toBe('Programming');
  await changeRule('keyword', 'python', 'Science');
  expect((await db.videos.get('python'))?.category).toBe('Science');
  await setVideoCategory('python', 'Music');
  await changeRule('channel', '@studio', 'Education');
  await saveCheckpoint([], [{ ...video, title: 'new Python title' }, { ...video, videoId: 'future' }], [], defaultSettings);
  expect(await db.videos.get('python')).toMatchObject({ category: 'Music', categorySource: 'user' });
  expect((await db.videos.get('future'))?.category).toBe('Education');
  await setVideoCategory('python', null);
  expect((await db.videos.get('python'))?.category).toBe('Education');
  await changeRule('channel', '@studio', null);
  expect((await db.videos.get('python'))?.category).toBe('Science');
});

it('triggers soft and hard focus only at their thresholds and never hard-blocks a minimum goal or browsing', () => {
  const date = new Date(2026, 11, 2, 16).getTime();
  const soft: CategoryBudget = { category: 'Shorts', dailyLimitMin: 2, enabled: true, enforcement: 'soft_nudge' };
  const hard: CategoryBudget = { ...soft, category: 'channel:@studio', period: 'weekly', enforcement: 'hard_overlay' };
  const minimum: CategoryBudget = { ...hard, goal: 'minimum' };
  const progress: CategoryBudget = { ...soft, enforcement: 'progress' };
  const browsing: CategoryBudget = { ...hard, category: 'Browsing' };
  const usage = { daily: { Shorts: 119999 }, weekly: { 'channel:@studio': 120000, Browsing: 120000 } };
  const activity = { watching: true, isShort: true, channelId: '@studio' };
  expect(focusActions(evaluateBudgets([soft, hard, minimum, progress], usage, activity, date)).map(item => item.budget)).toEqual([hard, minimum]);
  usage.daily.Shorts++;
  const reached = focusActions(evaluateBudgets([soft, hard, minimum, progress], usage, activity, date));
  expect(reached.map(item => item.budget)).toEqual([hard, soft, minimum]);
  expect(focusActions(evaluateBudgets([browsing], usage, { watching: false }, date))).toEqual([]);
  expect(new Date(budgetRanges(date).weekly.start).getDay()).toBe(1);
});
