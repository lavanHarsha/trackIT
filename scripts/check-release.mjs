import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const validModes = new Set(['local', 'public', 'paid', 'sandbox']);
const mode = process.argv[2] ?? 'local';
if (!validModes.has(mode)) {
  console.error(`Usage: node scripts/check-release.mjs <local|public|paid|sandbox> [distDir]`);
  process.exit(1);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '..');
const dist = resolve(process.argv[3] ?? (mode === 'sandbox' ? 'dist-sandbox' : 'dist'));
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const prodOrigin = 'https://api.polar.sh';
const sandboxOrigin = 'https://sandbox-api.polar.sh';
const prodCheckoutHosts = new Set(['polar.sh', 'api.polar.sh', 'buy.polar.sh']);
const sandboxCheckoutHosts = new Set(['sandbox.polar.sh', 'sandbox-api.polar.sh', 'sandbox-buy.polar.sh', 'buy.sandbox.polar.sh', 'buy.polar.sh']);
const checkoutPath = /^\/(?:(?:checkout\/)?polar_cl_[a-z0-9_-]+\/?|v1\/checkout-links\/polar_cl_[a-z0-9_-]+\/redirect)$/i;
const forbiddenFiles = [
  /^\.env/i,
  /\.map$/i,
  /\.(?:pem|key)$/i,
  /^publisher\.config\.json$/i,
  /^watch-history\.json$/i,
  /^(?:trackit|youtube-intelligence)-\d{4}-\d{2}-\d{2}\.(?:json|csv)$/i,
  /^\.DS_Store$/i,
];

function isPublicHttpsUrl(raw) {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port) return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || /(?:^|\.)(?:example\.(?:com|org|net)|test|invalid|local)$/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listFiles(full));
    else out.push({ full, name: entry.name, rel: relative(dist, full).split(sep).join('/') });
  }
  return out;
}

async function extractPublisher(files) {
  let polar = null;
  let portal = '';
  let checkout = '';
  let privacyPolicy = '';
  let found = false;
  let hasSandboxHost = false;
  for (const file of files) {
    if (!file.rel.startsWith('assets/') || !file.name.endsWith('.js')) continue;
    const code = await readFile(file.full, 'utf8');
    if (/sandbox(?:-api|-buy)?\.polar\.sh|buy\.sandbox\.polar\.sh/i.test(code)) hasSandboxHost = true;
    const objectMatch = code.match(/\{polar:(null|\{origin:"([^"]*)",organizationId:"([^"]*)",benefitId:"([^"]*)"(?:,deviceActivations:(?:true|false|!0|!1))?\})(?:,portal:"([^"]*)")?(?:,checkout:"([^"]*)")?(?:,privacyPolicy:"([^"]*)")?\}/);
    if (objectMatch) {
      found = true;
      if (objectMatch[1] !== 'null') polar = { origin: objectMatch[2], organizationId: objectMatch[3], benefitId: objectMatch[4] };
      if (objectMatch[5]) portal = objectMatch[5];
      if (objectMatch[6]) checkout = objectMatch[6];
      if (objectMatch[7]) privacyPolicy = objectMatch[7];
    }
    const checkoutMatch = code.match(/https:\/\/(?:sandbox\.|sandbox-api\.|sandbox-buy\.|buy\.sandbox\.|buy\.|api\.)?polar\.sh\/(?:(?:checkout\/)?polar_cl_[a-z0-9_-]+\/?|v1\/checkout-links\/polar_cl_[a-z0-9_-]+\/redirect)/i);
    if (checkoutMatch && !checkout) checkout = checkoutMatch[0];
    const portalMatch = code.match(/https:\/\/(?:sandbox\.)?polar\.sh\/[a-z0-9]+(?:-[a-z0-9]+)*\/portal/i);
    if (portalMatch && !portal) portal = portalMatch[0];
  }
  return found ? { polar, portal, checkout, privacyPolicy, hasSandboxHost } : null;
}

// Reuse existing manifest, permission, CSP, local-asset, credential and DOM checks.
execFileSync(process.execPath, [join(scriptDir, 'audit-build.mjs'), dist], { stdio: 'inherit' });

const [pkg, sourceManifest, builtManifest, publisherConfig, files] = await Promise.all([
  readFile(join(repoRoot, 'package.json'), 'utf8').then(JSON.parse),
  readFile(join(repoRoot, 'manifest.json'), 'utf8').then(JSON.parse),
  readFile(join(dist, 'manifest.json'), 'utf8').then(JSON.parse),
  readFile(join(repoRoot, 'publisher.config.json'), 'utf8').then(JSON.parse),
  listFiles(dist),
]);

const errors = [];
const warnings = [];

if (builtManifest.version !== pkg.version || builtManifest.version !== sourceManifest.version) {
  errors.push(`Version mismatch: package.json=${pkg.version}, manifest.json=${sourceManifest.version}, dist/manifest.json=${builtManifest.version}`);
}

for (const file of files) {
  if (forbiddenFiles.some(pattern => pattern.test(file.name))) {
    errors.push(`Unexpected private, config, export, or map file in build output: ${file.rel}`);
  }
}

const csp = builtManifest.content_security_policy?.extension_pages ?? '';
const directives = new Map(csp.split(';').map(part => part.trim().split(/\s+/)).filter(parts => parts[0]).map(([key, ...values]) => [key, values]));
const connectSrc = new Set(directives.get('connect-src') ?? []);
const hasProdOrigin = connectSrc.has(prodOrigin);
const hasSandboxOrigin = connectSrc.has(sandboxOrigin);

const compiled = await extractPublisher(files);
if (!compiled) {
  errors.push('Could not locate compiled __PUBLISHER__ configuration in build assets.');
}

const polar = compiled?.polar ?? null;
const portal = compiled?.portal ?? '';
const checkout = compiled?.checkout ?? '';
const privacyPolicy = compiled?.privacyPolicy ?? '';
const profile = polar
  ? polar.origin === sandboxOrigin ? 'sandbox' : checkout ? 'production-paid' : 'production-key-only'
  : 'free';

if (hasProdOrigin && hasSandboxOrigin) {
  errors.push('CSP connect-src includes both production and sandbox Polar origins.');
}

if (mode === 'local') {
  if (!privacyPolicy) warnings.push('privacyPolicyUrl is blank (acceptable for local Free testing; required before public Store submission).');
  if (!polar && !publisherConfig.polarOrganizationSlug) warnings.push('Polar billing is unconfigured; build runs in Free mode.');
} else if (mode === 'public') {
  if (!isPublicHttpsUrl(privacyPolicy)) {
    errors.push('Public listing requires a valid public HTTPS privacyPolicyUrl in publisher.config.json (rebuild after setting it).');
  }
  if (hasSandboxOrigin || polar?.origin === sandboxOrigin || compiled?.hasSandboxHost || /sandbox\.polar\.sh|sandbox-buy\.polar\.sh|buy\.sandbox\.polar\.sh/i.test(checkout + ' ' + portal)) {
    errors.push('Public listing build must not contain Polar sandbox endpoints or checkout/portal URLs.');
  }
  if (checkout && (!polar || polar.origin !== prodOrigin || !portal)) {
    errors.push('Public listing build with checkout must also include production Polar configuration and customer portal URL.');
  }
} else if (mode === 'paid') {
  if (!isPublicHttpsUrl(privacyPolicy)) {
    errors.push('Configured paid build requires a valid public HTTPS privacyPolicyUrl.');
  }
  if (!hasProdOrigin || hasSandboxOrigin || !polar || polar.origin !== prodOrigin) {
    errors.push('Configured paid build requires production Polar origin (https://api.polar.sh) and no sandbox origin.');
  } else if (!uuid.test(polar.organizationId) || !uuid.test(polar.benefitId)) {
    errors.push('Configured paid build requires valid Polar organizationId and benefitId UUIDs.');
  }
  if (!isPublicHttpsUrl(checkout) || !prodCheckoutHosts.has(new URL(checkout).hostname) || !checkoutPath.test(new URL(checkout).pathname)) {
    errors.push('Configured paid build requires a valid production Polar reusable checkout URL.');
  }
  if (!isPublicHttpsUrl(portal) || new URL(portal).hostname !== 'polar.sh' || !/^\/[a-z0-9]+(?:-[a-z0-9]+)*\/portal$/.test(new URL(portal).pathname)) {
    errors.push('Configured paid build requires a valid production Polar customer portal URL.');
  }
} else if (mode === 'sandbox') {
  if (!hasSandboxOrigin || hasProdOrigin || !polar || polar.origin !== sandboxOrigin) {
    errors.push('Sandbox build must use https://sandbox-api.polar.sh and must not include the production Polar origin.');
  } else if (!uuid.test(polar.organizationId) || !uuid.test(polar.benefitId)) {
    errors.push('Sandbox build requires valid Polar organizationId and benefitId UUIDs.');
  }
  if (checkout) {
    if (!isPublicHttpsUrl(checkout) || !sandboxCheckoutHosts.has(new URL(checkout).hostname) || !checkoutPath.test(new URL(checkout).pathname)) {
      errors.push('Sandbox checkout URL must be a valid Polar sandbox reusable checkout link.');
    }
    if (!isPublicHttpsUrl(portal) || new URL(portal).hostname !== 'sandbox.polar.sh' || !/^\/[a-z0-9]+(?:-[a-z0-9]+)*\/portal$/.test(new URL(portal).pathname)) {
      errors.push('Sandbox build with checkout requires a valid sandbox Polar customer portal URL.');
    }
  }
}

console.log(`Release check mode=${mode} version=${builtManifest.version} profile=${profile} files=${files.length} privacyPolicy=${privacyPolicy ? 'set' : 'missing'} checkout=${checkout ? 'set' : 'missing'} portal=${portal ? 'set' : 'missing'}`);
for (const warning of warnings) console.warn('WARN: ' + warning);
if (errors.length) {
  for (const error of errors) console.error('FAIL: ' + error);
  process.exit(1);
}
console.log(`Passed ${mode} release-readiness check.`);
