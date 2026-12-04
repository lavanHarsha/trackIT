import { ChartNoAxesColumn } from 'lucide-react';

export function UpgradePrompt({ action }: { action: string }) {
  return <div className="upgrade-prompt">
    <ChartNoAxesColumn size={17} /><span><strong>trackIT Pro</strong><small>{action}</small></span>
    <a className="button secondary" href="#license">View plans</a>
  </div>;
}
