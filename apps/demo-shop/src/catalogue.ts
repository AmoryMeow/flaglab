export type Product = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** In cents, so sums stay exact. */
  readonly price: number;
};

export const PRODUCTS: readonly Product[] = [
  {
    id: 'mug',
    name: 'Enamel mug',
    description: 'Keeps coffee warm on a long deploy.',
    price: 1400,
  },
  {
    id: 'notebook',
    name: 'Dotted notebook',
    description: 'For rollout plans that do not fit in a ticket.',
    price: 900,
  },
  {
    id: 'tote',
    name: 'Canvas tote',
    description: 'Carries a laptop and a spare charger.',
    price: 2200,
  },
  {
    id: 'stickers',
    name: 'Sticker pack',
    description: 'Twelve flags for a lid that needs them.',
    price: 500,
  },
];

const priceFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' });

export function formatPrice(cents: number): string {
  return priceFormat.format(cents / 100);
}
