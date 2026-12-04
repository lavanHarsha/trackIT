import { Bookmark, Clock3, NotebookPen, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { db } from '../db/schema';
import { BudgetProgress } from '../shared/components/Budgets';
import { ActivityTimeline, Brand, ConsentCard, DashboardButton, LiveCard, TodayNumbers, TrackingBadge, TrackingToggle, dashboardUrl } from '../shared/components/Companion';
import { countLabel, errorText, timecode } from '../shared/formatters';
import { useCurrentSession, useLiveTab, useSettings, useToday, useWindowId } from '../shared/live';
import { request, requestPlayer, type Reply } from '../shared/protocol';
import type { TimestampNote } from '../types/telemetry';

function NoteComposer({ tabId, videoId, position }: { tabId: number; videoId: string; position: number }) {
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const notes = useLiveQuery(() => db.notes.where('videoId').equals(videoId).sortBy('timestampSec'), [videoId]);

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setError('');
    setSaved('');
    try { await run(); }
    catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }
  function save(kind: TimestampNote['kind']) {
    return action(async () => {
      await request({
        type: 'get-note', tabId, videoId, content, kind,
        tags: [...new Set(tags.split(/[\s,]+/).map(tag => tag.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 12),
      });
      setContent('');
      setTags('');
      setSaved(kind === 'bookmark' ? 'Bookmark saved.' : 'Note saved.');
    });
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (content.trim() && !busy) void save('note');
  }
  return <section className="card panel-section">
    <header className="section-head">
      <h2><NotebookPen size={18} /> Timestamp notes</h2><span className="chip"><Clock3 size={13} /> {timecode(position)}</span>
    </header>
    <form className="note-form" onSubmit={submit}>
      <label className="sr-only" htmlFor="note">Note</label>
      <textarea id="note" rows={2} maxLength={10_000} placeholder="Write a note in Markdown…" value={content}
        onChange={event => setContent(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!busy && content.trim()) void save('note');
          }
        }} />
      <label className="sr-only" htmlFor="tags">Tags</label>
      <input id="tags" placeholder="#key-concept #revisit" maxLength={300} value={tags} onChange={event => setTags(event.target.value)} />
      <div className="action-row">
        <button className="button primary" disabled={busy || !content.trim()}>Save note</button>
        <button className="button secondary" type="button" disabled={busy} onClick={() => void save('bookmark')}><Bookmark size={15} /> Bookmark</button>
      </div>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {saved && <p className="success" role="status">{saved}</p>}
    {Boolean(notes?.length) && <ul className="note-list">
      {notes?.map(note => <li key={note.noteId}>
        <button className="chip seek" disabled={busy} onClick={() => void action(async () => {
          const reply = await requestPlayer<Reply<null>>(tabId, { type: 'seek', videoId, seconds: note.timestampSec });
          if (!reply?.ok) throw new Error(reply?.error ?? 'The YouTube player did not respond.');
        })} title="Seek to this timestamp">{timecode(note.timestampSec)}</button>
        <div><p>{note.content || 'Bookmark'}</p>{note.tags.length > 0 && <small>{note.tags.map(tag => `#${tag}`).join(' ')}</small>}</div>
        <button className="icon-button note-delete" aria-label={`Remove ${note.kind} at ${timecode(note.timestampSec)}`} disabled={busy}
          onClick={() => void action(async () => { await request({ type: 'remove-note', noteId: note.noteId }); })}><Trash2 size={14} /></button>
      </li>)}
    </ul>}
  </section>;
}

const tabParameter = new URLSearchParams(location.search).get('tabId');
const pin = tabParameter === null ? undefined : /^\d+$/.test(tabParameter) ? Number(tabParameter) : -1;

export function SidePanelApp() {
  const windowId = useWindowId();
  const settings = useSettings();
  const current = useLiveTab(windowId, settings.consent && !settings.paused, pin);
  const live = current?.activity ?? null;
  const today = useToday(live);
  const session = useCurrentSession(live, settings.idleGapMin);
  return <main className="panel-shell">
    <header className="surface-header"><Brand subtitle={pin === undefined ? 'Live side panel' : 'Live companion'} /><TrackingToggle settings={settings} iconOnly /></header>
    <TrackingBadge settings={settings} live={live} />
    {pin !== undefined && settings.trackingMode === 'foreground_only' && <p className="empty">Return focus to your YouTube tab to keep tracking in Foreground only mode.</p>}
    {settings.consent ? <>
      <LiveCard live={live} elapsedMs={session.elapsedMs} watchMs={session.watchMs} panel />
      <TodayNumbers backgroundMs={today.backgroundMs} watch={today.totals.watchMs} browse={today.totals.browseMs} shorts={today.totals.byVideoType.short}
        adMs={settings.trackAds || today.totals.adMs ? today.totals.adMs : undefined} speedSavedMs={today.totals.speedSavedMs}
        videos={today.videosWatched} channels={today.channels} shortCount={today.shorts} compact />
      <section className="card panel-section">
        <header className="section-head"><h2>Budgets and goals</h2><a href={chrome.runtime.getURL(`${dashboardUrl}#tracking`)} target="_blank" rel="noreferrer">Manage</a></header>
        {settings.budgets.some(budget => budget.enabled)
          ? <BudgetProgress budgets={settings.budgets} shortsMs={today.totals.byVideoType.short} categoryMs={today.categoryMs} watchMs={today.totals.watchMs} browseMs={today.totals.browseMs} />
          : <p className="empty">Set a daily budget for Shorts or a topic to see your progress here.</p>}
      </section>
      {current && live?.video ? <NoteComposer key={live.video.videoId} tabId={current.tabId} videoId={live.video.videoId} position={live.position} />
        : <section className="card panel-section"><h2><NotebookPen size={18} /> Timestamp notes</h2><p className="empty">Open a video while tracking is on to save a note or a bookmark.</p></section>}
      <section className="card panel-section">
        <header className="section-head"><h2>Session timeline</h2><span className="chip">{countLabel(session.videoCount, 'video')}</span></header>
        <ActivityTimeline items={session.items} />
      </section>
    </> : <ConsentCard />}
    <DashboardButton />
  </main>;
}
