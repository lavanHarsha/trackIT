import { describe, expect, it } from 'vitest';
import { budgetRanges, evaluateBudgets } from '../src/engine/budgetEnforcer';
import { markdownNotes, matchesLibrary, parseYouTubeLink, youtubeUrl } from '../src/db/knowledgeRepository';
import { newVideo } from '../src/db/repositories';
import { reportRange } from '../src/dashboard/reports';
import type { CategoryBudget } from '../src/types/analytics';

const date = new Date(2026, 11, 2, 11).getTime();
const video = { ...newVideo({ videoId: 'dQw4w9WgXcQ', title: 'Learn Python', channelTitle: 'Education', channelId: '@learn', videoType: 'regular', durationSec: 100 }), lastPositionSec: 32, completionPct: 25 };
const note = { noteId: 'note', videoId: video.videoId, timestampSec: 32.8, content: '**Review**\nA second line', tags: ['loops'], kind: 'note' as const, createdTs: date, updatedTs: date };

describe('library, learning, and focus', () => {
  it('uses the last watched position and matches note text and tags across facets', () => {
    expect(youtubeUrl(video.videoId, video.lastPositionSec)).toContain('&t=32s');
    const item = { video, ms: 12_000, visits: 2, notes: [note], learning: true };
    expect(matchesLibrary(item, 'Continue watching', 'review loops', 'Programming', '@learn', 'regular')).toBe(true);
    expect(matchesLibrary(item, 'Completed', '', '', '', '')).toBe(false);
    expect(matchesLibrary(item, 'Rewatched', '', '', '', '')).toBe(true);
  });

  it('exports timestamp deep links with Markdown note content', () => {
    expect(markdownNotes([{ video, notes: [note] }], 'Course\nA')).toContain('# Course A');
    expect(markdownNotes([{ video, notes: [note] }], 'Course')).toContain('[0:32](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=32s) **Review**\n  A second line · #loops');
    expect(parseYouTubeLink('https://youtu.be/dQw4w9WgXcQ?list=PLsample')).toMatchObject({ videoId: video.videoId, playlistId: 'PLsample' });
    expect(() => parseYouTubeLink('https://youtube.com.example.test/watch?v=dQw4w9WgXcQ')).toThrow();
  });

  it('prioritizes a matching maximum cap and does not act on another channel', () => {
    const base: CategoryBudget = { enabled: true, dailyLimitMin: 2, category: 'Shorts', enforcement: 'soft_nudge' };
    const hard: CategoryBudget = { ...base, category: 'channel:@learn', period: 'weekly', enforcement: 'hard_overlay' };
    const result = evaluateBudgets([base, hard, { ...hard, category: 'channel:@different' }], {
      daily: { Shorts: 120_000 }, weekly: { 'channel:@learn': 120_000, 'channel:@different': 999_999 },
    }, { watching: true, isShort: true, channelId: '@learn' }, date);
    expect(result.map(item => item.budget.category)).toEqual(['channel:@learn', 'Shorts']);
    expect(new Date(budgetRanges(date).weekly.start).getDay()).toBe(1);
  });

  it('uses a seven-day report and limits month-to-date and year-to-date to the anchor day', () => {
    const daily = reportRange('Daily', date);
    expect(reportRange('Weekly', date).end).toBe(daily.end);
    expect(new Date(reportRange('Monthly', date).start).getDate()).toBe(1);
    expect(new Date(reportRange('Yearly', date).start).getMonth()).toBe(0);
  });
});
