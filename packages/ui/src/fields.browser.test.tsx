import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Badge } from './Badge.tsx';
import { Checkbox } from './Checkbox.tsx';
import { StatusDot } from './StatusDot.tsx';
import { Switch } from './Switch.tsx';
import { TextField } from './TextField.tsx';

const host = document.body.appendChild(document.createElement('div'));
const root = createRoot(host);

afterEach(async () => {
  // Off the control first: the next one renders in the same place, under a pointer that never entered it.
  await userEvent.unhover(host);
  flushSync(() => root.render(null));
});

function render(node: ReactNode) {
  flushSync(() => root.render(node));
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

function element(selector: string) {
  const found = host.querySelector(selector);
  if (!found) throw new Error(`No ${selector}`);
  return found;
}

async function borderOnHover(target: Element, part: Element) {
  const idle = getComputedStyle(part).borderTopColor;
  await userEvent.hover(target);
  // React renders a pointerenter update at a lower priority, so give it two frames.
  await nextFrame();
  await nextFrame();
  return { idle, hovered: getComputedStyle(part).borderTopColor };
}

describe('invalid controls under a real pointer', () => {
  it('keep the error border of a text field', async () => {
    render(<TextField label="Key" isInvalid errorMessage="Wrong" />);
    const input = element('input');

    const { idle, hovered } = await borderOnHover(input, input);

    expect(hovered).toBe(idle);
  });

  it('keep the error border of a checkbox', async () => {
    render(<Checkbox isInvalid>Agree</Checkbox>);
    const box = element('[data-focus-ring]');

    const { idle, hovered } = await borderOnHover(element('label'), box);

    expect(hovered).toBe(idle);
  });

  it('still darken a valid checkbox, so the test above is not empty', async () => {
    render(<Checkbox>Agree</Checkbox>);
    const box = element('[data-focus-ring]');

    const { idle, hovered } = await borderOnHover(element('label'), box);

    expect(hovered).not.toBe(idle);
  });
});

describe('an invalid checked checkbox', () => {
  it('differs from a valid checked one in more than colour', () => {
    render(
      <>
        <Checkbox defaultSelected>Valid</Checkbox>
        <Checkbox defaultSelected isInvalid>
          Invalid
        </Checkbox>
      </>,
    );
    const [valid, invalid] = [...host.querySelectorAll('[data-focus-ring]')].map(
      (box) => getComputedStyle(box).borderTopWidth,
    );

    expect(invalid).not.toBe(valid);
  });
});

describe('every component', () => {
  it.each([
    [
      'Switch',
      <Switch className="app-extra" id="target" key="s">
        Label
      </Switch>,
    ],
    [
      'Checkbox',
      <Checkbox className="app-extra" id="target" key="c">
        Label
      </Checkbox>,
    ],
    ['TextField', <TextField className="app-extra" id="target" label="Label" key="t" />],
    [
      'Badge',
      <Badge className="app-extra" id="target" key="b">
        Label
      </Badge>,
    ],
    [
      'StatusDot',
      <StatusDot className="app-extra" id="target" status="on" key="d">
        Label
      </StatusDot>,
    ],
  ])('%s adds className to its own classes and forwards other props', (_name, node) => {
    render(node);

    const target = element('.app-extra');

    expect(target.classList.length).toBeGreaterThan(1);
    expect(host.querySelector('#target')).not.toBeNull();
  });
});
