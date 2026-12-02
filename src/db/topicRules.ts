import { categories, classifyWithRules, ruleKey } from '../engine/classifier';
import { db } from './schema';

export async function changeRule(kind: 'channel' | 'keyword', term: string, category: string | null) {
  const pattern = ruleKey(kind, term);
  if (!pattern || (category && !categories.includes(category))) throw new Error('Enter a rule and choose a category.');
  await db.transaction('rw', db.categoryRules, db.videos, async () => {
    if (category) await db.categoryRules.put({ pattern, category });
    else await db.categoryRules.delete(pattern);
    const rules = await db.categoryRules.toArray();
    await db.videos.filter(video => video.categorySource === 'rule' && video.category !== classifyWithRules(video, rules))
      .modify(video => { video.category = classifyWithRules(video, rules); });
  });
}

export async function setVideoCategory(videoId: string, category: string | null) {
  await db.transaction('rw', db.videos, db.categoryRules, async () => {
    const video = await db.videos.get(videoId);
    if (!video || (category && !categories.includes(category))) return;
    await db.videos.update(videoId, {
      category: category ?? classifyWithRules(video, await db.categoryRules.toArray()), categorySource: category ? 'user' : 'rule',
    });
  });
}
