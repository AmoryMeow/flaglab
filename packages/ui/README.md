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

## Components

```tsx
import { Button } from '@flaglab/ui';

<Button variant="primary" onPress={save}>
  {t('flags.save')}
</Button>;
```

`Button`, `Switch`, `Checkbox` and `TextField` (label, description and error message) are controls; `Badge` is a static label with a tone, and `StatusDot` shows a status as a shape and a text label, never by colour alone.

Components are built on [react-aria-components](https://react-spectrum.adobe.com/react-aria/) and take its props. Each also takes `className`, added after its own classes. They hold no text of their own: the app passes translated labels.

Every control draws the same focus ring from the preset, for native `:focus-visible` and for react-aria's `data-focus-visible`. When the focus sits on a label, as in Switch and Checkbox, the component marks the part that shows the ring with `data-focus-ring`, and the preset moves the ring there. With reduced motion requested, the preset turns transitions and animations off.

## Themes

The theme is `data-theme="light"` or `data-theme="dark"` on `<html>`; without the attribute it is light. The attribute sits on `<html>` so that dialogs and popovers, which render into `<body>`, get the theme too. The preset sets `color-scheme` to match, so native controls and scrollbars follow.

## Colours

Components use semantic colours (`fg.muted`, `bg.surface`, `border.focus`, `status.on`, …), never the palette directly. `src/preset/semantic-colors.ts` lists each with its value per theme and the foreground and surface pairs components may combine. A unit test checks every pair in both themes against WCAG 2.2 AA: 4.5:1 for text, 3:1 for control boundaries, focus rings, status dots and selected indicators.

## Develop

```sh
npm run codegen -w @flaglab/ui        # write styled-system after a change to the preset
npm run storybook -w @flaglab/ui      # stories at http://localhost:6006, with a theme switch
npm test -w @flaglab/ui               # unit tests, no browser
npm run test:browser -w @flaglab/ui   # every story in Chromium, once per theme
```

`test:browser` renders each story in light and in dark, runs its play function and fails on any axe violation, colour contrast included. It also holds the components to 80% line and branch coverage. Play functions send synthetic events, which CSS `:hover` ignores; what needs a real pointer goes in a `*.browser.test.tsx` file, run in the same Chromium. `*.forced-colors.browser.test.tsx` files run with forced colours on, as in Windows High Contrast, and check that state stays visible. It needs Chromium: `npx playwright install chromium`. Storybook's telemetry and crash reports are off.
