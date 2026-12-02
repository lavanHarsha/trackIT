import { useEffect, useState } from 'react';
import { licenseScope } from './polarSettings';
import { hasPro, LICENSE_CACHE_KEY, type LicenseStatus } from './entitlement';

export function useLicense() {
  const [license, setLicense] = useState<LicenseStatus | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let live = true;
    const changes: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (items, area) => {
      if (area !== 'local' || !items[LICENSE_CACHE_KEY]) return;
      setNow(Date.now());
      setLicense(items[LICENSE_CACHE_KEY].newValue as LicenseStatus | undefined ?? null);
    };
    chrome.storage.onChanged.addListener(changes);
    void chrome.storage.local.get(LICENSE_CACHE_KEY).then(result => {
      if (live) { setNow(Date.now()); setLicense(result[LICENSE_CACHE_KEY] ?? null); }
    });
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => { live = false; window.clearInterval(timer); chrome.storage.onChanged.removeListener(changes); };
  }, []);
  const configured = licenseScope && license?.scope === licenseScope ? license : null;
  return { license: configured, pro: hasPro(configured, now) };
}
