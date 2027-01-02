import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { Button, type ButtonProps } from './Button.tsx';

const host = document.body.appendChild(document.createElement('div'));
const root = createRoot(host);

afterEach(async () => {
  // Off the button first: the next one renders in the same place, under a pointer that never entered it.
  await userEvent.unhover(page.getByRole('button'));
  flushSync(() => root.render(null));
});

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

async function backgroundOnHover(props: ButtonProps) {
  flushSync(() => root.render(<Button {...props}>Save</Button>));
  const button = page.getByRole('button').element();
  const idle = getComputedStyle(button).backgroundColor;

  await userEvent.hover(button);
  // React renders a pointerenter update at a lower priority, so give it two frames.
  await nextFrame();
  await nextFrame();
  return { idle, hovered: getComputedStyle(button).backgroundColor };
}

describe('Button under a real pointer', () => {
  it.each(['primary', 'secondary', 'danger'] as const)(
    'changes an enabled %s button’s background',
    async (variant) => {
      const { idle, hovered } = await backgroundOnHover({ variant });

      expect(hovered).not.toBe(idle);
    },
  );

  it.each(['primary', 'secondary', 'danger'] as const)(
    'keeps a disabled %s button as it is, so it does not look enabled',
    async (variant) => {
      const { idle, hovered } = await backgroundOnHover({ variant, isDisabled: true });

      expect(hovered).toBe(idle);
    },
  );
});
