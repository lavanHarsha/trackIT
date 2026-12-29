import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { zipSync, unzipSync } from 'fflate';

const root = resolve('dist');
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
if (manifest.version !== pkg.version) throw new Error('Manifest version mismatch: ' + manifest.version + ' vs ' + pkg.version);
const referenced = [
  manifest.background?.service_worker, manifest.action?.default_popup, manifest.side_panel?.default_path,
  ...Object.values(manifest.icons ?? {}),
  ...(manifest.content_scripts ?? []).flatMap(script => script.js ?? []),
  ...(manifest.web_accessible_resources ?? []).flatMap(rule => rule.resources ?? []),
].filter(Boolean);
for (const name of referenced) if (!(await stat(join(root, name))).isFile()) throw new Error('Missing manifest resource: ' + name);

async function collect(dir) {
  const result = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const item = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(result, await collect(item));
    else result[relative(root, item).split(sep).join('/')] = await readFile(item);
  }
  return result;
}

const files = await collect(root);
const bytes = zipSync(files, { level: 9 });
const archive = unzipSync(bytes);
if (Object.keys(archive).length !== Object.keys(files).length || !archive['manifest.json']) throw new Error('ZIP validation failed.');
for (const [name, original] of Object.entries(files)) {
  if (!archive[name] || !Buffer.from(archive[name]).equals(original)) throw new Error('ZIP contents differ: ' + name);
}
const output = join('release', 'trackit-' + manifest.version + '.zip');
await mkdir('release', { recursive: true });
await writeFile(output, bytes);
console.log('Created ' + output + ' with ' + Object.keys(files).length + ' verified files.');
