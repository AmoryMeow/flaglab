import type { EnvironmentState, FlagDefinition } from '#src/flag.js';

export type FlagConfig = FlagDefinition &
  EnvironmentState & {
    readonly minFormatVersion: number;
  };
export type UnsupportedFlagConfig = { readonly minFormatVersion: number };
export type EnvironmentConfig = {
  readonly formatVersion: number;
  readonly flags: Readonly<Record<string, FlagConfig | UnsupportedFlagConfig>>;
};
