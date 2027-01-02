import type { ComponentProps, ReactNode } from 'react';
import { css, cva, cx } from 'styled-system/css';

const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  textStyle: 'body',
  color: 'fg.default',
});

// A shape per status, so it does not rest on colour; the label says it in words.
const dot = cva({
  base: {
    flexShrink: '0',
    width: '2.5',
    height: '2.5',
    // Forced colours would blank the fill; paint the shapes in the text colour instead.
    forcedColorAdjust: 'none',
  },
  variants: {
    status: {
      on: { borderRadius: 'full', bg: 'status.on', _highContrast: { bg: '[CanvasText]' } },
      off: {
        borderRadius: 'full',
        borderWidth: '2px',
        borderStyle: 'solid',
        borderColor: 'status.off',
        _highContrast: { borderColor: '[CanvasText]' },
      },
      warning: {
        bg: 'status.warning',
        clipPath: 'polygon(50% 0, 100% 100%, 0 100%)',
        _highContrast: { bg: '[CanvasText]' },
      },
      danger: {
        bg: 'status.danger',
        transform: 'rotate(45deg) scale(0.85)',
        _highContrast: { bg: '[CanvasText]' },
      },
    },
  },
});

export type StatusDotProps = Omit<ComponentProps<'span'>, 'className' | 'children'> & {
  status: 'on' | 'off' | 'warning' | 'danger';
  /** The status in words, always shown next to the shape. */
  children: ReactNode;
  className?: string;
};

/** A status as a shape and a text label: on, off, warning or danger. */
export function StatusDot({ status, children, className, ...props }: StatusDotProps) {
  return (
    <span {...props} className={cx(root, className)}>
      <span className={dot({ status })} aria-hidden="true" />
      {children}
    </span>
  );
}
