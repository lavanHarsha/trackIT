import type { CategoryRule } from '../types/telemetry';

const keywordRules: [string, RegExp][] = [
  ['AI', /\b(ai|llm|machine learning|neural networks?|deep learning|transformers?|chatgpt|gemini|reinforcement learning)\b/i],
  ['Programming', /\b(programming|coding|javascript|typescript|python|react|rust|docker|kubernetes|api|sql|git|algorithms?)\b/i],
  ['Mathematics', /\b(math|mathematics|calculus|algebra|probability|geometry|trigonometry|statistics)\b/i],
  ['Science', /\b(science|physics|chemistry|biology|astronomy|quantum|spaceflight|geology)\b/i],
  ['Investing', /\b(investing|stocks|stock market|etfs?|mutual funds?)\b/i],
  ['Finance', /\b(finance|budgeting|personal finance|banking|taxes|accounting|economics)\b/i],
  ['Gaming', /\b(gaming|gameplay|minecraft|fortnite|speedrun|esports|walkthrough)\b/i],
  ['Music', /\b(music|album|mixtape|lo-fi|playlist|lyrics|official audio|official video|concert)\b/i],
  ['Movies', /\b(movie|movies|film|cinema|official trailer|teaser trailer)\b/i],
  ['Fitness', /\b(fitness|workout|yoga|pilates|bodybuilding|strength training)\b/i],
  ['News', /\b(news|election|politics|press conference|breaking news)\b/i],
  ['Lifestyle', /\b(lifestyle|vlog|travel|cooking|recipe|fashion|makeup|home tour)\b/i],
  ['Entertainment', /\b(entertainment|comedy|stand-up|prank|reaction|meme|celebrity)\b/i],
  ['Technology', /\b(tech|technology|iphone|android|hardware|laptop|gadget|smartphone)\b/i],
  ['Education', /\b(education|lessons?|tutorial|course|lecture|explained|learn)\b/i],
];

export const categories = [...keywordRules.map(([category]) => category), 'Other'].sort();

export function classify(title: string, channel: string): string {
  return keywordRules.find(([, pattern]) => pattern.test(title))?.[0]
    ?? keywordRules.find(([, pattern]) => pattern.test(channel))?.[0]
    ?? 'Other';
}

const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase();

export function ruleKey(kind: 'channel' | 'keyword', term: string): string {
  const value = normalize(term);
  return value.length && value.length <= 200 ? kind + ':' + value : '';
}

export function classifyWithRules(video: { title: string; channelId: string; channelTitle: string }, rules: CategoryRule[]): string {
  const exact = rules.find(rule => rule.pattern === ruleKey('channel', video.channelId));
  const title = normalize(video.title + ' ' + video.channelTitle);
  const keyword = rules.filter(rule => rule.pattern.startsWith('keyword:') && title.includes(rule.pattern.slice(8)))
    .sort((a, b) => b.pattern.length - a.pattern.length || a.pattern.localeCompare(b.pattern))[0];
  return exact?.category ?? keyword?.category ?? classify(video.title, video.channelTitle);
}
