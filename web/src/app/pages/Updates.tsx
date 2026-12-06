import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../../lib/api.js';
import type { UpdateItem } from '../../lib/types.js';

type Category = 'Editions' | 'Community' | 'Shop';
const CATEGORIES: Category[] = ['Editions', 'Community', 'Shop'];

function categoryOf(u: UpdateItem): Category {
  const metaCat = u.meta?.category;
  if (metaCat === 'Editions' || metaCat === 'Community' || metaCat === 'Shop') return metaCat;
  if (u.source === 'side_a') return 'Editions';
  if (u.source === 'instagram' || u.source === 'youtube' || u.source === 'twitter_spaces') return 'Community';
  return 'Shop';
}

function ctaOf(u: UpdateItem): { label: string; external: boolean; to: string } {
  if (u.source === 'instagram') return { label: 'Watch on Instagram', external: true, to: u.source_url ?? '#' };
  if (u.source === 'youtube') return { label: 'Watch on YouTube', external: true, to: u.source_url ?? '#' };
  if (u.source === 'twitter_spaces') return { label: 'Listen on X', external: true, to: u.source_url ?? '#' };
  if (categoryOf(u) === 'Shop') return { label: 'Visit the shop', external: false, to: '/merch' };
  return { label: 'Read update', external: false, to: u.source_url ?? '/updates' };
}

function longDate(s: string): string {
  try {
    return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return s;
  }
}

function monthOf(s: string): string {
  try {
    return new Date(s).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  } catch {
    return '';
  }
}

function OutArrow(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17L17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

function Arrow(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function Row({ u }: { u: UpdateItem }): React.ReactElement {
  const cat = categoryOf(u);
  const cta = ctaOf(u);
  const inner = (
    <>
      <span className="update-cell-date">
        <span>{longDate(u.date)}</span>
        <span className="update-cat">{cat}</span>
      </span>
      <span className="update-cell-body">
        <strong>{u.title}</strong>
        <span>{u.description}</span>
      </span>
      <span className="update-cell-cta">
        {cta.label}
        {cta.external ? <OutArrow /> : <Arrow />}
      </span>
    </>
  );
  if (cta.external) {
    return (
      <li>
        <a className="update-row" href={cta.to} target="_blank" rel="noopener noreferrer">
          {inner}
        </a>
      </li>
    );
  }
  return (
    <li>
      <Link className="update-row" to={cta.to}>
        {inner}
      </Link>
    </li>
  );
}

export function UpdatesPage(): React.ReactElement {
  const [updates, setUpdates] = useState<UpdateItem[] | null>(null);
  const [filter, setFilter] = useState<'All' | Category>('All');

  useEffect(() => {
    let cancelled = false;
    void get<{ updates: UpdateItem[] }>('/api/updates')
      .then((d) => {
        if (!cancelled) setUpdates(d.updates);
      })
      .catch(() => {
        if (!cancelled) setUpdates([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const list = updates ?? [];

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: list.length };
    for (const cat of CATEGORIES) c[cat] = 0;
    for (const u of list) c[categoryOf(u)] += 1;
    return c;
  }, [list]);

  const filtered = filter === 'All' ? list : list.filter((u) => categoryOf(u) === filter);

  const months = useMemo(() => {
    const groups: { name: string; items: UpdateItem[] }[] = [];
    for (const u of filtered) {
      const name = monthOf(u.date);
      let g = groups.find((x) => x.name === name);
      if (!g) {
        g = { name, items: [] };
        groups.push(g);
      }
      g.items.push(u);
    }
    return groups;
  }, [filtered]);

  return (
    <section className="updates-page" aria-labelledby="up-title">
      <div className="container">
        <Link to="/" className="back-link">
          ‹ Back to home
        </Link>
        <h1 id="up-title" className="updates-title">
          Updates.
        </h1>
        <div className="updates-head">
          <p>Edition dates, recaps and news from the community, newest first.</p>
          <div className="updates-chips" role="group" aria-label="Filter updates">
            {(['All', ...CATEGORIES] as ('All' | Category)[]).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip${filter === cat ? ' active' : ''}`}
                aria-pressed={filter === cat}
                onClick={() => setFilter(cat)}
              >
                {cat} <span>{counts[cat] ?? 0}</span>
              </button>
            ))}
          </div>
        </div>

        {updates === null ? (
          <p className="updates-empty">Loading updates…</p>
        ) : filtered.length === 0 ? (
          <div className="updates-empty-card">
            <p>
              {filter === 'All'
                ? 'No updates yet. They land here as they happen.'
                : `No ${filter.toLowerCase()} updates yet.`}
            </p>
            {filter !== 'All' ? (
              <button type="button" className="cta cta-purple" onClick={() => setFilter('All')}>
                Show all updates
              </button>
            ) : null}
          </div>
        ) : (
          <div className="updates-months">
            {months.map((m) => (
              <div key={m.name} className="updates-month">
                <h2>{m.name}</h2>
                <ul>
                  {m.items.map((u) => (
                    <Row key={u.id} u={u} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
