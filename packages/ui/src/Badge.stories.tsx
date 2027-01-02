import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from './Badge.tsx';

const meta = {
  component: Badge,
  args: { children: 'boolean' },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutral: Story = {};
export const Accent: Story = { args: { tone: 'accent', children: 'experiment' } };
export const On: Story = { args: { tone: 'on', children: 'serving' } };
export const Warning: Story = { args: { tone: 'warning', children: 'stale' } };
export const Danger: Story = { args: { tone: 'danger', children: 'killed' } };
export const Production: Story = { args: { tone: 'production', children: 'production' } };
