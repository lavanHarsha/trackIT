import { crx, defineManifest } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import manifest from './manifest.json';
import publisher from './publisher.config.json';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const publicEnv = ['VITE_POLAR_ORG_ID', 'VITE_POLAR_PRO_BENEFIT_ID', 'VITE_POLAR_CHECKOUT_URL', 'TRACKIT_POLAR_ORGANIZATION_SLUG'];

function httpsUrl(value: string, name: string): URL | null {
  if (!value.trim()) return null;
  let url: URL | null = null;
  try { url = new URL(value.trim()); } catch { /* Report the unified public-URL error below. */ }
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port) {
    throw new Error(name + ' must be a public HTTPS URL without credentials, port, query, or fragment.');
  }
  return url;
}

function stableResourceUrls(): Plugin {
  return {
    name: 'trackit:stable-resource-urls',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const asset = bundle['manifest.json'];
        if (!asset || asset.type !== 'asset') throw new Error('CRXJS did not emit a manifest.');
        const built = JSON.parse(typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8'));
        for (const rule of built.web_accessible_resources ?? []) rule.use_dynamic_url = false;
        asset.source = JSON.stringify(built, null, 2) + '\n';
      },
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), publicEnv);
  const sandbox = mode === 'polar-sandbox';
  const origin = sandbox ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  const organizationId = env.VITE_POLAR_ORG_ID?.trim() ?? '';
  const benefitId = env.VITE_POLAR_PRO_BENEFIT_ID?.trim() ?? '';
  const checkout = httpsUrl(env.VITE_POLAR_CHECKOUT_URL ?? '', 'VITE_POLAR_CHECKOUT_URL');
  const privacyPolicy = httpsUrl(publisher.privacyPolicyUrl, 'privacyPolicyUrl');
  if ((organizationId || benefitId || checkout) && (!uuid.test(organizationId) || !uuid.test(benefitId))) {
    throw new Error('Set both VITE_POLAR_ORG_ID and VITE_POLAR_PRO_BENEFIT_ID to public Polar UUIDs.');
  }
  const checkoutHosts = sandbox
    ? ['sandbox.polar.sh', 'sandbox-api.polar.sh', 'sandbox-buy.polar.sh', 'buy.sandbox.polar.sh', 'buy.polar.sh']
    : ['polar.sh', 'api.polar.sh', 'buy.polar.sh'];
  const checkoutPath = /^\/(?:(?:checkout\/)?polar_cl_[a-z0-9_-]+\/?|v1\/checkout-links\/polar_cl_[a-z0-9_-]+\/redirect)$/i;
  if (checkout && (!checkoutHosts.includes(checkout.hostname) || !checkoutPath.test(checkout.pathname))) {
    throw new Error('VITE_POLAR_CHECKOUT_URL must be the reusable Polar checkout link for this environment.');
  }
  const slug = (env.TRACKIT_POLAR_ORGANIZATION_SLUG ?? publisher.polarOrganizationSlug).trim();
  if (slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Use the public Polar organization slug.');
  if (checkout && !slug) throw new Error('Set the public Polar organization slug to provide billing and license recovery.');
  const portal = organizationId && slug ? (sandbox ? 'https://sandbox.polar.sh/' : 'https://polar.sh/') + slug + '/portal' : '';
  const polar = organizationId ? { origin, organizationId, benefitId, deviceActivations: publisher.polarDeviceActivations } : null;
  const extensionPages = "script-src 'self'; object-src 'none'; base-uri 'none'; connect-src 'self' https://api.openai.com https://generativelanguage.googleapis.com"
    + (polar ? ' ' + origin : '') + ';';
  return {
    // Only these checked, public values are injected. The normal VITE_ env export is disabled.
    envPrefix: [],
    esbuild: command === 'build' ? { pure: ['console.log', 'console.debug', 'console.info'] } : undefined,
    define: { __PUBLISHER__: JSON.stringify({ polar, portal, checkout: checkout?.href ?? '', privacyPolicy: privacyPolicy?.href ?? '' }) },
    plugins: [tailwindcss(), crx({ manifest: defineManifest({
      ...manifest,
      manifest_version: 3,
      content_security_policy: command === 'build' ? { extension_pages: extensionPages } : undefined,
      background: { ...manifest.background, type: 'module' },
      content_scripts: manifest.content_scripts.map(script => ({ ...script, run_at: 'document_idle' })),
    }) }), stableResourceUrls()],
    build: {
      target: 'chrome116',
      rollupOptions: {
        input: { dashboard: fileURLToPath(new URL('./src/dashboard/index.html', import.meta.url)) },
        onwarn(warning, defaultHandler) {
          if (warning.code === 'INVALID_ANNOTATION' && warning.id?.replaceAll('\\', '/').includes('/node_modules/zod/')) return;
          defaultHandler(warning);
        },
      },
    },
  };
});
