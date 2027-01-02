import { useSyncExternalStore } from 'react';

export type Page = 'products' | 'checkout';

export const PAGE_HREF: Readonly<Record<Page, string>> = {
  products: '#/',
  checkout: '#/checkout',
};

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
  };
}

function currentPage(): Page {
  return window.location.hash === PAGE_HREF.checkout ? 'checkout' : 'products';
}

/** The page in the URL hash, so a reload or a shared link opens the same page. */
export function usePage(): Page {
  return useSyncExternalStore(subscribe, currentPage, () => 'products');
}
