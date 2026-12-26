import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // Capacitor serves the app from the root of its own origin.
  base: '/',
  test: { include: ['tests/**/*.test.ts'] },
});
