import { useFlag } from '@flaglab/sdk-js/react';

export type CheckoutButton = 'classic' | 'express' | 'one-click';

const CHECKOUT_BUTTONS: readonly string[] = [
  'classic',
  'express',
  'one-click',
] satisfies CheckoutButton[];

// The defaults are what a customer sees when Flaglab cannot be reached: no promise of free
// shipping, and the usual checkout button.
export function useFreeShippingBanner(): boolean {
  return useFlag('free-shipping-banner', false);
}

export function useCheckoutButton(): CheckoutButton {
  const value = useFlag('checkout-button', 'classic');
  // A variant added in Flaglab before the store knows it falls back to the usual button.
  return isCheckoutButton(value) ? value : 'classic';
}

function isCheckoutButton(value: string): value is CheckoutButton {
  return CHECKOUT_BUTTONS.includes(value);
}
