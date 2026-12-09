import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { BANKS } from '../lib/banks.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await mkdir(path.join(root, '.build'), { recursive: true });
await mkdir(path.join(root, 'public'), { recursive: true });
await build({ entryPoints: [path.join(root, 'src/pages.tsx')], bundle: true, platform: 'node', format: 'esm', packages: 'external', jsx: 'automatic', outfile: path.join(root, '.build/pages.mjs') });
const { MemberPage, AdminPage } = await import(pathToFileURL(path.join(root, '.build/pages.mjs')).href + '?build=' + Date.now());
const css = await readFile(path.join(root, 'src/portal.css'), 'utf8');
await build({ entryPoints: [path.join(root, 'src/qr-reader.js')], bundle: true, platform: 'browser', format: 'iife', globalName: 'PortalQR', minify: true, legalComments: 'inline', outfile: path.join(root, 'public/qr-reader.js') });
const ui = await readFile(path.join(root, 'src/ui-runtime.js'), 'utf8');
for (const [file, component, runtimeFile] of [['index.html', MemberPage, 'member-runtime.js'], ['admin.html', AdminPage, 'admin-runtime.js']]) {
  const runtime = 'const PORTAL_BANKS = ' + JSON.stringify(BANKS).replaceAll('<', '\\u003c') + ';\n' + (await readFile(path.join(root, 'src', runtimeFile), 'utf8')) + '\n' + ui;
  const html = '<!DOCTYPE html>\n' + renderToStaticMarkup(component({ css, runtime })) + '\n';
  await writeFile(path.join(root, file), html);
  await writeFile(path.join(root, 'public', file), html);
  console.log('Built ' + file);
}
