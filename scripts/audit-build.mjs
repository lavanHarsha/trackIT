import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const dist = resolve(process.argv[2] ?? 'dist');
const manifest = JSON.parse(await readFile(join(dist, 'manifest.json'), 'utf8'));
const hosts = ['https://*.youtube.com/*'];
assert.equal(manifest.manifest_version, 3);
assert.equal(manifest.name, 'trackIT — Watch Time Tracker for YouTube');
assert(manifest.name.length <= 45 && manifest.description.length <= 132);
assert.equal(manifest.short_name, 'trackIT');
assert.equal(manifest.action.default_title, 'trackIT');
for (const [page, title] of [[manifest.action.default_popup, 'trackIT'], [manifest.side_panel.default_path, 'trackIT Live'], ['src/dashboard/index.html', 'trackIT Dashboard']]) {
  assert((await readFile(join(dist, page), 'utf8')).includes('<title>' + title + '</title>'));
}
assert.deepEqual([...manifest.permissions].sort(), ['alarms', 'sidePanel', 'storage', 'unlimitedStorage']);
assert.deepEqual(manifest.host_permissions, hosts);
assert(!manifest.optional_permissions && !manifest.optional_host_permissions && !manifest.externally_connectable && !manifest.sandbox);
const csp = manifest.content_security_policy?.extension_pages ?? '';
const directives = new Map(csp.split(';').map(directive => directive.trim().split(/\s+/)).filter(parts => parts[0]).map(([key, ...values]) => [key, values]));
assert.deepEqual(directives.get('script-src'), ["'self'"]);
assert.deepEqual(directives.get('object-src'), ["'none'"]);
assert(!/unsafe-|\b(?:data|blob):/i.test(csp));
const supportedOrigins = new Set(["'self'", 'https://api.polar.sh', 'https://sandbox-api.polar.sh', 'https://api.openai.com', 'https://generativelanguage.googleapis.com']);
assert(directives.get('connect-src')?.every(origin => supportedOrigins.has(origin)));

const referenced = [manifest.background.service_worker, manifest.action.default_popup, manifest.side_panel.default_path, ...Object.values(manifest.icons)];
for (const rule of manifest.content_scripts) {
  assert.deepEqual(rule.matches, hosts);
  referenced.push(...rule.js);
}
for (const rule of manifest.web_accessible_resources ?? []) {
  assert.deepEqual(rule.matches, hosts);
  assert.equal(rule.use_dynamic_url, false);
  referenced.push(...rule.resources);
}
for (const file of referenced) {
  assert(!/^[a-z]+:|^\/|\.\./i.test(file));
  assert((await stat(join(dist, file))).isFile());
}

const secret = [
  /\bpolar_(?:oat|pat|at|cs|lk)_[A-Za-z0-9_-]{12,}/,
  /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/,
  /\bAIza[A-Za-z0-9_-]{35}\b/,
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/,
  /\b(?:fixture-license|sample-key|key-for-testing)\b/,
];
async function scan(dir, source) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) { await scan(file, source); continue; }
    if (!/\.(?:m?js|tsx?|json|html|css)$/.test(entry.name)) continue;
    const code = await readFile(file, 'utf8');
    assert(!secret.some(pattern => pattern.test(code)), 'Credential pattern in ' + file);
    if (source) assert(!/dangerouslySetInnerHTML|\b(?:innerHTML|outerHTML)\s*=|\.insertAdjacentHTML\s*\(/.test(code), 'Unsafe HTML rendering in ' + file);
    if (!source && /\.html$/.test(entry.name)) {
      for (const tag of code.match(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi) ?? []) {
        assert(/\bsrc="(?:\/(?!\/)|\.\/)[^"]+\.js"/.test(tag) && />\s*<\/script\s*>$/.test(tag), 'Executable script is not a local asset in ' + file);
      }
    }
    if (!source && /\.m?js$/.test(entry.name)) assert(!/console\.log\(/.test(code), 'Production logging in ' + file);
  }
}
await scan(resolve('src'), true);
await scan(dist, false);
console.log('Passed production manifest, host scope, CSP, local assets, credential and DOM checks.');
