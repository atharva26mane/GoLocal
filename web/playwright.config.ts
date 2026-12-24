import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e', timeout: 40000, workers: 2, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'Asia/Kolkata', locale: 'en-IN', hasTouch: true, isMobile: true, actionTimeout: 8000 },
  webServer: { command: 'npx vite preview --outDir ../android/app/src/main/assets/www --port 4173 --host 127.0.0.1', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
});
