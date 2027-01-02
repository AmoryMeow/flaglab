import { useState } from 'react';
import { formatPrice, PRODUCTS } from './catalogue.js';
import { type CheckoutButton, useCheckoutButton } from './flags.js';
import { PAGE_HREF } from './page.js';

const BUTTON_LABEL: Readonly<Record<CheckoutButton, string>> = {
  classic: 'Place order',
  express: 'Express checkout',
  'one-click': 'Buy in one click',
};

export type CheckoutProps = {
  readonly cart: readonly string[];
  readonly onOrderPlaced: () => void;
};

export function Checkout({ cart, onOrderPlaced }: CheckoutProps) {
  const button = useCheckoutButton();
  const [placed, setPlaced] = useState(false);
  const lines = PRODUCTS.flatMap((product) => {
    const quantity = cart.filter((id) => id === product.id).length;
    return quantity > 0 ? [{ product, quantity }] : [];
  });
  const total = lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0);

  return (
    <>
      <h1>Checkout</h1>
      <div role="status">
        {placed && (
          <p className="confirmation">Order placed. This is a demo, so nothing was charged.</p>
        )}
      </div>
      {lines.length === 0 ? (
        <p>
          Your cart is empty. <a href={PAGE_HREF.products}>Browse products</a>
        </p>
      ) : (
        <>
          <ul className="cart">
            {lines.map(({ product, quantity }) => (
              <li key={product.id}>
                <span>
                  {product.name} × {quantity}
                </span>
                <span>{formatPrice(product.price * quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="total">Total: {formatPrice(total)}</p>
          <button
            type="button"
            className={`checkout checkout-${button}`}
            onClick={() => {
              setPlaced(true);
              onOrderPlaced();
            }}
          >
            {BUTTON_LABEL[button]}
          </button>
        </>
      )}
    </>
  );
}
