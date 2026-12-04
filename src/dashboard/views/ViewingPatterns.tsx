import { agencyTotals, sourceLabels, type Source } from '../../engine/discovery';
import { duration } from '../../shared/formatters';
import { completionBands, channelPatterns } from '../viewingPatterns';
import type { Settings } from '../../types/analytics';
import type { Analytics } from '../../db/analyticsRepository';
import type { DateRange } from '../dateRanges';

export function ViewingPatterns({ data, prior, range, settings, pro }: {
  data: Analytics; prior: Analytics | null; range: DateRange; settings: Settings; pro: boolean;
}) {
  const agency = agencyTotals(data.discovery, settings.sourceTiers);
  const bands = completionBands(data);
  const channels = channelPatterns(data, prior, range.start, range.end);
  return <div className="dashboard-grid">
    <section className="card panel-section"><h2>Agency Score</h2>
      {agency.chosenPct === null ? <p className="empty">{settings.trackDiscovery ? 'Watch a video from Search, Home, or another identifiable source to see your first score.' : 'Enable video start sources in Settings to see how you find videos.'}</p> : <>
        <p className="agency-head"><strong>{agency.chosenPct}% chosen</strong> · {100 - agency.chosenPct}% offered or served</p>
        <dl className="metric-list">{(['sought', 'offered', 'served'] as const).map(tier => <div key={tier}><dt>{tier[0]!.toUpperCase() + tier.slice(1)}</dt><dd>{duration(agency[tier])}</dd></div>)}</dl>
      </>}
      <p className="empty">Based on {duration(agency.known)} with a known start. {duration(agency.unknown)} unclassified. You can change how sources are grouped in Settings.</p>
      {agency.known > 0 && <details><summary>Playback by start source</summary><dl className="metric-list">
        {(Object.keys(sourceLabels) as Source[]).filter(key => data.discovery[key]).map(key => <div key={key}><dt>{sourceLabels[key]}</dt><dd>{duration(data.discovery[key] ?? 0)}</dd></div>)}
      </dl></details>}
      <a href="#tracking">Video start settings</a>
    </section>
    {pro && <section className="card panel-section"><h2>Completion by video length</h2>
      {bands.length ? <div className="bar-list">{bands.map(band => <div key={band.label}>
        <span>{band.label}</span><strong>{band.average}% watched</strong><progress max={100} value={band.average} aria-label={band.label + ' average coverage'} />
        <small>{band.count} {band.count === 1 ? 'video' : 'videos'} · {band.finishRate}% reached 90% coverage</small>
      </div>)}</div> : <p className="empty">Play a regular video with a known duration to see the curve.</p>}
      <p className="empty">Average unique runtime played during these dates. Seeking past a section leaves a gap.</p>
    </section>}
    {pro && <section className="card panel-section"><h2>Channel habits</h2>
      <dl className="metric-list"><div><dt>Time on newly discovered channels</dt><dd>{channels.novelty === null ? '—' : channels.novelty + '%'}</dd></div>
        <div><dt>Channel concentration</dt><dd>{channels.concentration === null ? '—' : channels.concentration + ' / 100'}</dd></div></dl>
      <p className="empty">Concentration is the chance that two random moments of identified channel playback came from the same channel.</p>
      {prior && <details><summary>Faded favourites{channels.faded.length > 0 && ' (' + channels.faded.length + ')'}</summary>
        <p className="empty">Previously watched at least twice for five minutes total, with watch time down at least 75% in this period.</p>
        {channels.faded.length ? <ul>{channels.faded.map(c => <li key={c.id}>{c.title} · {duration(c.ms)} previously</li>)}</ul> : <p>No channels meet that threshold.</p>}
      </details>}
    </section>}
  </div>;
}
