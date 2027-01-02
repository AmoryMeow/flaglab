# @flaglab/ui

Design tokens and accessible base components for the Flaglab admin. Styles use [Panda CSS](https://panda-css.com); `ui` ships a Panda preset and its sources, and no CSS.

## Use it in an app

An app generates its own `styled-system` with the preset and includes the `ui` sources, so one stylesheet holds the styles of the app and of the `ui` components it uses:

```ts
// panda.config.ts
import { defineConfig } from '@pandacss/dev';
import { flaglabPreset } from '@flaglab/ui/preset';

export default defineConfig({
  presets: [flaglabPreset],
  preflight: true,
  include: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
  exclude: ['../../packages/ui/src/**/*.{test,stories}.{ts,tsx}'],
  outdir: 'styled-system',
  importMap: 'styled-system',
});
```

`ui` imports the style functions from `styled-system/*`. Map that path to the app's output in `tsconfig.json` (`"paths": { "styled-system/*": ["./styled-system/*"] }`) and in Vite (`resolve.alias`). Run `panda codegen` before type-checking; the output is ignored by git.

The preset includes `@pandacss/preset-base` and `@pandacss/preset-panda`, so the app lists no other preset.

## Themes

The theme is `data-theme="light"` or `data-theme="dark"` on `<html>`; without the attribute it is light. The attribute sits on `<html>` so that dialogs and popovers, which render into `<body>`, get the theme too. The preset sets `color-scheme` to match, so native controls and scrollbars follow.

## Colours

Components use semantic colours (`fg.muted`, `bg.surface`, `border.focus`, `status.on`, …), never the palette directly. `src/preset/semantic-colors.ts` lists each with its value per theme and the foreground and surface pairs components may combine. A unit test checks every pair in both themes against WCAG 2.2 AA: 4.5:1 for text, 3:1 for control boundaries, focus rings, status dots and selected indicators.

## Develop

```sh
npm run codegen -w @flaglab/ui   # write styled-system after a change to the preset
npm test -w @flaglab/ui          # unit tests, no browser
```
