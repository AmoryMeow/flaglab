import { createClient } from '@flaglab/sdk-js';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { readConfig } from './config.js';
import { NotConnected } from './NotConnected.js';
import { Shop } from './Shop.js';
import { DEMO_USERS } from './users.js';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('index.html has no #root element.');
}

const config = readConfig(import.meta.env);

createRoot(root).render(
  <StrictMode>
    {config.connected ? (
      <Shop
        client={createClient({
          key: config.key,
          baseUrl: config.url,
          context: DEMO_USERS[0].context,
        })}
      />
    ) : (
      <NotConnected problems={config.problems} />
    )}
  </StrictMode>,
);
