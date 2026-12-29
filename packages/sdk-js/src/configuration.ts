import { parseEnvelope } from '@flaglab/contracts/envelope';
import { type EnvironmentConfig, FORMAT_VERSION } from '@flaglab/rules';

/**
 * The configuration a client evaluates flags with. Only the envelope is checked: the server
 * validates the full configuration, and `evaluate()` refuses a flag it cannot use.
 */
export class Configuration {
  private config: EnvironmentConfig | undefined;
  private revision = -1;
  private readonly warnedFormats = new Set<number>();

  get current(): EnvironmentConfig | undefined {
    return this.config;
  }

  /** Returns whether the input replaced the current configuration. */
  apply(input: unknown): boolean {
    const result = parseEnvelope(input);
    if (result.kind === 'newerFormat') {
      if (!this.warnedFormats.has(result.formatVersion)) {
        this.warnedFormats.add(result.formatVersion);
        console.warn(
          `Flaglab: ignored a configuration in format version ${String(result.formatVersion)}, ` +
            `newer than ${String(FORMAT_VERSION)}, the newest this SDK reads; update the SDK.`,
        );
      }
      return false;
    }
    if (result.kind === 'invalid' || result.envelope.revision === undefined) {
      console.error('Flaglab: ignored a configuration that is not valid.');
      return false;
    }
    if (result.envelope.revision <= this.revision) {
      return false;
    }
    this.config = result.envelope;
    this.revision = result.envelope.revision;
    return true;
  }
}
