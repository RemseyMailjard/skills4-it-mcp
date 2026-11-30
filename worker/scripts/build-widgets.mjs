#!/usr/bin/env node
// Bouwt alle widgets in widgets/<naam>/ (elke map met een index.html) tot widgets/dist/<naam>/index.html.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'widgets');
const widgets = readdirSync(dir).filter((name) => existsSync(path.join(dir, name, 'index.html')));
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

for (const name of widgets) {
  const res = spawnSync(process.execPath, [vite, 'build', '--config', 'widgets/vite.config.ts', '--logLevel', 'warn'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, WIDGET: name },
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
  const out = path.join(dir, 'dist', name, 'index.html');
  console.log(`widget ${name}: ${(statSync(out).size / 1024).toFixed(0)} kB`);
}
