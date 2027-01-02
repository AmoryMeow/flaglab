import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { StatusDot } from './StatusDot.tsx';

const meta = {
  component: StatusDot,
  args: { status: 'on', children: 'On' },
} satisfies Meta<typeof StatusDot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const On: Story = {
  play: async ({ canvasElement }) => {
    // Only the words reach a screen reader; the shape is decoration.
    const shape = canvasElement.querySelector('[aria-hidden="true"]');

    await expect(shape).not.toBeNull();
    await expect(canvasElement).toHaveTextContent('On');
  },
};
export const Off: Story = { args: { status: 'off', children: 'Off' } };
export const Warning: Story = { args: { status: 'warning', children: 'Stale' } };
export const Danger: Story = { args: { status: 'danger', children: 'Killed' } };
