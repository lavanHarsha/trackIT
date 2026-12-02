import { Sparkles } from 'lucide-react';

export function UpgradePrompt({ action }: { action: string }) {
  return <div className="upgrade-prompt">
    <Sparkles size={17} /><span><strong>Pro · $24 lifetime</strong><small>{action}</small></span>
    <a className="button secondary" href="#license">License settings</a>
  </div>;
}
