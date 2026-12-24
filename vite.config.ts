import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import vercel from './vercel.json';

const everywhere = vercel.headers.find(({ source }) => source === '/(.*)')!.headers;

export default defineConfig({
  plugins: [react()],
  build: {
    // Three.js arrives in its own lazy part, after the page is usable.
    chunkSizeWarningLimit: 700,
  },
  preview: {
    // The browser tests run under the headers that the live page is published with, and without any it does not have.
    headers: Object.fromEntries(everywhere.map(({ key, value }) => [key, value])),
    cors: false,
  },
});
