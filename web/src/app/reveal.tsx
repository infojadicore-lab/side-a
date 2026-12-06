import { useEffect } from 'react';
import type { CSSProperties } from 'react';
import { useLocation } from 'react-router';

// Mirrors the preview's scroll-reveal runtime: elements marked with data-rv
// animate in when they enter the viewport and reset when they leave, so the
// entrance plays again on the way back. A MutationObserver picks up markers
// that arrive with async data (songs, board rows, merch). Reduced-motion users
// see everything immediately.
export function useScrollReveal(): void {
  const { pathname } = useLocation();

  useEffect(() => {
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduce = false;
    }

    const seen = new WeakSet<Element>();
    const io =
      reduce || typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                const el = entry.target as HTMLElement;
                if (entry.isIntersecting) {
                  el.setAttribute('data-in', '');
                } else {
                  el.setAttribute('data-dir', entry.boundingClientRect.top < 0 ? 'above' : 'below');
                  el.removeAttribute('data-in');
                }
              });
            },
            { threshold: 0.05, rootMargin: '0px 0px 4% 0px' },
          );

    const register = (): void => {
      document.querySelectorAll<HTMLElement>('[data-rv]').forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        // A wipe starts fully clipped, which can read as zero intersection.
        // Run it on the next frame instead of waiting for the observer.
        if (el.getAttribute('data-rv') === 'wipe') {
          requestAnimationFrame(() => requestAnimationFrame(() => el.setAttribute('data-in', '')));
          return;
        }
        if (io) io.observe(el);
        else el.setAttribute('data-in', '');
      });
    };

    register();

    if (typeof MutationObserver === 'undefined') {
      return () => io?.disconnect();
    }

    const mo = new MutationObserver(register);
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      mo.disconnect();
      io?.disconnect();
    };
  }, [pathname]);
}

// Custom-property helper for the per-element reveal delay.
export function revealDelay(ms: number): CSSProperties {
  return { '--d': `${ms}ms` } as CSSProperties;
}
