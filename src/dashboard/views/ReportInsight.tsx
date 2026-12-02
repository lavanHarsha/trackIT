import { useState, type FormEvent } from 'react';
import { defaultModel, summarizeReport, type Provider } from '../../engine/aiClassifier';
import { errorText } from '../../shared/formatters';
import type { ReportMetric } from '../reports';

export function ReportInsight({ metrics }: { metrics: ReportMetric[] }) {
  const [provider, setProvider] = useState<Provider>('openai');
  const [model, setModel] = useState(defaultModel.openai);
  const [key, setKey] = useState('');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAnswer(''); setError(''); setBusy(true);
    try {
      setAnswer(await summarizeReport(provider, model, key, metrics.map(({ label, value }) => ({ label, value }))));
    } catch (reason) { setError(errorText(reason)); }
    finally { setKey(''); setBusy(false); }
  }

  return <details><summary>Summarize with your API key</summary><div className="panel-section plain-section">
    <p className="empty">The provider receives only the metrics currently selected for the card, including any selected titles or channel names. The API key is cleared after the request.</p>
    <form className="flex-form" onSubmit={event => void submit(event)}>
      <label>Provider<select value={provider} disabled={busy} onChange={event => {
        const value = event.target.value as Provider;
        setProvider(value); setModel(defaultModel[value]); setAnswer(''); setKey('');
      }}><option value="openai">OpenAI</option><option value="gemini">Gemini</option></select></label>
      <label>Model<input required value={model} disabled={busy} onChange={event => setModel(event.target.value)} /></label>
      <label>API key<input required type="password" autoComplete="off" value={key} disabled={busy} onChange={event => setKey(event.target.value)} /></label>
      <button className="button secondary" disabled={busy || !metrics.length || !key}>{busy ? 'Summarizing…' : 'Send selected metrics'}</button>
    </form>
    {answer && <p role="status">{answer}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </div></details>;
}
