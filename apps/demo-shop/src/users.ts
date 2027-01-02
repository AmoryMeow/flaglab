import type { Context } from '@flaglab/sdk-js';

export type DemoUser = {
  readonly name: string;
  readonly context: Context;
};

// Each user differs in the attributes a targeting rule is likely to use.
export const DEMO_USERS: readonly [DemoUser, ...DemoUser[]] = [
  { name: 'Anna', context: { userId: 'user-anna', country: 'DE', plan: 'free' } },
  { name: 'Ben', context: { userId: 'user-ben', country: 'US', plan: 'pro' } },
  { name: 'Chloé', context: { userId: 'user-chloe', country: 'FR', plan: 'free' } },
];
