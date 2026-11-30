// Bouwt elke widget tot één zelfstandig HTML-bestand (scripts en stijlen ingebakken), zodat de host
// niets van buiten hoeft te laden. Uitvoer: widgets/dist/<naam>/index.html, die de Worker als tekst meebundelt.
//   WIDGET=oefenvraag vite build --config widgets/vite.config.ts
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const widget = process.env.WIDGET;
if (!widget) throw new Error('Zet WIDGET, bijvoorbeeld WIDGET=oefenvraag');

export default defineConfig({
  root: resolve(import.meta.dirname, widget),
  plugins: [viteSingleFile()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist', widget),
    emptyOutDir: true,
    target: 'es2022',
    reportCompressedSize: false,
  },
});
