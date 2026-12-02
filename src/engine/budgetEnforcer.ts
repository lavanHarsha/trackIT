import { shiftDay } from '../dashboard/dateRanges';
import { localDay } from '../db/rollups';
import type { CategoryBudget } from '../types/analytics';

export const budgetId = (budget: CategoryBudget) => [budget.period ?? 'daily', budget.goal ?? 'maximum', budget.category].join(':');
export const budgetLabel = (budget: CategoryBudget) => budget.label || budget.category;
export type FocusActivity = { channelId?: string; category?: string; isShort?: boolean; watching: boolean };
export type BudgetUsage = { daily: Record<string, number>; weekly: Record<string, number> };
export type BudgetMatch = { budget: CategoryBudget; key: string };

export function budgetRanges(now = Date.now()) {
  const daily = localDay(now);
  const start = shiftDay(daily.start, -((new Date(now).getDay() + 6) % 7));
  return { daily, weekly: { start, end: shiftDay(start, 7), key: localDay(start).key } };
}

export function evaluateBudgets(budgets: CategoryBudget[], usage: BudgetUsage, activity: FocusActivity, now = Date.now()): BudgetMatch[] {
  const windows = budgetRanges(now);
  const categories = activity.watching ? [activity.category || 'Other', activity.channelId && 'channel:' + activity.channelId,
    activity.isShort && 'Shorts', 'All playback'] : ['Browsing'];
  return budgets.filter(budget => budget.enabled && categories.includes(budget.category))
    .flatMap(budget => {
      const period = budget.period ?? 'daily';
      const key = windows[period].key + ':' + budgetId(budget) + ':' + budget.dailyLimitMin + ':' + budget.enforcement;
      return (usage[period][budget.category] ?? 0) >= budget.dailyLimitMin * 60_000 ? [{ budget, key }] : [];
    }).sort((a, b) => Number(b.budget.enforcement === 'hard_overlay' && b.budget.goal !== 'minimum')
      - Number(a.budget.enforcement === 'hard_overlay' && a.budget.goal !== 'minimum'));
}

export function focusActions(matches: BudgetMatch[]): BudgetMatch[] {
  return matches.filter(match => match.budget.enforcement !== 'progress' && (match.budget.category !== 'Browsing' || match.budget.enforcement !== 'hard_overlay'));
}

export function budgetMessage(budget: CategoryBudget) {
  return budgetLabel(budget) + (budget.goal === 'minimum' ? ' goal reached' : (budget.period === 'weekly' ? ' weekly limit reached' : ' daily limit reached'));
}

export class FocusOverlay {
  private host: HTMLElement | null = null;
  private shown = '';
  private dismissed = new Set<string>();

  show(matches: BudgetMatch[], player: HTMLVideoElement | null) {
    const next = matches.find(item => !this.dismissed.has(item.key));
    if (!next) { this.clear(); return; }
    const hard = next.budget.enforcement === 'hard_overlay' && next.budget.goal !== 'minimum';
    if (hard && player && !player.paused) player.pause();
    if (next.key === this.shown && this.host?.isConnected) return;
    this.clear();
    const host = document.createElement('div');
    host.dataset.ytiFocus = hard ? 'block' : 'nudge';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = ':host{all:initial;position:fixed;z-index:2147483647;inset:auto 18px 18px auto;max-width:calc(100vw - 36px)} section,dialog{box-sizing:border-box;color:#192620;background:#fff;font:14px system-ui;padding:16px;border:1px solid #d9e4da;border-radius:12px;box-shadow:0 16px 50px #0004;width:min(360px,calc(100vw - 36px))} dialog::backdrop{background:#111a16ce} h2{font-size:16px;margin:0 0 7px} p{margin:0 0 12px} button{background:#245e49;color:white;border:0;border-radius:7px;padding:8px 12px;font:600 14px system-ui;cursor:pointer} button:focus-visible{outline:2px solid #6ca78b;outline-offset:2px}';
    const card = document.createElement(hard ? 'dialog' : 'section');
    if (!hard) card.setAttribute('role', 'status');
    card.setAttribute('aria-labelledby', 'focus-title');
    const title = document.createElement('h2');
    title.id = 'focus-title';
    title.textContent = budgetMessage(next.budget);
    const description = document.createElement('p');
    description.textContent = hard ? 'Set a new allowance or turn off this rule in the extension dashboard.' : 'You can manage this allowance in the extension dashboard.';
    const button = document.createElement('button');
    button.textContent = hard ? 'Return to YouTube Home' : 'Dismiss';
    button.onclick = () => {
      if (hard) location.assign('https://www.youtube.com/');
      else {
        this.dismissed.add(next.key);
        this.clear();
        this.show(matches, player);
      }
    };
    card.append(title, description, button);
    shadow.append(style, card);
    const fullscreen = document.fullscreenElement;
    const parent = fullscreen && fullscreen.tagName !== 'VIDEO' ? fullscreen : document.body;
    parent.append(host);
    this.host = host;
    this.shown = next.key;
    if (card instanceof HTMLDialogElement) {
      card.addEventListener('cancel', event => event.preventDefault());
      card.showModal();
    }
  }

  clear() {
    this.host?.remove();
    this.host = null;
    this.shown = '';
  }
}
