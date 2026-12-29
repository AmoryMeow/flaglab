import type { Reason as EvaluationReason } from '@flaglab/rules';

/** The client has not applied a configuration yet, so every read returns the default. */
export const NO_CONFIGURATION = 'NO_CONFIGURATION';
/** The flag served a value of another type than the default, which is returned instead. */
export const TYPE_MISMATCH = 'TYPE_MISMATCH';

export type Reason = EvaluationReason | typeof NO_CONFIGURATION | typeof TYPE_MISMATCH;
