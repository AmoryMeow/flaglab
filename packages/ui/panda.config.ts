import { defineConfig } from '@pandacss/dev';
import { flaglabPreset } from './src/preset/index.ts';

// The config an app would write, here for ui's own stories and tests.
export default defineConfig({
  presets: [flaglabPreset],
  preflight: true,
  include: ['./src/**/*.{ts,tsx}'],
  exclude: ['./src/**/*.test.{ts,tsx}', './src/preset/**'],
  outdir: 'styled-system',
  importMap: 'styled-system',
  strictTokens: true,
  validation: 'error',
});
