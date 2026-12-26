import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const env = { VITE_SUPABASE_URL: process.env.API_URL!, VITE_SUPABASE_ANON_KEY: process.env.ANON_KEY!, VITE_PUBLIC_URL: 'http://localhost:4174' };

export default defineConfig({
  ...base,
  testMatch: 'cloud.spec.ts',
  use: { ...base.use, baseURL: 'http://localhost:4174' },
  webServer: {
    command: 'npx vite build --outDir dist-cloud-test && npx vite preview --outDir dist-cloud-test --port 4174',
    url: 'http://localhost:4174',
    env,
    reuseExistingServer: false,
  },
});
