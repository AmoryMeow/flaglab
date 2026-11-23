/**
 * Why `evaluate()` returned what it returned (ADR 0003). New reasons may be added in a minor version:
 * a caller that meets an unknown reason without a variant uses the default from its own code.
 */
export const FLAG_DISABLED = 'FLAG_DISABLED';
export const RULE_MATCH = 'RULE_MATCH';
export const NO_RULE_MATCH = 'NO_RULE_MATCH';
export const MISSING_BUCKETING_KEY = 'MISSING_BUCKETING_KEY';
export const FLAG_NOT_FOUND = 'FLAG_NOT_FOUND';
export const UNSUPPORTED_FLAG_FORMAT = 'UNSUPPORTED_FLAG_FORMAT';
export const UNSUPPORTED_FORMAT_VERSION = 'UNSUPPORTED_FORMAT_VERSION';
export const MALFORMED_FLAG = 'MALFORMED_FLAG';
