import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Bookmark, ExternalLink, Star } from 'lucide-react';
import { getLibrary, historyFilters, matchesLibrary, markdownNotes, videoHistory, youtubeUrl, type HistoryFilter, type LibraryData } from '../../db/knowledgeRepository';
import { addCollectionVideo } from '../../db/knowledgeRepository';
import { db } from '../../db/schema';
import { activityInRange } from '../../db/rollups';
import { setVideoCategory } from '../../db/topicRules';
import { categories } from '../../engine/classifier';
import { Modal } from '../../shared/components/Modal';
import { download } from '../../shared/exportData';
import { duration, errorText, timecode, videoLabels } from '../../shared/formatters';
import type { DateRange } from '../dateRanges';

type Item = LibraryData['items'][number];
function VideoDetail({ item, range, collections, onClose }: { item: Item; range: DateRange; collections: LibraryData['collections']; onClose: () => void }) {
  const { video, notes } = item;
  const history = useLiveQuery(() => videoHistory(video.videoId, range), [video.videoId, range.start, range.end]);
  const imported = useLiveQuery(() => db.importedHistory.where('videoId').equals(video.videoId).filter(event => event.timestamp >= range.start && event.timestamp < range.end).reverse().sortBy('timestamp').then(rows => rows.sort((a, b) => b.timestamp - a.timestamp)), [video.videoId, range.start, range.end]);
  const [tags, setTags] = useState((video.labels ?? []).join(', '));
  const [collectionId, setCollectionId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(work: () => Promise<unknown>) {
    setError('');
    setNotice('');
    try { await work(); }
    catch (reason) { setError(errorText(reason)); }
  }
  const speeds = [...new Set(history?.map(row => row.playbackRate))].sort((a, b) => a - b);
  return <Modal title={video.title || video.videoId} onClose={onClose}>
    <p className="empty">{[video.channelTitle, videoLabels[video.videoType], video.importedAt && 'Imported history'].filter(Boolean).join(' · ')}</p>
    <div className="action-row">
      <a className="button primary" href={youtubeUrl(video.videoId, video.lastPositionSec)} target="_blank" rel="noreferrer"><ExternalLink size={15} />{video.lastPositionSec > 0 ? 'Resume at ' + timecode(video.lastPositionSec) : 'Open on YouTube'}</a>
      <button className="button secondary" aria-pressed={video.isFavorite} onClick={() => void run(() => db.videos.update(video.videoId, { isFavorite: !video.isFavorite }))}><Star size={15} />{video.isFavorite ? 'Favorited' : 'Favorite'}</button>
      <button className="button secondary" aria-pressed={Boolean(video.watchLater)} onClick={() => void run(() => db.videos.update(video.videoId, { watchLater: !video.watchLater }))}><Bookmark size={15} />{video.watchLater ? 'Saved for later' : 'Watch later'}</button>
    </div>
    <dl className="metric-list"><div><dt>Watch time</dt><dd>{duration(item.ms)}</dd></div><div><dt>Views in period</dt><dd>{item.visits}</dd></div>
      <div><dt>Unique completion</dt><dd>{video.durationSec ? Math.round(video.completionPct) + '%' : '—'}</dd></div>
      <div><dt>Playback speed</dt><dd>{speeds.map(speed => speed + '×').join(', ') || '—'}</dd></div>
    </dl>
    <div className="flex-form">
      <label>Category<select value={video.categorySource === 'rule' ? '' : video.category} onChange={event => void run(() => setVideoCategory(video.videoId, event.target.value || null))}>
        <option value="">Automatic ({video.category})</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
      <label>Learning activity<select value={video.learningOverride ?? (video.inLearningLibrary ? 'include' : '')} onChange={event => {
        const value = event.target.value;
        void run(() => db.videos.update(video.videoId, { inLearningLibrary: false, learningOverride: value === 'include' || value === 'exclude' ? value : undefined }));
      }}><option value="">Automatic</option><option value="include">Count as learning</option><option value="exclude">Exclude from learning</option></select></label>
      <label>Personal tags<input value={tags} onChange={event => setTags(event.target.value)} placeholder="Separate tags with commas" maxLength={300} /></label>
      <button className="button secondary" onClick={() => void run(() => db.videos.update(video.videoId, {
        labels: [...new Set(tags.split(',').map(tag => tag.trim()).filter(Boolean))].slice(0, 20),
      }))}>Save tags</button>
    </div>
    {collections.length > 0 && <div className="flex-form"><label>Collection<select value={collectionId} onChange={event => setCollectionId(event.target.value)}>
      <option value="">Choose a collection</option>{collections.map(collection => <option key={collection.collectionId} value={collection.collectionId}>{collection.title}</option>)}</select></label>
      <button className="button secondary" disabled={!collectionId} onClick={() => void run(async () => {
        await addCollectionVideo(collectionId, { id: video.videoId }); setNotice('Added to the collection.');
      })}>Add to collection</button></div>}
    <header className="section-head"><h3>Timestamp notes</h3>
      <button className="button secondary" disabled={!notes.length} onClick={() => download(markdownNotes([{ video, notes }], video.title || video.videoId), 'text/markdown', 'md')}>Export Markdown</button>
    </header>
    {notes.length ? <ul className="archive-notes">{[...notes].sort((a, b) => a.timestampSec - b.timestampSec).map(note => <li key={note.noteId}>
      <a className="chip seek" href={youtubeUrl(video.videoId, note.timestampSec)} target="_blank" rel="noreferrer">{timecode(note.timestampSec)}</a>
      <div><p>{note.content || 'Bookmark'}</p><small>{note.tags.map(tag => '#' + tag).join(' ')}</small></div>
    </li>)}</ul> : <p className="empty">No timestamp notes in this period. Save one from the live side panel.</p>}
    <h3>Watch history</h3>
    {history?.length ? <ul className="list-rows">{history.slice(0, 30).map(row => <li key={row.segmentId}>
      <span>{new Date(row.startTs).toLocaleString()} · {timecode(row.startVideoTimeSec)}–{timecode(row.endVideoTimeSec)} · {row.playbackRate}×</span>
      <strong>{duration(activityInRange(row, range.start, range.end))}</strong></li>)}</ul> : <p className="empty">No measured playback in this period.</p>}
    {Boolean(imported?.length) && <><h3>Imported Google Takeout history</h3><p className="empty">Imported entries have no measured duration or completion.</p>
      <ul className="list-rows">{imported?.slice(0, 30).map(event => <li key={event.eventId}><span>{new Date(event.timestamp).toLocaleString()}</span><span className="chip">Imported</span></li>)}</ul></>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status" className="success">{notice}</p>}
  </Modal>;
}

export function LibraryView({ range }: { range: DateRange }) {
  const result = useLiveQuery(() => getLibrary(range), [range.start, range.end]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('All');
  const [category, setCategory] = useState('');
  const [channel, setChannel] = useState('');
  const [format, setFormat] = useState('');
  const [sort, setSort] = useState('latest');
  const [limit, setLimit] = useState(36);
  const [detail, setDetail] = useState('');
  const [compare, setCompare] = useState<string[]>([]);
  const items = useMemo(() => (result?.items ?? []).filter(item => matchesLibrary(item, filter, search, category, channel, format))
    .sort((a, b) => sort === 'watch' ? b.ms - a.ms : sort === 'completion' ? b.video.completionPct - a.video.completionPct
      : Math.max(b.video.lastWatchedTs, b.video.importedAt ?? 0) - Math.max(a.video.lastWatchedTs, a.video.importedAt ?? 0)), [result, filter, search, category, channel, format, sort]);
  if (!result) return <p role="status">Loading library…</p>;
  const selected = result.items.find(item => item.video.videoId === detail);
  const compared = result.items.filter(item => compare.includes(item.video.videoId));
  const channels = new Map(result.items.filter(item => item.video.channelId).map(item => [item.video.channelId, item.video.channelTitle || item.video.channelId]));
  return <>
    <section className="card panel-section">
      <label className="field-short">Search your library<input type="search" value={search} placeholder="Titles, channels, notes, or tags" onChange={event => { setSearch(event.target.value); setLimit(36); }} /></label>
      <div className="action-row">{historyFilters.map(value => <button className={'button ' + (filter === value ? 'primary' : 'secondary')} key={value}
        aria-pressed={value === filter} onClick={() => { setFilter(value); setLimit(36); }}>{value}</button>)}</div>
      <div className="flex-form">
        <label>Topic<select value={category} onChange={event => setCategory(event.target.value)}><option value="">All topics</option>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
        <label>Channel<select value={channel} onChange={event => setChannel(event.target.value)}><option value="">All channels</option>{[...channels].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>Format<select value={format} onChange={event => setFormat(event.target.value)}><option value="">All formats</option>{Object.entries(videoLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <label>Sort<select value={sort} onChange={event => setSort(event.target.value)}><option value="latest">Recently watched</option><option value="watch">Most watched</option><option value="completion">Completion</option></select></label>
      </div>
    </section>
    {compared.length > 0 && <section className="card panel-section"><h2>Video comparison</h2><div className="comparison-grid">{compared.map(item => <div key={item.video.videoId}>
      <strong>{item.video.title || item.video.videoId}</strong><p className="empty">{duration(item.ms)} · {item.visits} views · {Math.round(item.video.completionPct)}% watched</p>
    </div>)}</div></section>}
    <section className="card panel-section">
      <header className="section-head"><h2>Viewing history</h2><span className="chip">{items.length} results</span></header>
      {items.length ? <div className="table-wrap"><table className="data-table"><thead><tr><th>Compare</th><th>Video</th><th>Topic</th><th>Watch time</th><th>Progress</th></tr></thead>
        <tbody>{items.slice(0, limit).map(({ video, ms, notes }) => <tr key={video.videoId}>
          <td><input type="checkbox" aria-label={'Compare ' + (video.title || video.videoId)} checked={compare.includes(video.videoId)}
            onChange={event => setCompare(current => event.target.checked ? [...current.slice(-1), video.videoId] : current.filter(id => id !== video.videoId))} /></td>
          <td><button className="text-button" onClick={() => setDetail(video.videoId)}>{video.title || video.videoId}</button><small className="row-detail">{[video.channelTitle, videoLabels[video.videoType], notes.length ? notes.length + ' notes' : '', video.importedAt ? 'Imported' : ''].filter(Boolean).join(' · ')}</small></td>
          <td>{video.category}</td><td>{duration(ms)}</td><td>{video.durationSec ? Math.round(video.completionPct) + '%' : '—'}</td>
        </tr>)}</tbody></table></div> : <p className="empty">No videos match these filters for this period.</p>}
      {limit < items.length && <button className="button secondary align-start" onClick={() => setLimit(value => value + 36)}>Show more videos</button>}
    </section>
    {selected && <VideoDetail key={selected.video.videoId} item={selected} range={range} collections={result.collections} onClose={() => setDetail('')} />}
  </>;
}
