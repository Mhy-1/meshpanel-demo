import { defineConfig } from '@playwright/test';

const port = Number(process.env.MESHPANEL_TEST_PORT ?? '53515');
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  workers: 2,
  use: { baseURL, contextOptions: { reducedMotion: 'reduce' } },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
