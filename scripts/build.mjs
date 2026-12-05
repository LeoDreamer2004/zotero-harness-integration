/** Build tools run under Node; the XPI contains only Zotero scripts and desktop bridges. */
import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const addon = path.join(root, 'addon');
const manifest = JSON.parse(await readFile(path.join(addon, 'manifest.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) throw new Error('Invalid manifest version.');
const archive = new AdmZip();
async function add(folder) {
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.') || ['node_modules', '__pycache__'].includes(entry.name)) continue;
    const source = path.join(folder, entry.name);
    if (entry.isDirectory()) await add(source);
    else if (entry.isFile()) archive.addFile(path.relative(addon, source).split(path.sep).join('/'), await readFile(source));
  }
}
await add(addon);
await mkdir(path.join(root, 'build'), { recursive: true });
const output = path.join(root, 'build', `zotero-harness-integration-${manifest.version}.xpi`);
archive.writeZip(output);
console.log(path.relative(root, output));
