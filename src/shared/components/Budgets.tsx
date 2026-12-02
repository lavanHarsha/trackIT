import { useLiveQuery } from 'dexie-react-hooks';
import { budgetUsage } from '../../db/analyticsRepository';
import { budgetId, budgetLabel, budgetRanges } from '../../engine/budgetEnforcer';
import { duration } from '../formatters';
import type { CategoryBudget } from '../../types/analytics';

export function BudgetProgress({ budgets, shortsMs, categoryMs, watchMs = 0, browseMs = 0 }: {
  budgets: CategoryBudget[]; shortsMs: number; categoryMs: Record<string, number>; watchMs?: number; browseMs?: number;
}) {
  const ranges = budgetRanges();
  const channels = budgets.some(budget => budget.enabled && budget.period !== 'weekly' && budget.category.startsWith('channel:'));
  const weekly = budgets.some(budget => budget.enabled && budget.period === 'weekly');
  const usage = useLiveQuery(async () => {
    const [byChannel, byWeek] = await Promise.all([channels ? budgetUsage(ranges.daily) : {}, weekly ? budgetUsage(ranges.weekly) : {}]);
    return { byChannel, byWeek };
  }, [ranges.daily.start, ranges.weekly.start, channels, weekly]);
  const daily = { ...usage?.byChannel, ...categoryMs, Shorts: shortsMs, 'All playback': watchMs, Browsing: browseMs };
  return <div className="budget-list">
    {budgets.filter(budget => budget.enabled).map(budget => {
      const values: Record<string, number> = (budget.period === 'weekly' ? usage?.byWeek : daily) ?? {};
      const used = values[budget.category] ?? 0;
      const limit = budget.dailyLimitMin * 60_000;
      const title = budgetLabel(budget) + (budget.period === 'weekly' ? ' · Weekly' : '');
      const reached = used >= limit;
      const status = budget.goal === 'minimum' ? reached ? 'Goal reached' : duration(limit - used) + ' to goal'
        : reached ? used > limit ? duration(used - limit) + ' over budget' : 'Limit reached' : duration(limit - used) + ' remaining';
      return <div key={budgetId(budget)} className={'budget-meter ' + (reached && budget.goal !== 'minimum' ? 'reached' : '')}>
        <div><strong>{title}</strong><span>{duration(used)} / {budget.dailyLimitMin}m</span></div>
        <progress value={Math.min(used, limit)} max={limit} aria-label={title + ' budget'} />
        <small>{status}</small>
      </div>;
    })}
  </div>;
}
