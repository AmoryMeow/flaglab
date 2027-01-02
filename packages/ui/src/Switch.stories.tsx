import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn } from 'storybook/test';
import { Switch } from './Switch.tsx';

const meta = {
  component: Switch,
  args: { children: 'Serve in production', onChange: fn() },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Off: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const control = canvas.getByRole('switch', { name: 'Serve in production' });

    await userEvent.tab();
    await expect(control).toHaveFocus();

    await userEvent.keyboard(' ');
    await expect(control).toBeChecked();
    await expect(args.onChange).toHaveBeenLastCalledWith(true);

    await userEvent.keyboard(' ');
    await expect(control).not.toBeChecked();

    // The label is part of the target.
    await userEvent.click(canvas.getByText('Serve in production'));
    await expect(control).toBeChecked();
  },
};

export const On: Story = { args: { defaultSelected: true } };

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('switch'));
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const DisabledOn: Story = { args: { isDisabled: true, defaultSelected: true } };
