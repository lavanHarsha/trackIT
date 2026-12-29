import { ChartNoAxesColumn } from 'lucide-react';
import { polarCheckout, polarConfig, polarPortal } from '../polarSettings';

export function UpgradePrompt({ action }: { action: string }) {
  const billingConfigured = Boolean(polarConfig || polarCheckout || polarPortal);
  return <div className="upgrade-prompt">
    <ChartNoAxesColumn size={17} /><span><strong>trackIT Pro</strong><small>{action}</small></span>
    <a className="button secondary" href="#license">{billingConfigured ? 'View plans' : 'Free limits'}</a>
  </div>;
}
