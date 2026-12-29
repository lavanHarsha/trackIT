import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LicenseStatus } from '../src/shared/entitlement';

const publisher = vi.hoisted(() => ({
  polarConfig: null as null | { origin: string; organizationId: string; benefitId: string; deviceActivations?: boolean },
  polarPortal: '',
  polarCheckout: '',
  privacyPolicyUrl: '',
  licenseScope: '',
}));

vi.mock('../src/shared/polarSettings', () => publisher);

import { LicenseSettings } from '../src/dashboard/views/LicenseSettings';
import { ConsentCard } from '../src/shared/components/Companion';
import { UpgradePrompt } from '../src/shared/components/UpgradePrompt';
import { DataActions } from '../src/shared/components/DataActions';

const now = Date.now();
const activeLicense: LicenseStatus = {
  status: 'granted',
  scope: 'https://api.polar.sh|org|benefit',
  activationId: 'seat-1',
  lastValidatedAt: now,
  lastAttemptAt: now,
  expiresAt: null,
  displayKey: '••••demo',
};

describe('Free-mode and Polar billing UI states', () => {
  beforeEach(() => {
    publisher.polarConfig = null;
    publisher.polarPortal = '';
    publisher.polarCheckout = '';
    publisher.privacyPolicyUrl = '';
    publisher.licenseScope = '';
  });

  it('hides purchase, portal, and billing-support instructions in an unconfigured Free build', () => {
    const html = renderToStaticMarkup(<LicenseSettings license={null} />);
    expect(html).toContain('Free mode');
    expect(html).toContain('Subscriptions are not enabled in this build');
    expect(html).not.toContain('purchase email');
    expect(html).not.toContain('Polar customer portal');
    expect(html).not.toContain('Billing support');
    expect(html).not.toContain('Choose a plan on Polar');
    expect(html).not.toContain('<form');

    const prompt = renderToStaticMarkup(<UpgradePrompt action="Unlock full history." />);
    expect(prompt).toContain('href="#license"');
    expect(prompt).toContain('Free limits');
    expect(prompt).not.toContain('View plans');

    const consent = renderToStaticMarkup(<ConsentCard />);
    expect(consent).toContain('no billing provider configured');
    expect(consent).not.toContain('Privacy policy');

    const actions = renderToStaticMarkup(<DataActions csv />);
    expect(actions).toContain('Export Data');
    expect(actions).toContain('Export CSV');
    expect(actions).toContain('Delete All Data');
  });

  it('shows license activation without a checkout button in a key-only configured build', () => {
    publisher.polarConfig = { origin: 'https://api.polar.sh', organizationId: 'org', benefitId: 'benefit' };
    publisher.licenseScope = 'https://api.polar.sh|org|benefit';
    const html = renderToStaticMarkup(<LicenseSettings license={null} />);
    expect(html).toContain('Plans and billing');
    expect(html).toContain('Subscriptions are not on sale in this build');
    expect(html).toContain('<form');
    expect(html).toContain('Polar license key');
    expect(html).not.toContain('Choose a plan on Polar');
    expect(html).not.toContain('Manage billing or recover a key');
  });

  it('renders checkout, portal, and billing controls for a configured paid build', () => {
    publisher.polarConfig = { origin: 'https://api.polar.sh', organizationId: 'org', benefitId: 'benefit' };
    publisher.polarCheckout = 'https://buy.polar.sh/polar_cl_example123';
    publisher.polarPortal = 'https://polar.sh/example-org/portal';
    publisher.licenseScope = 'https://api.polar.sh|org|benefit';
    const html = renderToStaticMarkup(<LicenseSettings license={null} />);
    expect(html).toContain('Choose a plan on Polar');
    expect(html).toContain('Manage billing or recover a key');
    expect(html).toContain('Billing support');
    expect(html).toContain('Polar customer portal');
    expect(html).toContain('<form');

    const prompt = renderToStaticMarkup(<UpgradePrompt action="Unlock full history." />);
    expect(prompt).toContain('View plans');
  });

  it('preserves management controls for an existing active license', () => {
    publisher.polarConfig = { origin: 'https://api.polar.sh', organizationId: 'org', benefitId: 'benefit' };
    publisher.polarPortal = 'https://polar.sh/example-org/portal';
    publisher.licenseScope = 'https://api.polar.sh|org|benefit';
    const html = renderToStaticMarkup(<LicenseSettings license={activeLicense} />);
    expect(html).toContain('Pro active');
    expect(html).toContain('••••demo');
    expect(html).toContain('Validate now');
    expect(html).toContain('Deactivate this device');
    expect(html).toContain('Manage billing or recover a key');
    expect(html).not.toContain('Choose a plan on Polar');
    expect(html).not.toContain('<form');
  });
});
