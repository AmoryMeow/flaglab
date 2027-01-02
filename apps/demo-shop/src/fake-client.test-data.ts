import type { Client, Context, FlagValue } from '@flaglab/sdk-js';

type Values = (context: Context) => Readonly<Record<string, FlagValue>>;

/** A client that serves values computed from its context, so tests need no server. */
export class FakeClient implements Client {
  readonly contexts: Context[] = [];
  private readonly listeners = new Set<() => void>();

  private values: Values;
  private context: Context;

  constructor(values: Values, context: Context = {}) {
    this.values = values;
    this.context = context;
  }

  ready(): Promise<void> {
    return Promise.resolve();
  }

  getValue(flagKey: string, defaultValue: boolean, context?: Context): boolean;
  getValue(flagKey: string, defaultValue: string, context?: Context): string;
  getValue(flagKey: string, defaultValue: FlagValue, context?: Context): FlagValue {
    const value = this.values(context ?? this.context)[flagKey];
    return value !== undefined && typeof value === typeof defaultValue ? value : defaultValue;
  }

  getDetails(): never {
    throw new Error('The store does not read details.');
  }

  setContext(context: Context): void {
    this.contexts.push(context);
    this.context = context;
    this.notify();
  }

  /** Stands in for a new configuration arriving over the stream. */
  publish(values: Values): void {
    this.values = values;
    this.notify();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
