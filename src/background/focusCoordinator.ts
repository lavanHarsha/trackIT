import { budgetUsage } from '../db/analyticsRepository';
import { db } from '../db/schema';
import { budgetRanges, evaluateBudgets, focusActions, type BudgetMatch } from '../engine/budgetEnforcer';
import { classifyWithRules } from '../engine/classifier';
import type { FocusCheck } from '../shared/protocol';
import type { Settings } from '../types/analytics';

export async function checkFocus(input: FocusCheck, settings: Settings): Promise<BudgetMatch[]> {
  if (!settings.consent || settings.paused || settings.generation !== input.generation || !settings.budgets.some(budget => budget.enabled)) return [];
  const ranges = budgetRanges();
  const [daily, weekly] = await Promise.all([
    settings.budgets.some(budget => budget.enabled && budget.period !== 'weekly') ? budgetUsage(ranges.daily) : {},
    settings.budgets.some(budget => budget.enabled && budget.period === 'weekly') ? budgetUsage(ranges.weekly) : {},
  ]);
  const record = input.video ? await db.videos.get(input.video.videoId) : undefined;
  const category = record?.category ?? (input.video ? classifyWithRules(input.video, await db.categoryRules.toArray()) : undefined);
  const matches = evaluateBudgets(settings.budgets, { daily, weekly }, {
    watching: input.watching, category, channelId: record?.channelId || input.video?.channelId,
    isShort: input.video?.videoType === 'short',
  });
  return focusActions(matches);
}
