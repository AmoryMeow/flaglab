import type { Context } from '@flaglab/sdk-js';

export type DemoUser = {
  readonly name: string;
  readonly context: Context;
};

// The seed targets these attributes: only Anna's country gets the free-shipping banner, and only
// Ben's plan gets the express checkout button. Chloé gets what the rollout gives her user ID.
export const DEMO_USERS: readonly [DemoUser, ...DemoUser[]] = [
  { name: 'Anna', context: { userId: 'user-anna', country: 'DE', plan: 'free' } },
  { name: 'Ben', context: { userId: 'user-ben', country: 'US', plan: 'pro' } },
  { name: 'Chloé', context: { userId: 'user-chloe', country: 'FR', plan: 'free' } },
];
