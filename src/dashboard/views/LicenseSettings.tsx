import { useState, type FormEvent } from 'react';
import { hasPro, OFFLINE_GRACE, type LicenseStatus } from '../../shared/entitlement';
import { errorText } from '../../shared/formatters';
import { polarCheckout, polarConfig, polarPortal } from '../../shared/polarSettings';
import { request, type WorkerRequest } from '../../shared/protocol';

export function LicenseSettings({ license }: { license: LicenseStatus | null }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const pro = hasPro(license);
  const hasProvider = Boolean(polarConfig || polarCheckout || polarPortal);
  const showBilling = Boolean(pro || license || hasProvider);

  async function perform(command: WorkerRequest, feedback: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await request<LicenseStatus | null>(command);
      setKey(''); setConfirm(false);
      setMessage(command.type === 'license-validate' && !hasPro(result) ? 'Polar did not grant Pro access.' : feedback);
    } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(false); }
  }

  function activate(event: FormEvent) {
    event.preventDefault();
    if (!polarConfig) return;
    void perform({ type: 'license-activate', key }, 'License activated.');
  }

  return <section className="card panel-section" id="license">
    <header className="section-head"><h2>{showBilling ? 'Plans and billing' : 'Free mode and limits'}</h2><span className="chip">{pro ? 'Pro active' : 'Free'}</span></header>
    {!pro && <><div className="plan-grid">
      <div><h3>Free</h3><strong>$0</strong><p>30-day history, Agency Score, weekly and monthly Wrapped, 25 notes and one learning collection.</p></div>
      <div><h3>Pro</h3><strong>$2.99 / month</strong><p>Or $19 / year. Full history, completion curves, channel habits, unlimited notes, advanced goals and yearly Wrapped with PNG export.</p></div>
    </div>{polarCheckout
      ? <><a className="button primary align-start" href={polarCheckout} target="_blank" rel="noreferrer">Choose a plan on Polar ↗</a>
        <small>USD base prices. Checkout shows the billing currency, taxes and renewal terms before payment. Cancel through the customer portal.</small></>
      : <p className="empty">{showBilling
        ? 'Subscriptions are not on sale in this build.'
        : 'Subscriptions are not enabled in this build. All Free features work locally without an account or payment details.'}</p>}</>}
    {showBilling && <>
      <p className="empty">Use your purchase email to open the Polar customer portal, copy the license key and activate it here. Your viewing history stays in this browser.</p>
      {polarPortal && <a className="button secondary align-start" href={polarPortal} target="_blank" rel="noreferrer">Manage billing or recover a key ↗</a>}
      <a href="mailto:blondeddev@gmail.com">Billing support · blondeddev@gmail.com</a>
    </>}
    {license ? <>
      <dl className="metric-list">
        <div><dt>License</dt><dd>{license.displayKey}</dd></div><div><dt>Last validated</dt><dd>{license.lastValidatedAt ? new Date(license.lastValidatedAt).toLocaleDateString() : 'Pending'}</dd></div>
        <div><dt>Offline access through</dt><dd>{license.lastValidatedAt ? new Date(Math.min(license.expiresAt ?? Infinity, license.lastValidatedAt + OFFLINE_GRACE)).toLocaleDateString() : '—'}</dd></div>
        <div><dt>Status</dt><dd>{license.status === 'granted' && !pro ? 'Validation required' : license.status}</dd></div>
      </dl>
      <div className="action-row">
        <button className="button secondary" disabled={busy} onClick={() => void perform({ type: 'license-validate' }, 'License status refreshed.')}>Validate now</button>
        {confirm ? <><button className="button danger" disabled={busy} onClick={() => void perform({ type: 'license-deactivate' }, 'Device deactivated.')}>Confirm deactivation</button>
          <button className="button secondary" onClick={() => setConfirm(false)}>Cancel</button></> :
          <button className="button secondary" disabled={busy} onClick={() => setConfirm(true)}>Deactivate this device</button>}
      </div>
    </> : null}
    {polarConfig && (!license || !pro && license.status !== 'pending') && <form className="flex-form" onSubmit={activate}>
      <label>Polar license key<input value={key} required maxLength={512} type="password" autoComplete="off" onChange={event => setKey(event.target.value)} /></label>
      <button className="button primary" disabled={busy || !key.trim()}>Activate license</button>
    </form>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="success" role="status">{message}</p>}
  </section>;
}
