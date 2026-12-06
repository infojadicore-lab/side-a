import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { CartProvider, useCart } from './cart.js';
import { naira } from '../lib/format.js';
import { Spinner } from '../components/Spinner.js';
import { SignInButton } from '../components/SignInButton.js';
import { revealDelay, useScrollReveal } from './reveal.js';

const TABS = [
  { to: '/', label: 'Home', end: true },
  { to: '/editions', label: 'Editions' },
  { to: '/song', label: 'Community' },
  { to: '/merch', label: 'Shop' },
];

function isActiveTab(tab: { to: string; end?: boolean }, pathname: string): boolean {
  if (tab.end) return pathname === '/';
  return pathname === tab.to || pathname.startsWith(`${tab.to}/`);
}

function ScrollToTop(): null {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname, search]);
  return null;
}

// Kept for backwards compatibility; the redesigned home no longer uses it.
export function WaveformBlock(): React.ReactElement {
  const bars = 46;
  const period = 1.6;
  const phases = 16;
  return (
    <div className="waveform" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => {
        const h = 6 + Math.round(Math.abs(Math.sin(i * 0.7)) * 26 + Math.random() * 6);
        const opacity = (0.5 + Math.random() * 0.5).toFixed(2);
        const delay = (-((i % phases) / phases) * period).toFixed(2);
        return (
          <span
            key={i}
            style={{ height: `${h}px`, opacity, animationDelay: `${delay}s`, animationDuration: `${period}s` }}
          />
        );
      })}
    </div>
  );
}

function CartIcon(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 8h14l-1.2 12H6.2z" />
      <path d="M9 8V6a3 3 0 016 0v2" />
    </svg>
  );
}

function prettySku(sku: string): string {
  return sku.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function CartDrawer({ open, onClose }: { open: boolean; onClose: () => void }): React.ReactElement | null {
  const { lines, setQty, count, total, placing, placeOrder, clear } = useCart();
  const [confirmed, setConfirmed] = useState(false);
  if (!open) return null;

  const entries = Object.entries(lines);
  return (
    <div className="cart-drawer-overlay" role="presentation" onClick={onClose}>
      <div
        className="cart-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Cart and checkout"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="cart-close" aria-label="Close cart" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {confirmed ? (
          <>
            <span className="cart-done-mark" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <h2 className="cart-title">Order in.</h2>
            <p className="cart-muted">
              Thank you. Preordered pieces are made once, then shipped. In-stock pieces will wait for you at the next
              edition.
            </p>
            <button type="button" className="cta cta-purple cart-wide" onClick={onClose}>
              Back to the shop
            </button>
          </>
        ) : (
          <>
            <h2 className="cart-title">Your cart</h2>
            {entries.length === 0 ? (
              <div className="cart-empty">
                <p className="cart-empty-title">Your cart is empty.</p>
                <p className="cart-muted">Add something from the shop and it will wait here.</p>
                <button type="button" className="cta cta-purple" onClick={onClose}>
                  Browse merch
                </button>
              </div>
            ) : (
              <>
                <ul className="cart-lines">
                  {entries.map(([sku, line]) => (
                    <li key={sku} className="cart-line">
                      <span className="cart-thumb" aria-hidden="true" />
                      <span className="cart-line-main">
                        <span className="cart-line-head">
                          <strong>{prettySku(sku)}</strong>
                          <span>{naira(line.price * line.qty)}</span>
                        </span>
                        <span className="cart-muted cart-line-meta">
                          {line.size ? `Size ${line.size} · ` : ''}
                          {naira(line.price)} each
                        </span>
                        <span className="cart-line-actions">
                          <span className="cart-stepper">
                            <button type="button" aria-label="Fewer" onClick={() => setQty(sku, line.qty - 1, line.price, line.size)}>
                              −
                            </button>
                            <span>{line.qty}</span>
                            <button type="button" aria-label="More" onClick={() => setQty(sku, line.qty + 1, line.price, line.size)}>
                              +
                            </button>
                          </span>
                          <button type="button" className="cart-remove" onClick={() => setQty(sku, 0, line.price, line.size)}>
                            Remove
                          </button>
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="cart-subtotal">
                  <span>Subtotal</span>
                  <strong>{naira(total)}</strong>
                </div>
                <p className="cart-muted cart-note">Pickup or delivery is chosen at the next step.</p>
                <button
                  type="button"
                  className="cta cta-purple cart-wide"
                  disabled={placing}
                  aria-busy={placing}
                  onClick={() => {
                    void placeOrder().then(({ monnifyLink }) => {
                      if (!monnifyLink) {
                        clear();
                        setConfirmed(true);
                      }
                    });
                  }}
                >
                  {placing ? <Spinner /> : null} {placing ? 'Redirecting…' : `Checkout · ${naira(total)}`}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function SiteHeader({ onOpenCart }: { onOpenCart: () => void }): React.ReactElement {
  const { pathname } = useLocation();
  const { count } = useCart();
  const [open, setOpen] = useState(false);
  const showCart = pathname === '/merch';
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link to="/" className="site-brand" aria-label="Side A Lagos home">
          Side A
        </Link>
        <nav id="site-nav" className={`site-nav${open ? ' open' : ''}`} aria-label="Primary">
          {TABS.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              aria-current={isActiveTab(t, pathname) ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="site-signin">
          {showCart ? (
            <button type="button" className="site-cart" aria-label={`Cart, ${count} ${count === 1 ? 'item' : 'items'}`} onClick={onOpenCart}>
              <CartIcon />
              <span className="site-cart-label">Cart</span>
              <span className="site-cart-count">{count}</span>
            </button>
          ) : null}
          <SignInButton contextLabel="sign in" label="Sign in" variant="header" />
        </div>
        <button
          type="button"
          className="site-menu-btn"
          aria-expanded={open}
          aria-controls="site-nav"
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            {open ? (
              <>
                <path d="M6 6l12 12" />
                <path d="M18 6L6 18" />
              </>
            ) : (
              <>
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </>
            )}
          </svg>
        </button>
      </div>
    </header>
  );
}

function SiteFooter(): React.ReactElement {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <nav className="footer-cols" aria-label="Footer">
          <div className="footer-col" data-rv="up" style={revealDelay(0)}>
            <p>Side A</p>
            <Link to="/">About</Link>
            <Link to="/editions">How it works</Link>
            <Link to="/updates">Updates</Link>
          </div>
          <div className="footer-col" data-rv="up" style={revealDelay(80)}>
            <p>Editions</p>
            <Link to="/editions">Upcoming</Link>
            <Link to="/editions/past">Past editions</Link>
          </div>
          <div className="footer-col" data-rv="up" style={revealDelay(160)}>
            <p>Community</p>
            <Link to="/song">Song of the week</Link>
            <Link to="/submit">Recommend a track</Link>
          </div>
          <div className="footer-col" data-rv="up" style={revealDelay(240)}>
            <p>Follow</p>
            <a href="https://instagram.com" target="_blank" rel="noopener noreferrer">
              Instagram
            </a>
            <a href="https://youtube.com" target="_blank" rel="noopener noreferrer">
              YouTube
            </a>
            <a href="https://x.com" target="_blank" rel="noopener noreferrer">
              X
            </a>
          </div>
        </nav>
        <div className="footer-bottom">
          <span>Side A Lagos. A monthly album listening brunch.</span>
          <span className="footer-legal">
            <a href="#privacy">Privacy</a>
            <span aria-hidden="true">|</span>
            <a href="#terms">Terms</a>
          </span>
        </div>
      </div>
    </footer>
  );
}

function Shell(): React.ReactElement {
  const { pathname } = useLocation();
  const isHome = pathname === '/';
  const [cartOpen, setCartOpen] = useState(false);
  useScrollReveal();
  useEffect(() => {
    setCartOpen(false);
  }, [pathname]);
  return (
    <>
      <ScrollToTop />
      <SiteHeader onOpenCart={() => setCartOpen(true)} />
      <main className={isHome ? 'home-main' : 'page-main'}>
        <Outlet />
      </main>
      <SiteFooter />
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </>
  );
}

export function PublicShell(): React.ReactElement {
  return (
    <CartProvider>
      <Shell />
    </CartProvider>
  );
}
