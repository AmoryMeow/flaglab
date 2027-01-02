export type ShopConfig =
  | { readonly connected: true; readonly key: string; readonly url: string }
  | { readonly connected: false; readonly problems: readonly string[] };

const CLIENT_KEY_PREFIX = 'flaglab_client_';

/** Reads the connection from the build's environment without ever echoing a value back. */
export function readConfig(env: Readonly<Record<string, unknown>>): ShopConfig {
  const key = env['VITE_FLAGLAB_CLIENT_KEY'];
  const url = env['VITE_FLAGLAB_URL'];
  const problems: string[] = [];

  if (typeof url !== 'string' || url === '') {
    problems.push('VITE_FLAGLAB_URL is not set.');
  } else if (!isHttpUrl(url)) {
    problems.push('VITE_FLAGLAB_URL is not an http or https URL.');
  }
  if (typeof key !== 'string' || key === '') {
    problems.push('VITE_FLAGLAB_CLIENT_KEY is not set.');
  } else if (!key.startsWith(CLIENT_KEY_PREFIX)) {
    // A server key would already be in the bundle by now; refusing it keeps it out of requests.
    problems.push(
      `VITE_FLAGLAB_CLIENT_KEY is not a client key: it must start with ${CLIENT_KEY_PREFIX}.`,
    );
  }

  if (problems.length > 0 || typeof key !== 'string' || typeof url !== 'string') {
    return { connected: false, problems };
  }
  return { connected: true, key, url };
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}
