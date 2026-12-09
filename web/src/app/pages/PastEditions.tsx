import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { get } from '../../lib/api.js';
import type { Edition, EditionsPage } from '../../lib/types.js';
import { metaPhotos, photoSrc } from '../../lib/content.js';
import { EditionBoards } from '../../components/EditionBoards.js';

const LIMIT = 5;

function longDate(s: string | null): string | null {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d
    .toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .replace(',', '');
}

function monthLabel(s: string | null): string {
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { month: 'long' });
}

function photoSpan(i: number): { gridColumn: string; gridRow: string } {
  return i === 0 ? { gridColumn: 'span 2', gridRow: 'span 2' } : { gridColumn: 'span 1', gridRow: 'span 1' };
}

export function PastEditionsPage(): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, parseInt(params.get('page') ?? '1', 10) || 1);
  const [past, setPast] = useState<EditionsPage | null>(null);
  const [next, setNext] = useState<Edition | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void get<EditionsPage>(`/api/editions?status=past&page=${page}&limit=${LIMIT}`)
      .then((d) => {
        if (!cancelled) setPast(d);
      })
      .catch(() => {
        if (!cancelled) setPast({ editions: [], total: 0, page, limit: LIMIT, totalPages: 1 });
      });
    void get<EditionsPage>('/api/editions?status=upcoming&page=1&limit=1')
      .then((d) => {
        if (!cancelled) setNext(d.editions[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [page]);

  if (past === null) {
    return (
      <section className="past-page" aria-live="polite">
        <div className="container">
          <Link to="/" className="back-link">
            ‹ Back to home
          </Link>
          <h1 id="pe-title" className="past-title">
            Past editions.
          </h1>
          <p className="past-empty">Loading past editions…</p>
        </div>
      </section>
    );
  }

  const pastEditions = past.editions;

  if (pastEditions.length === 0) {
    return (
      <section className="past-page">
        <div className="container">
          <Link to="/" className="back-link">
            ‹ Back to home
          </Link>
          <h1 id="pe-title" className="past-title">
            Past editions.
          </h1>
          <div className="past-empty-card">
            <p>No past editions yet. Photos land here after the first one.</p>
            <Link className="cta cta-solid" to="/editions">
              See the next edition
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const tabs = next ? [...pastEditions, next] : pastEditions;
  const selected = tabs.find((e) => e.id === selectedId) ?? pastEditions[0];
  if (!selected) return <></>;
  const isUpcoming = selected.status !== 'past';
  const photos = isUpcoming ? [] : metaPhotos(selected.meta).map(photoSrc);
  const whenWhere = [selected.date ? longDate(selected.date) : null, selected.venue]
    .filter(Boolean)
    .join(' at ');
  const selectedTitle = selected.name || selected.album || `Edition ${String(selected.idx).padStart(2, '0')}`;
  const totalPages = past.totalPages;
  const total = past.total;

  const gotoPage = (p: number): void => {
    setSelectedId(null);
    setLightbox(null);
    setParams(p === 1 ? {} : { page: String(p) });
  };

  return (
    <>
      <section className="past-page" aria-labelledby="pe-title">
        <div className="container">
          <Link to="/" className="back-link">
            ‹ Back to home
          </Link>
          <h1 id="pe-title" className="past-title">
            Past editions.
          </h1>
          <p className="past-lede">Photos from every Side A listening session, one edition at a time.</p>

          <div className="past-tabs" role="tablist" aria-label="Editions">
            {tabs.map((e) => (
              <button
                key={e.id}
                type="button"
                role="tab"
                aria-selected={selected.id === e.id}
                className={selected.id === e.id ? 'active' : ''}
                onClick={() => {
                  setSelectedId(e.id);
                  setLightbox(null);
                }}
              >
                Edition {e.idx}
                {monthLabel(e.date) ? `, ${monthLabel(e.date)}` : ''}
              </button>
            ))}
          </div>

          {isUpcoming ? (
            <div className="past-upcoming" role="tabpanel" aria-label={`Edition ${selected.idx}`}>
              <span className="past-upcoming-glow" aria-hidden="true" />
              <div className="past-upcoming-body">
                <p className="kicker kicker-light">Edition {selected.idx}</p>
                <h2>
                  {String(selected.idx).padStart(2, '0')}– {selectedTitle}
                </h2>
                <p>
                  {whenWhere ? `${whenWhere}. ` : ''}Photos from the night land here after the edition.
                </p>
                <Link className="cta cta-solid" to="/editions">
                  See the edition
                </Link>
              </div>
            </div>
          ) : (
            <div className="past-panel" role="tabpanel" aria-label={`Edition ${selected.idx}`}>
              <div className="past-panel-head">
                <h2>{selectedTitle}</h2>
                <div className="past-chips">
                  {selected.date ? <span>{longDate(selected.date)}</span> : null}
                  {selected.venue ? <span>{selected.venue}</span> : null}
                </div>
              </div>

              {photos.length === 0 ? (
                <p className="past-empty">Photos from this edition are not up yet.</p>
              ) : (
                <ul className="past-grid">
                  {photos.map((src, i) => (
                    <li key={`${src}-${i}`} style={photoSpan(i)}>
                      <button
                        type="button"
                        className="past-photo"
                        aria-label={`Open photo ${i + 1} from edition ${selected.idx}`}
                        onClick={() => setLightbox(i)}
                      >
                        <img src={src} alt={`Edition ${selected.idx}, photo ${i + 1}`} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <EditionBoards editionId={selected.id} editionIdx={selected.idx} allowAdd={isUpcoming} />

          {total > LIMIT ? (
            <div className="past-pager">
              <button type="button" className="cta cta-outline" disabled={page <= 1} onClick={() => gotoPage(page - 1)}>
                Previous
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                className="cta cta-outline"
                disabled={page >= totalPages}
                onClick={() => gotoPage(page + 1)}
              >
                Next
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {lightbox !== null && photos[lightbox] ? (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={() => setLightbox(null)}>
          <button type="button" className="lightbox-close" aria-label="Close" onClick={() => setLightbox(null)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <img
            src={photos[lightbox]}
            alt={`Edition ${selected.idx}, photo ${lightbox + 1}`}
            onClick={(e) => e.stopPropagation()}
          />
          <div className="lightbox-controls" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Previous photo" onClick={() => setLightbox((lightbox + photos.length - 1) % photos.length)}>
              ‹
            </button>
            <span>
              {lightbox + 1} of {photos.length}
            </span>
            <button type="button" aria-label="Next photo" onClick={() => setLightbox((lightbox + 1) % photos.length)}>
              ›
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
