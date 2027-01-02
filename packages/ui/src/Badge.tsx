import type { ComponentProps } from 'react';
import { cva, cx } from 'styled-system/css';

const badge = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    paddingInline: '1.5',
    borderRadius: 'sm',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'border.default',
    bg: 'bg.subtle',
    textStyle: 'small',
    fontWeight: 'medium',
    whiteSpace: 'nowrap',
  },
  variants: {
    tone: {
      neutral: { color: 'fg.muted' },
      accent: { color: 'fg.accent' },
      on: { color: 'fg.on' },
      warning: { color: 'fg.warning' },
      danger: { color: 'fg.danger' },
      // Production is the one place amber fills a surface: it must stand out in every list.
      production: {
        bg: 'bg.production',
        borderColor: 'bg.production',
        color: 'fg.onProduction',
        // Forced colours drop the fill; a heavier edge keeps it apart from the other badges.
        _highContrast: { borderWidth: '2px' },
      },
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type BadgeProps = Omit<ComponentProps<'span'>, 'className'> & {
  tone?: 'neutral' | 'accent' | 'on' | 'warning' | 'danger' | 'production';
  className?: string;
};

/** A short, static label such as an environment or a flag type. Its text carries the meaning. */
export function Badge({ tone, className, ...props }: BadgeProps) {
  return <span {...props} className={cx(badge({ tone }), className)} />;
}
