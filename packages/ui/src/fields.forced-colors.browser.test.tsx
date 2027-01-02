import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Button } from './Button.tsx';
import { Checkbox } from './Checkbox.tsx';
import { StatusDot } from './StatusDot.tsx';
import { Switch } from './Switch.tsx';

const host = document.body.appendChild(document.createElement('div'));
const root = createRoot(host);

afterEach(() => {
  flushSync(() => root.render(null));
});

function render(node: ReactNode) {
  flushSync(() => root.render(node));
}

// react-aria marks keyboard focus in a React update, so give it two frames.
async function focusNext() {
  await userEvent.tab();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

// The switch track or the checkbox box: react-aria puts the hidden <input> in a span before it.
function indicatorOf(label: string) {
  const element = [...host.querySelectorAll('label')]
    .find((candidate) => candidate.textContent === label)
    ?.querySelector(':scope > span:not(:has(input))');
  if (!element) throw new Error(`No indicator for ${label}`);
  return getComputedStyle(element);
}

describe('in forced colors', () => {
  it('tells an on switch from an off one', () => {
    render(
      <>
        <Switch>Off</Switch>
        <Switch defaultSelected>On</Switch>
      </>,
    );

    expect(indicatorOf('On').backgroundColor).not.toBe(indicatorOf('Off').backgroundColor);
  });

  it('tells a checked or indeterminate checkbox from an unchecked one', () => {
    render(
      <>
        <Checkbox>Unchecked</Checkbox>
        <Checkbox defaultSelected>Checked</Checkbox>
        <Checkbox isIndeterminate>Indeterminate</Checkbox>
      </>,
    );
    const unchecked = indicatorOf('Unchecked').backgroundColor;

    expect(indicatorOf('Checked').backgroundColor).not.toBe(unchecked);
    expect(indicatorOf('Indeterminate').backgroundColor).not.toBe(unchecked);
  });

  it('keeps every status shape visible against the page', () => {
    render(
      <>
        {(['on', 'off', 'warning', 'danger'] as const).map((status) => (
          <StatusDot key={status} status={status}>
            {status}
          </StatusDot>
        ))}
      </>,
    );
    const page = getComputedStyle(document.body).backgroundColor;
    const shapes = host.querySelectorAll('[aria-hidden="true"]');

    expect(shapes).toHaveLength(4);
    for (const shape of shapes) {
      const style = getComputedStyle(shape);
      const painted =
        style.backgroundColor !== page && style.backgroundColor !== 'rgba(0, 0, 0, 0)';
      // Preflight gives every element a solid border of width 0, so the width decides.
      const outlined = style.borderTopWidth !== '0px' && style.borderTopColor !== page;

      expect(painted || outlined).toBe(true);
    }
  });

  it('draws the focus ring in the system focus colour on the switch track and checkbox box', async () => {
    render(
      <>
        <Switch>Switch</Switch>
        <Checkbox>Checkbox</Checkbox>
      </>,
    );
    const probe = host.appendChild(document.createElement('span'));
    probe.style.color = 'Highlight';
    const highlight = getComputedStyle(probe).color;

    await focusNext();
    expect(indicatorOf('Switch').outlineColor).toBe(highlight);
    expect(indicatorOf('Switch').outlineStyle).toBe('solid');

    await focusNext();
    expect(indicatorOf('Checkbox').outlineColor).toBe(highlight);
  });

  it('greys out a disabled button', () => {
    render(
      <>
        <Button>Enabled</Button>
        <Button isDisabled>Disabled</Button>
      </>,
    );
    const [enabled, disabled] = [...host.querySelectorAll('button')].map(
      (button) => getComputedStyle(button).color,
    );

    expect(disabled).not.toBe(enabled);
  });
});
