import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e', timeout: 60_000, expect: { timeout: 15_000 }, fullyParallel: true, workers: 3, reporter: 'list',
  use: {
    baseURL: 'http://localhost:4199', trace: 'off', viewport: { width: 900, height: 640 },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: { command: 'npm run build && npx vite preview --port 4199 --strictPort', port: 4199, reuseExistingServer: true, timeout: 90_000 },
});
