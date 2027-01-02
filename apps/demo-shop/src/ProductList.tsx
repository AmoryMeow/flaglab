import { formatPrice, PRODUCTS } from './catalogue.js';
import { useFreeShippingBanner } from './flags.js';

export type ProductListProps = {
  readonly cart: readonly string[];
  readonly onAdd: (productId: string) => void;
};

export function ProductList({ cart, onAdd }: ProductListProps) {
  const freeShipping = useFreeShippingBanner();
  return (
    <>
      {/* The region stays mounted so screen readers announce the banner when the flag turns on. */}
      <div role="status">
        {freeShipping && <p className="banner">Free shipping on every order this week.</p>}
      </div>
      <h1>Products</h1>
      <ul className="products">
        {PRODUCTS.map((product) => {
          const inCart = cart.filter((id) => id === product.id).length;
          return (
            <li key={product.id} className="product">
              <h2>{product.name}</h2>
              <p>{product.description}</p>
              <p className="price">{formatPrice(product.price)}</p>
              <button
                type="button"
                onClick={() => {
                  onAdd(product.id);
                }}
              >
                Add {product.name} to cart
              </button>
              {inCart > 0 && <p className="in-cart">In cart: {inCart}</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
