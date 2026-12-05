/** Generate Zotero's update feed from the exact XPI uploaded to a release. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';
export async function generateUpdate(xpi, repository, tag) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('Repository must use owner/repository format.');
  const bytes = await readFile(xpi), zip = new AdmZip(bytes);
  const manifest = JSON.parse(zip.readAsText('manifest.json'));
  if (!/^v\d+\.\d+\.\d+$/.test(tag) || tag !== `v${manifest.version}`) {
    throw new Error(`Release tag ${tag} must match manifest version v${manifest.version}.`);
  }
  const id = manifest.applications.zotero.id;
  return { addons: { [id]: { updates: [{ version: manifest.version,
    update_link: `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(path.basename(xpi))}`,
    update_hash: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
  }] } } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const [xpi, ...args] = process.argv.slice(2), options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--repository', '--tag', '--output'].includes(args[i]) || !args[i + 1]) throw new Error('Invalid release arguments.');
      options[args[i].slice(2)] = args[i + 1];
    }
    if (!xpi || !options.repository || !options.tag) throw new Error('Expected XPI, --repository and --tag.');
    const update = await generateUpdate(xpi, options.repository, options.tag);
    const output = options.output || 'build/update.json';
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(update, null, 2) + '\n');
  } catch (error) { console.error(`Could not generate update manifest: ${error.message}`); process.exitCode = 1; }
}
