export type BucketingKey = 'userId' | 'accountId' | 'deviceId';

export type Split = {
  readonly variant: string;
  /** Basis points: 10000 is 100%. */
  readonly weight: number;
};

export type FixedOutcome = {
  readonly kind: 'variant';
  readonly variant: string;
};

export type RolloutOutcome = {
  readonly kind: 'rollout';
  readonly bucketingKey: BucketingKey;
  /** Replaces the flag salt for this rollout; reserved for experiments. */
  readonly salt?: string;
  /** The order defines the bucket ranges: reordering moves subjects between variants. */
  readonly splits: readonly Split[];
};

export type Outcome = FixedOutcome | RolloutOutcome;
