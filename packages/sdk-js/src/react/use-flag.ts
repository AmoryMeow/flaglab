import type { Context } from '@flaglab/rules';
import {
  createContext,
  createElement,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useSyncExternalStore,
} from 'react';
import type { Client, FlagValue } from '#src/client.js';

const ClientContext = createContext<Client | undefined>(undefined);

export type FlaglabProviderProps = {
  /** A client from `createClient()`. The provider neither creates nor closes it. */
  readonly client: Client;
  readonly children?: ReactNode;
};

/** Makes a client available to `useFlag()` in the components below. */
export function FlaglabProvider({ client, children }: FlaglabProviderProps): ReactElement {
  // Context.Provider rather than <Context>, which React 18 does not render.
  return createElement(ClientContext.Provider, { value: client }, children);
}

/**
 * Returns the flag's value, or the default if the flag serves none of the default's type, and
 * re-renders the component when that value changes. A server render returns the default.
 */
export function useFlag(flagKey: string, defaultValue: boolean, context?: Context): boolean;
export function useFlag(flagKey: string, defaultValue: string, context?: Context): string;
export function useFlag(flagKey: string, defaultValue: FlagValue, context?: Context): FlagValue {
  const client = useContext(ClientContext);
  if (client === undefined) {
    throw new Error('useFlag() must be called in a component inside a FlaglabProvider.');
  }
  const subscribe = useCallback((onChange: () => void) => client.onChange(onChange), [client]);
  // The snapshot is a boolean or a string, so a change elsewhere returns an equal value and
  // React skips the render.
  // Both branches look alike, but each picks one overload of getValue().
  const read = (): FlagValue =>
    typeof defaultValue === 'string'
      ? client.getValue(flagKey, defaultValue, context)
      : client.getValue(flagKey, defaultValue, context);
  return useSyncExternalStore(subscribe, read, () => defaultValue);
}
