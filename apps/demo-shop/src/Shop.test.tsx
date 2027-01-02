import type { Context, FlagValue } from '@flaglab/sdk-js';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeClient } from './fake-client.test-data.js';
import { NotConnected } from './NotConnected.js';
import { Shop } from './Shop.js';
import { DEMO_USERS } from './users.js';

// Targeting a demo would set up: the banner for Germany, the express button for the pro plan.
function targeted(context: Context): Record<string, FlagValue> {
  return {
    'free-shipping-banner': context['country'] === 'DE',
    'checkout-button': context['plan'] === 'pro' ? 'express' : 'one-click',
  };
}

const BANNER = 'Free shipping on every order this week.';

async function axeViolations(container: HTMLElement): Promise<string[]> {
  // jsdom lays nothing out, so axe cannot measure colour contrast here.
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map(({ id, help }) => `${id}: ${help}`);
}

function goTo(hash: string): void {
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

function addToCart(name: string): void {
  fireEvent.click(screen.getByRole('button', { name: `Add ${name} to cart` }));
}

beforeEach(() => {
  window.location.hash = '';
});

afterEach(() => {
  cleanup();
});

describe('product list', () => {
  it('shows the free-shipping banner when the flag is on', () => {
    render(<Shop client={new FakeClient(targeted, DEMO_USERS[0].context)} />);

    expect(screen.getByRole('status')).toHaveProperty('textContent', BANNER);
  });

  it('hides the banner when the flag is off', () => {
    render(<Shop client={new FakeClient(() => ({ 'free-shipping-banner': false }))} />);

    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('hides the banner before the first configuration', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);

    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('shows a new value without a reload', () => {
    const client = new FakeClient(() => ({ 'free-shipping-banner': false }));
    render(<Shop client={client} />);

    act(() => {
      client.publish(() => ({ 'free-shipping-banner': true }));
    });

    expect(screen.getByText(BANNER)).toBeDefined();
  });

  it('counts what is in the cart', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);

    addToCart('Enamel mug');
    addToCart('Enamel mug');

    expect(screen.getByText('In cart: 2')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Cart (2)' })).toBeDefined();
  });

  it('passes the accessibility checks', async () => {
    const { container } = render(<Shop client={new FakeClient(targeted, DEMO_USERS[0].context)} />);

    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('checkout', () => {
  it.each([
    ['classic', 'Place order'],
    ['express', 'Express checkout'],
    ['one-click', 'Buy in one click'],
    ['a variant the store does not know', 'Place order'],
  ])('labels the button for the %s variant', (variant, label) => {
    render(<Shop client={new FakeClient(() => ({ 'checkout-button': variant }))} />);
    addToCart('Canvas tote');

    goTo('#/checkout');

    expect(screen.getByRole('button', { name: label })).toBeDefined();
  });

  it('uses the classic button before the first configuration', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);
    addToCart('Canvas tote');

    goTo('#/checkout');

    expect(screen.getByRole('button', { name: 'Place order' })).toBeDefined();
  });

  it('lists the cart with its total and empties it once the order is placed', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);
    addToCart('Canvas tote');
    addToCart('Sticker pack');
    addToCart('Sticker pack');
    goTo('#/checkout');

    expect(screen.getByText('Total: €32.00')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    expect(screen.getByRole('status').textContent).toContain('Order placed');
    expect(screen.getByText(/Your cart is empty/)).toBeDefined();
  });

  it('says when the cart is empty', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);

    goTo('#/checkout');

    expect(screen.getByText(/Your cart is empty/)).toBeDefined();
    expect(screen.getByRole('link', { name: 'Cart (0)' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('passes the accessibility checks', async () => {
    const { container } = render(<Shop client={new FakeClient(targeted)} />);
    addToCart('Canvas tote');
    goTo('#/checkout');

    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('user switcher', () => {
  it('sets the new user on the same client, and the flags follow', () => {
    const client = new FakeClient(targeted, DEMO_USERS[0].context);
    render(<Shop client={client} />);
    addToCart('Canvas tote');
    const switcher = screen.getByLabelText('Signed in as');

    fireEvent.change(switcher, { target: { value: 'Ben' } });

    expect(switcher).toHaveProperty('value', 'Ben');
    expect(client.contexts).toEqual([{ userId: 'user-ben', country: 'US', plan: 'pro' }]);
    expect(screen.queryByText(BANNER)).toBeNull();
    goTo('#/checkout');
    expect(screen.getByRole('button', { name: 'Express checkout' })).toBeDefined();
  });

  it('lists every demo user with the attributes the rules look at', () => {
    render(<Shop client={new FakeClient(() => ({}))} />);

    expect(screen.getAllByRole('option').map(({ textContent }) => textContent)).toEqual([
      'Anna (DE, free)',
      'Ben (US, pro)',
      'Chloé (FR, free)',
    ]);
  });

  it('ignores a value that is not a demo user', () => {
    const client = new FakeClient(() => ({}));
    render(<Shop client={client} />);

    fireEvent.change(screen.getByLabelText('Signed in as'), { target: { value: 'Mallory' } });

    expect(client.contexts).toEqual([]);
  });
});

describe('not connected', () => {
  it('lists what is missing and passes the accessibility checks', async () => {
    const { container } = render(<NotConnected problems={['VITE_FLAGLAB_URL is not set.']} />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'The demo shop is not connected to Flaglab',
    );
    expect(screen.getByRole('listitem').textContent).toBe('VITE_FLAGLAB_URL is not set.');
    expect(await axeViolations(container)).toEqual([]);
  });
});
