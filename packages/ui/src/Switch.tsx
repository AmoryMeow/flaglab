import type { ComponentProps, ReactNode } from 'react';
import { Switch as AriaSwitch } from 'react-aria-components';
import { css, cx } from 'styled-system/css';

const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  minHeight: 'target',
  textStyle: 'body',
  color: 'fg.default',
  cursor: 'pointer',
  _disabled: { color: 'fg.disabled', cursor: 'not-allowed' },
});

const track = css({
  flexShrink: '0',
  display: 'flex',
  alignItems: 'center',
  width: '9',
  height: '5',
  padding: '0.5',
  borderRadius: 'full',
  borderWidth: '1px',
  borderStyle: 'solid',
  // Transparent, not none: forced colours paint it, so the track keeps an edge there.
  borderColor: 'transparent',
  bg: 'status.off',
  transition: 'colors',
  '[data-selected]:not([data-disabled]) > &': { bg: 'status.on' },
  '[data-disabled] > &': { bg: 'bg.hover', borderColor: 'border.default' },
  _highContrast: {
    forcedColorAdjust: 'none',
    bg: '[Canvas]',
    borderColor: '[CanvasText]',
    '[data-selected]:not([data-disabled]) > &': { bg: '[Highlight]', borderColor: '[Highlight]' },
    '[data-disabled] > &': { bg: '[Canvas]', borderColor: '[GrayText]' },
  },
});

const thumb = css({
  width: '3.5',
  height: '3.5',
  borderRadius: 'full',
  bg: 'bg.surface',
  boxShadow: 'raised',
  transition: 'transform',
  '[data-selected] > * > &': { transform: 'translateX(1rem)' },
  _highContrast: {
    bg: '[CanvasText]',
    '[data-selected]:not([data-disabled]) > * > &': { bg: '[HighlightText]' },
    '[data-disabled] > * > &': { bg: '[GrayText]' },
  },
});

export type SwitchProps = Omit<ComponentProps<typeof AriaSwitch>, 'className' | 'children'> & {
  /** The visible label. */
  children: ReactNode;
  className?: string;
};

/** An on/off switch with its label: toggles by click on either, and by Space. */
export function Switch({ children, className, ...props }: SwitchProps) {
  return (
    <AriaSwitch {...props} className={cx(root, className)}>
      <span className={track} data-focus-ring="">
        <span className={thumb} />
      </span>
      {children}
    </AriaSwitch>
  );
}
