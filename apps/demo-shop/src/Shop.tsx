import type { Client } from '@flaglab/sdk-js';
import { FlaglabProvider } from '@flaglab/sdk-js/react';
import { useState } from 'react';
import { Checkout } from './Checkout.js';
import { PAGE_HREF, usePage } from './page.js';
import { ProductList } from './ProductList.js';
import { DEMO_USERS, type DemoUser } from './users.js';
import { UserSwitcher } from './UserSwitcher.js';

export type ShopProps = {
  readonly client: Client;
  /** The user whose context the client was created with. */
  readonly initialUser?: DemoUser;
};

export function Shop({ client, initialUser = DEMO_USERS[0] }: ShopProps) {
  const page = usePage();
  const [user, setUser] = useState(initialUser);
  const [cart, setCart] = useState<readonly string[]>([]);

  const switchUser = (next: DemoUser) => {
    setUser(next);
    client.setContext(next.context);
  };

  return (
    <FlaglabProvider client={client}>
      <header className="header">
        <a className="brand" href={PAGE_HREF.products}>
          Demo shop
        </a>
        <nav aria-label="Shop">
          <a href={PAGE_HREF.checkout} aria-current={page === 'checkout' ? 'page' : undefined}>
            Cart ({cart.length})
          </a>
        </nav>
        <UserSwitcher user={user} onChange={switchUser} />
      </header>
      <main className="main">
        {page === 'checkout' ? (
          <Checkout
            cart={cart}
            onOrderPlaced={() => {
              setCart([]);
            }}
          />
        ) : (
          <ProductList
            cart={cart}
            onAdd={(id) => {
              setCart((current) => [...current, id]);
            }}
          />
        )}
      </main>
    </FlaglabProvider>
  );
}
