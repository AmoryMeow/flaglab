import type { ComponentProps, ReactNode } from 'react';
import { Checkbox as AriaCheckbox } from 'react-aria-components';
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

const box = css({
  flexShrink: '0',
  display: 'grid',
  placeItems: 'center',
  width: '4',
  height: '4',
  borderRadius: 'sm',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.control',
  bg: 'bg.surface',
  color: 'fg.onAccent',
  transition: 'colors',
  '[data-hovered]:not([data-disabled]):not([data-invalid]) > &': { borderColor: 'fg.default' },
  '[data-selected]:not([data-disabled]) > &, [data-indeterminate]:not([data-disabled]) > &': {
    bg: 'bg.accent',
    borderColor: 'bg.accent',
  },
  // A thicker edge as well as red, so an invalid box is told apart without colour, checked or not.
  '[data-invalid] > &': { borderWidth: '2px' },
  // Doubled to outrank the checked border.
  '[data-invalid][data-invalid]:not([data-disabled]) > &': { borderColor: 'fg.danger' },
  '[data-disabled] > &': { bg: 'bg.subtle', borderColor: 'border.default', color: 'fg.disabled' },
  _highContrast: {
    forcedColorAdjust: 'none',
    bg: '[Canvas]',
    borderColor: '[CanvasText]',
    color: '[HighlightText]',
    '[data-selected]:not([data-disabled]) > &, [data-indeterminate]:not([data-disabled]) > &': {
      bg: '[Highlight]',
      borderColor: '[Highlight]',
    },
    '[data-invalid][data-invalid] > &': { borderColor: '[CanvasText]' },
    '[data-disabled] > &': { bg: '[Canvas]', borderColor: '[GrayText]', color: '[GrayText]' },
  },
});

const mark = css({ width: '3', height: '3' });

export type CheckboxProps = Omit<ComponentProps<typeof AriaCheckbox>, 'className' | 'children'> & {
  /** The visible label. */
  children: ReactNode;
  className?: string;
};

/** A checkbox with its label: toggles by click on either, and by Space. It can be indeterminate. */
export function Checkbox({ children, className, ...props }: CheckboxProps) {
  return (
    <AriaCheckbox {...props} className={cx(root, className)}>
      {({ isSelected, isIndeterminate }) => (
        <>
          <span className={box} data-focus-ring="">
            {(isSelected || isIndeterminate) && (
              <svg className={mark} viewBox="0 0 12 12" aria-hidden="true">
                <path
                  d={isIndeterminate ? 'M2.5 6h7' : 'M2.5 6.5l2.5 2.5 4.5-5.5'}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
          {children}
        </>
      )}
    </AriaCheckbox>
  );
}
