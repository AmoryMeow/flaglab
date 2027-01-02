import type { ComponentProps, ReactNode } from 'react';
import {
  TextField as AriaTextField,
  FieldError,
  Input,
  Label,
  Text,
  type ValidationResult,
} from 'react-aria-components';
import { css, cx } from 'styled-system/css';

const root = css({ display: 'flex', flexDirection: 'column', gap: '1', minWidth: '0' });

const label = css({ textStyle: 'label', color: 'fg.default' });

const input = css({
  minHeight: 'control',
  width: 'full',
  minWidth: '0',
  paddingInline: '2.5',
  borderRadius: 'control',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.control',
  bg: 'bg.surface',
  color: 'fg.default',
  textStyle: 'body',
  transition: 'colors',
  _placeholder: { color: 'fg.muted' },
  '&[data-hovered]:not([data-disabled]):not([data-invalid])': { borderColor: 'fg.default' },
  _invalid: { borderColor: 'fg.danger' },
  _disabled: { bg: 'bg.subtle', color: 'fg.disabled', borderColor: 'border.default' },
  _highContrast: { _disabled: { borderColor: '[GrayText]', color: '[GrayText]' } },
});

const description = css({ textStyle: 'small', color: 'fg.muted' });

const error = css({ textStyle: 'small', color: 'fg.danger' });

export type TextFieldProps = Omit<
  ComponentProps<typeof AriaTextField>,
  'className' | 'children'
> & {
  label: ReactNode;
  description?: ReactNode;
  /** Shown when the field is invalid: set `isInvalid`, or let `validate` or a constraint fail. */
  errorMessage?: ReactNode | ((validation: ValidationResult) => ReactNode);
  placeholder?: string;
  className?: string;
};

/** A labelled text input with an optional description and an error message. */
export function TextField({
  label: labelText,
  description: descriptionText,
  errorMessage,
  placeholder,
  className,
  ...props
}: TextFieldProps) {
  return (
    <AriaTextField {...props} className={cx(root, className)}>
      <Label className={label}>{labelText}</Label>
      <Input className={input} {...(placeholder === undefined ? {} : { placeholder })} />
      {descriptionText !== undefined && (
        <Text slot="description" className={description}>
          {descriptionText}
        </Text>
      )}
      <FieldError className={error}>{errorMessage}</FieldError>
    </AriaTextField>
  );
}
