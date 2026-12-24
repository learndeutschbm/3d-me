import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
const rules = JSON.parse(readFileSync('./vercel.json', 'utf8')).headers[0].headers;
export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  // Preview with the same headers Vercel sends.
  preview: { headers: Object.fromEntries(rules.map((h) => [h.key, h.value])) },
});
