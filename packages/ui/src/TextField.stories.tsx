import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';
import { TextField } from './TextField.tsx';

const meta = {
  component: TextField,
  args: { label: 'Flag key', onChange: fn() },
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { placeholder: 'new-checkout' },
  play: async ({ args, canvas, userEvent }) => {
    const input = canvas.getByRole('textbox', { name: 'Flag key' });

    await userEvent.tab();
    await expect(input).toHaveFocus();

    await userEvent.keyboard('new-checkout');
    await expect(input).toHaveValue('new-checkout');
    await expect(args.onChange).toHaveBeenLastCalledWith('new-checkout');
  },
};

export const WithDescription: Story = {
  args: {
    defaultValue: 'new-checkout',
    description: 'Lowercase letters, digits and dashes. It cannot change later.',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('textbox')).toHaveAccessibleDescription(
      'Lowercase letters, digits and dashes. It cannot change later.',
    );
  },
};

export const Invalid: Story = {
  args: {
    defaultValue: 'New Checkout',
    description: 'Lowercase letters, digits and dashes.',
    isInvalid: true,
    errorMessage: 'Use lowercase letters, digits and dashes only.',
  },
  play: async ({ canvas }) => {
    const input = canvas.getByRole('textbox');

    await expect(input).toBeInvalid();
    await expect(input).toHaveAccessibleDescription(
      expect.stringContaining('Use lowercase letters, digits and dashes only.'),
    );
  },
};

export const FailsValidation: Story = {
  args: {
    isRequired: true,
    validationBehavior: 'aria',
    validate: (value) => (value === '' ? 'Enter a key.' : null),
    errorMessage: ({ validationErrors }) => validationErrors.join(' '),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox'), 'x{Backspace}');
    await expect(canvas.getByText('Enter a key.')).toBeVisible();
  },
};

export const Disabled: Story = { args: { defaultValue: 'new-checkout', isDisabled: true } };

export const Narrow: Story = {
  args: { defaultValue: 'a-very-long-flag-key-that-does-not-fit-in-a-narrow-column' },
  decorators: [
    (Story) => (
      <div style={{ width: 320 }} data-testid="column">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const column = canvas.getByTestId('column');

    await expect(column.scrollWidth).toBeLessThanOrEqual(320);
  },
};
