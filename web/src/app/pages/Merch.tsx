import { useEffect, useState } from 'react';
import { get } from '../../lib/api.js';
import type { Edition, EditionsPage, MerchItem } from '../../lib/types.js';
import { naira } from '../../lib/format.js';
import { useCart } from '../cart.js';
import { revealDelay } from '../reveal.js';

function longDate(s: string | null): string {
  if (!s) return 'Date to be announced';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return 'Date to be announced';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
}

function stockLine(m: MerchItem): { text: string; tone: 'ok' | 'low' | 'out' } {
  if (m.remaining === null) return { text: '', tone: 'ok' };
  if (m.remaining <= 0) return { text: 'Sold out', tone: 'out' };
  if (m.remaining <= 5) return { text: `Only ${m.remaining} left`, tone: 'low' };
  return { text: `${m.remaining} in stock`, tone: 'ok' };
}

function CartIcon(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 8h14l-1.2 12H6.2z" />
      <path d="M9 8V6a3 3 0 016 0v2" />
    </svg>
  );
}

function ProductCard({ item, index }: { item: MerchItem; index: number }): React.ReactElement {
  const { setQty } = useCart();
  const [size, setSize] = useState(item.size_options?.[0] ?? '');
  const [qty, setLocalQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [notified, setNotified] = useState(false);
  const stock = stockLine(item);
  const soldOut = stock.tone === 'out';

  const add = (): void => {
    setQty(item.sku, qty, item.price, item.size_options?.length ? size : undefined);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1800);
  };

  return (
    <li className="shop-card">
      <div className={`shop-art tint-${index % 3}`}>
        {item.image_url ? (
          <img className="shop-art-img" src={item.image_url} alt={item.name} />
        ) : (
          <span className="shop-art-mark" aria-hidden="true">
            Side A
          </span>
        )}
        <span className={`shop-tag${soldOut ? ' out' : ''}`}>{soldOut ? 'Sold out' : item.note || 'Preorder'}</span>
      </div>
      <div className="shop-body">
        <div className="shop-name-row">
          <h2>{item.name}</h2>
          <span>{naira(item.price)}</span>
        </div>
        <p className="shop-desc">
          {item.description}{' '}
          {stock.text ? <strong className={`stock-${stock.tone}`}>{stock.text}.</strong> : null}
        </p>

        {item.size_options && item.size_options.length > 0 ? (
          <div className="shop-sizes" role="group" aria-label="Size">
            <span>Size</span>
            {item.size_options.map((s) => (
              <button
                key={s}
                type="button"
                className={size === s ? 'active' : ''}
                aria-pressed={size === s}
                onClick={() => setSize(s)}
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          <p className="shop-onesize">One size</p>
        )}

        {soldOut ? (
          <button type="button" className="cta cta-outline shop-wide" onClick={() => setNotified(true)}>
            {notified ? 'We will let you know' : "Notify me when it's back"}
          </button>
        ) : (
          <div className="shop-buy">
            <div className="shop-stepper" role="group" aria-label="Quantity">
              <button type="button" aria-label="Fewer" onClick={() => setLocalQty((q) => Math.max(1, q - 1))}>
                −
              </button>
              <span aria-live="polite">{qty}</span>
              <button type="button" aria-label="More" onClick={() => setLocalQty((q) => Math.min(9, q + 1))}>
                +
              </button>
            </div>
            <button type="button" className="cta cta-purple shop-add" onClick={add}>
              {added ? 'Added' : 'Add to cart'}
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

export function MerchPage(): React.ReactElement {
  const [items, setItems] = useState<MerchItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [nextEdition, setNextEdition] = useState<Edition | null>(null);

  useEffect(() => {
    let cancelled = false;
    void get<{ items: MerchItem[] }>('/api/merch')
      .then((d) => {
        if (!cancelled) setItems(d.items);
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setFailed(true);
        }
      });
    void get<EditionsPage>('/api/editions?status=upcoming&page=1&limit=1')
      .then((d) => {
        if (!cancelled) setNextEdition(d.editions[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const list = items ?? [];
  const pickupWhere = nextEdition
    ? [
        nextEdition.name || nextEdition.album,
        nextEdition.date ? longDate(nextEdition.date) : null,
        nextEdition.venue,
      ]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <>
      <section className="shop-intro" aria-labelledby="s-title">
        <div className="container">
          <h1 id="s-title" data-rv="up">
            Side A merch.
          </h1>
          <p data-rv="up" style={revealDelay(90)}>
            Made in small runs for the room. Pick it up at the next edition or have it delivered anywhere in Nigeria.
          </p>
        </div>
      </section>

      <section className="shop-products" aria-label="Products">
        <div className="container">
          {items === null ? (
            <p className="shop-empty">Loading merch…</p>
          ) : failed ? (
            <p className="shop-empty">We could not load the merch. Please try again.</p>
          ) : list.length === 0 ? (
            <div className="shop-empty-card">
              <p>The next drop is not up yet. Check back soon.</p>
            </div>
          ) : (
            <ul className="shop-grid" data-rv="up">
              {list.map((m, i) => (
                <ProductCard key={m.sku} item={m} index={i} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="shop-fulfil" aria-labelledby="ful-h">
        <div className="container">
          <h2 id="ful-h" className="section-h2" data-rv="up">
            Pick up or get it delivered.
          </h2>
          <div className="shop-fulfil-grid">
            <div className="fulfil-card dark" data-rv="up" style={revealDelay(90)}>
              <span className="fulfil-glow" aria-hidden="true" />
              <p className="kicker kicker-light">Free</p>
              <h3>Pick up at the edition</h3>
              <p>
                {nextEdition
                  ? `Collect your order at the merch table at ${pickupWhere || 'the next edition'}. Bring your order number.`
                  : 'Collect your order at the merch table at the next edition. Bring your order number.'}
              </p>
            </div>
            <div className="fulfil-card light" data-rv="up" style={revealDelay(150)}>
              <p className="kicker">You pay delivery</p>
              <h3>Delivered anywhere in Nigeria</h3>
              <p>
                Pick your state at checkout and the delivery fee is added before you pay. Orders arrive in 3 to 7
                working days.
              </p>
            </div>
          </div>
          <p className="shop-cart-hint">
            <CartIcon /> Your cart is saved on this device. Use the cart in the header to check out.
          </p>
        </div>
      </section>
    </>
  );
}
