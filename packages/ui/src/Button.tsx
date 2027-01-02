import type { ComponentProps } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { cva, cx } from 'styled-system/css';

const button = cva({
  base: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '2',
    minWidth: 'target',
    borderRadius: 'control',
    borderWidth: '1px',
    borderStyle: 'solid',
    // Transparent, not none: forced colours paint it, so the button keeps an edge there.
    borderColor: 'transparent',
    textStyle: 'label',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    transition: 'colors',
    _disabled: {
      bg: 'bg.subtle',
      color: 'fg.disabled',
      borderColor: 'border.default',
      cursor: 'not-allowed',
    },
    _highContrast: {
      _disabled: { color: '[GrayText]', borderColor: '[GrayText]' },
    },
  },
  variants: {
    // Hover by react-aria's attribute, not :hover: it is never set on a disabled button.
    variant: {
      primary: {
        bg: 'bg.accent',
        color: 'fg.onAccent',
        '&[data-hovered]': { bg: 'bg.accentHover' },
        _pressed: { bg: 'bg.accentHover' },
      },
      secondary: {
        bg: 'bg.surface',
        color: 'fg.default',
        borderColor: 'border.control',
        '&[data-hovered]': { bg: 'bg.hover' },
        _pressed: { bg: 'bg.hover' },
      },
      danger: {
        bg: 'bg.danger',
        color: 'fg.onDanger',
        '&[data-hovered]': { bg: 'bg.dangerHover' },
        _pressed: { bg: 'bg.dangerHover' },
      },
    },
    size: {
      md: { minHeight: 'control', paddingInline: '3' },
      sm: { minHeight: 'target', paddingInline: '2', textStyle: 'small' },
    },
  },
  defaultVariants: { variant: 'secondary', size: 'md' },
});

// Plain values, not Panda's responsive objects: styles are extracted at build time.
export type ButtonProps = Omit<ComponentProps<typeof AriaButton>, 'className'> & {
  variant?: 'primary' | 'secondary' | 'danger';
  size?: 'md' | 'sm';
  className?: string;
};

/** A react-aria button: presses by mouse, touch, Enter and Space. */
export function Button({ variant, size, className, ...props }: ButtonProps) {
  return <AriaButton {...props} className={cx(button({ variant, size }), className)} />;
}
