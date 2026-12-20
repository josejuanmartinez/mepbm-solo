/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // Tests keep their own cache: the dev server's lock file in node_modules/.vite made every
  // suite fail ("Cannot read properties of undefined (reading 'config')") while `npm run dev` ran.
  cacheDir: process.env.VITEST ? 'node_modules/.vite-test' : 'node_modules/.vite',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
