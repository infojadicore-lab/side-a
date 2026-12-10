import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../../lib/api.js';
import type { Edition, EditionsPage, SiteSettings } from '../../lib/types.js';
import { naira } from '../../lib/format.js';
import { metaPhotos, metaText, photoSrc } from '../../lib/content.js';
import { revealDelay } from '../reveal.js';
import { EditionBoards } from '../../components/EditionBoards.js';

const HERO_VIDEO = '/design/hero.mp4';
const HERO_POSTER = '/design/hero-poster.jpg';

const SEAT_WAVE = [
  8, 25, 26, 33, 27, 21, 16, 25, 32, 29, 28, 13, 22, 23, 34, 27, 26, 14, 22, 30, 30, 31, 18, 17, 19, 33, 27, 29, 17,
  19, 26, 31, 32, 23, 18, 17, 31, 27, 32, 20, 15, 22, 30, 32, 27, 22, 14, 28, 26, 33, 22, 20, 17, 29, 31, 30, 25, 13,
  24, 25, 34, 23, 24, 12,
];

// Return null instead of invented copy when a field is empty, so the page
// only renders values that exist in the database.
function longDate(s: string | null): string | null {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function editionSub(e: Edition): string | null {
  const album = e.album?.trim();
  const artist = e.artist?.trim();
  if (album && artist && artist !== 'Various artists') return `${album} by ${artist}`;
  if (album) return album;
  return null;
}

// What to search for on the map: the street address when we have one, else the
// venue name with the city added so the pin lands in Lagos.
function mapQuery(venue: string | null, address: string | null): string {
  if (address) return address;
  const name = venue?.trim() ?? '';
  if (!name) return '';
  return /lagos|nigeria/i.test(name) ? name : `${name}, Lagos`;
}

function isMapImage(url: string): boolean {
  return /\.(png|jpe?g|webp|avif|gif)(\?|#|$)/i.test(url);
}

// Google Maps share links need output=embed before they can sit in an iframe.
// Anything that cannot be framed (short links, other hosts) is left out so the
// derived venue search is used instead.
function mapEmbed(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('goo.gl')) return '';
    if (/(^|\.)google\.[a-z.]+$/i.test(parsed.hostname)) {
      parsed.searchParams.set('output', 'embed');
      return parsed.toString();
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function mapsSearchUrl(query: string): string {
  return query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '';
}

function mapsEmbedUrl(query: string): string {
  return query ? `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed` : '';
}

function SeatWave({ sold, capacity }: { sold: number; capacity: number }): React.ReactElement {
  const pct = capacity > 0 ? Math.round((sold / capacity) * SEAT_WAVE.length) : 0;
  return (
    <div className="ed-wave" role="img" aria-label={`${sold} of ${capacity} seats taken`}>
      {SEAT_WAVE.map((h, i) => (
        <span
          key={i}
          style={{
            height: `${h}px`,
            background: i < pct ? '#c9b6e0' : 'rgba(255,255,255,0.22)',
          }}
        />
      ))}
    </div>
  );
}

function Arrow(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

const UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const LOWER = 'abcdeghknopqrsuvxz';
const FIRST_WORDS = ['One', 'album.', 'Front', 'to', 'back.'];
const LAST_WORDS = ['Revealed', 'in', 'the', 'room.'];
const LAST_LETTERS = LAST_WORDS.join('').replace(/[^A-Za-z]/g, '').length;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function mixColor(from: string, to: string, t: number): string {
  const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const a = hex(from);
  const b = hex(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

function StatementWord({
  text,
  shown,
  color,
  onEnter,
}: {
  text: string;
  shown: string;
  color: string;
  onEnter?: () => void;
}): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      onMouseEnter={onEnter}
      style={{ display: 'inline-grid', margin: '0 0.12em', color, transition: 'color .2s linear' }}
    >
      <span style={{ gridArea: '1 / 1', visibility: 'hidden' }}>{text}</span>
      <span style={{ gridArea: '1 / 1', textAlign: 'left', whiteSpace: 'nowrap' }}>{shown}</span>
    </span>
  );
}

// The preview links this statement to scroll progress: each word darkens as
// the section rises, the second line settles out of a letter scramble, and
// the line below fades in at the end. Hovering the last line replays it.
function SealedStatement(): React.ReactElement {
  const ref = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  const [scrambleFrame, setScrambleFrame] = useState(1);
  const progressRef = useRef(0);
  const frameRef = useRef(false);
  const timer = useRef<number | null>(null);
  const running = useRef(false);

  const scramble = useCallback((): void => {
    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduce = false;
    }
    if (reduce || running.current) return;
    running.current = true;
    let n = 0;
    const total = 14;
    if (timer.current) window.clearInterval(timer.current);
    setScrambleFrame(0);
    timer.current = window.setInterval(() => {
      n += 1;
      if (n >= total) {
        if (timer.current) window.clearInterval(timer.current);
        timer.current = null;
        running.current = false;
        setScrambleFrame(1);
      } else {
        setScrambleFrame(n / total);
      }
    }, 40);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let reduce = false;
    try {
      reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduce = false;
    }
    if (reduce) {
      progressRef.current = 1;
      setProgress(1);
      setScrambleFrame(1);
      return;
    }

    const measure = (): void => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const start = vh * 0.85;
      const end = vh * 0.45 - r.height / 2;
      const next = clamp01((start - r.top) / (start - end));
      if (Math.abs(next - progressRef.current) <= 0.002) return;
      if (progressRef.current < 0.98 && next >= 0.98) scramble();
      progressRef.current = next;
      setProgress(next);
    };

    const onScroll = (): void => {
      if (frameRef.current) return;
      frameRef.current = true;
      requestAnimationFrame(() => {
        frameRef.current = false;
        measure();
      });
    };

    measure();
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    const late = window.setTimeout(measure, 300);
    return () => {
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      window.clearTimeout(late);
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [scramble]);

  let letter = 0;
  const lastShown = LAST_WORDS.map((word) =>
    [...word]
      .map((ch) => {
        if (!/[A-Za-z]/.test(ch)) return ch;
        const pool = ch === ch.toUpperCase() ? UPPER : LOWER;
        const out = letter / LAST_LETTERS < scrambleFrame ? ch : pool[Math.floor(Math.random() * pool.length)];
        letter += 1;
        return out;
      })
      .join(''),
  );

  return (
    <section ref={ref} className="ed-statement" aria-labelledby="ed-statement-h">
      <h2 id="ed-statement-h" aria-label="One album. Front to back. Revealed in the room.">
        {FIRST_WORDS.map((word, i) => (
          <StatementWord
            key={`first-${i}`}
            text={word}
            shown={word}
            color={mixColor('#d6cce3', '#1f0c31', clamp01((progress - i * 0.11) / 0.11))}
          />
        ))}
        <br />
        {LAST_WORDS.map((word, i) => (
          <StatementWord
            key={`last-${i}`}
            text={word}
            shown={lastShown[i]}
            color={mixColor('#d6cce3', '#572282', clamp01((progress - (0.65 + i * 0.0875)) / 0.0875))}
            onEnter={scramble}
          />
        ))}
      </h2>
      <p style={{ opacity: clamp01((progress - 0.8) / 0.2) }}>
        We never announce the record. You hear it for the first time with everyone else, start to finish.
      </p>
    </section>
  );
}

export function EditionsPage(): React.ReactElement {
  const [upcoming, setUpcoming] = useState<Edition[] | null>(null);
  const [site, setSite] = useState<SiteSettings | null>(null);
  const [roomPhotos, setRoomPhotos] = useState<string[] | null>(null);
  const [roomEdition, setRoomEdition] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void get<EditionsPage>('/api/editions?status=upcoming&page=1&limit=5')
      .then((d) => {
        if (!cancelled) setUpcoming(d.editions);
      })
      .catch(() => {
        if (!cancelled) setUpcoming([]);
      });
    void get<SiteSettings>('/api/site')
      .then((d) => {
        if (!cancelled) setSite(d);
      })
      .catch(() => {});
    void get<EditionsPage>('/api/editions?status=past&page=1&limit=1')
      .then((d) => {
        if (cancelled) return;
        const last = d.editions[0];
        setRoomPhotos(metaPhotos(last?.meta).map(photoSrc));
        setRoomEdition(last?.idx ?? null);
      })
      .catch(() => {
        if (!cancelled) setRoomPhotos([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const next = upcoming?.[0] ?? null;
  const more = upcoming && upcoming.length > 1 ? upcoming.slice(1) : [];

  if (upcoming === null) {
    return (
      <section className="ed-empty" aria-live="polite">
        <div className="container">
          <p className="kicker">Editions</p>
          <h1>Loading editions…</h1>
        </div>
      </section>
    );
  }

  if (!next) {
    return (
      <section className="ed-empty">
        <div className="container">
          <p className="kicker">Editions</p>
          <h1>No edition is on sale right now.</h1>
          <p>The next date will appear here the moment it is confirmed.</p>
          <Link className="cta cta-purple" to="/editions/past">
            Browse past editions
          </Link>
        </div>
      </section>
    );
  }

  const sold = next.capacity !== null && next.spotsLeft !== null ? next.capacity - next.spotsLeft : null;
  const dateLabel = longDate(next.date);
  const sub = editionSub(next);
  const address = metaText(next.meta, 'address');
  const landmark = metaText(next.meta, 'landmark');
  const directionsUrl = metaText(next.meta, 'directionsUrl');
  const mapUrl = metaText(next.meta, 'mapUrl');
  const flyer = metaText(next.meta, 'flyer');
  const mapSearch = mapQuery(next.venue, address);
  const mapImage = mapUrl && isMapImage(mapUrl) ? mapUrl : '';
  const mapFrame = mapImage ? '' : (mapUrl ? mapEmbed(mapUrl) : '') || mapsEmbedUrl(mapSearch);
  const directionsHref = directionsUrl || mapsSearchUrl(mapSearch);
  const hasVenueDetails = Boolean(address || landmark || directionsHref || mapImage || mapFrame);
  const hasRows = Boolean(dateLabel || next.venue || next.price !== null);
  const seatsLabel =
    next.capacity !== null && next.spotsLeft !== null ? `${next.spotsLeft} of ${next.capacity} seats left` : null;
  const hasTicketBar = Boolean(seatsLabel || next.tix_africa_url);

  return (
    <>
      <section className="ed-hero" aria-labelledby="ed-title">
        <div className="ed-hero-info">
          <div className="ed-hero-top">
            <p className="ed-kicker" data-rv="up" style={revealDelay(220)}>
              Side A Lagos <span>/ Edition {next.idx}, {next.kind === 'virtual' ? 'online' : 'in person'}</span>
            </p>
            <h1 id="ed-title" className="ed-title" data-rv="up" style={revealDelay(290)}>
              {String(next.idx).padStart(2, '0')}– {next.name || next.album || `Edition ${String(next.idx).padStart(2, '0')}`}
            </h1>
            {sub ? (
              <p className="ed-sub" data-rv="up" style={revealDelay(360)}>
                {sub}
              </p>
            ) : null}
          </div>

          {hasRows ? (
            <dl className="ed-rows">
              {dateLabel ? (
                <div data-rv="up" style={revealDelay(430)}>
                  <dt>Date</dt>
                  <dd>{dateLabel}</dd>
                </div>
              ) : null}
              {next.venue ? (
                <div data-rv="up" style={revealDelay(500)}>
                  <dt>Where</dt>
                  <dd>{next.venue}</dd>
                </div>
              ) : null}
              {next.price !== null ? (
                <div data-rv="up" style={revealDelay(570)}>
                  <dt>Ticket</dt>
                  <dd>{naira(next.price)}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          {hasTicketBar ? (
            <div className="ed-ticket-bar" data-rv="up" style={revealDelay(720)}>
              <div className="ed-ticket-meta">
                {seatsLabel ? <span>{seatsLabel}</span> : null}
                {next.tix_africa_url ? <span>Sold on Tix Africa</span> : null}
              </div>
              <div className="ed-ticket-row">
                {sold !== null && next.capacity !== null ? (
                  <SeatWave sold={sold} capacity={next.capacity} />
                ) : null}
                {next.tix_africa_url ? (
                  <a className="cta cta-solid" href={next.tix_africa_url} target="_blank" rel="noopener noreferrer">
                    Get tickets
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="ed-hero-media" data-rv="wipe">
          {flyer ? (
            <img
              className="ed-hero-flyer"
              src={photoSrc(flyer)}
              alt={`Flyer for ${next.name || `edition ${next.idx}`}`}
            />
          ) : (
            <>
              <video
                className="ed-hero-video"
                src={HERO_VIDEO}
                poster={HERO_POSTER}
                autoPlay
                muted
                loop
                playsInline
                preload="auto"
                aria-label="A guest listening on headphones with her eyes closed"
              />
              <span className="ed-hero-scrim" aria-hidden="true" />
              <Link className="ed-recap" to="/editions/past">
                <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 4v16l14-8z" fill="currentColor" />
                </svg>
                Watch the recap
              </Link>
            </>
          )}
        </div>
      </section>

      <SealedStatement />

      <EditionBoards editionId={next.id} editionIdx={next.idx} />

      {hasVenueDetails ? (
        <section className="ed-where" aria-labelledby="ed-where-h">
          <div className="container ed-where-grid">
            <div className="ed-where-card" data-rv="up">
              <h2 id="ed-where-h">{next.venue ? `Getting to ${next.venue}.` : 'Getting there.'}</h2>
              {address ? <p className="ed-address">{address}</p> : null}
              {landmark ? (
                <div className="ed-landmark">
                  <strong>Landmark</strong>
                  <span>{landmark}</span>
                </div>
              ) : null}
              <div className="ed-where-actions">
                {directionsHref ? (
                  <a className="cta cta-purple" href={directionsHref} target="_blank" rel="noopener noreferrer">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z" />
                      <circle cx="12" cy="10" r="2.5" />
                    </svg>
                    Open in Google Maps
                  </a>
                ) : null}
                {address ? (
                  <button
                    type="button"
                    className="cta cta-outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(address);
                    }}
                  >
                    Copy address
                  </button>
                ) : null}
              </div>
            </div>
            {mapImage ? (
              <div className="ed-map" data-rv="mask" style={revealDelay(120)}>
                <img src={mapImage} alt={`Map to ${next.venue || 'the venue'}`} />
              </div>
            ) : mapFrame ? (
              <div className="ed-map" data-rv="mask" style={revealDelay(120)}>
                <iframe
                  className="ed-map-frame"
                  src={mapFrame}
                  title={`Map of ${address || next.venue || 'the venue'}`}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {site && site.faq.length > 0 ? (
        <section className="ed-faq" aria-labelledby="ed-faq-h">
          <div className="container ed-faq-inner">
            <h2 id="ed-faq-h" data-rv="up">Questions.</h2>
            {site.faq.map((item, i) => (
              <details key={item.question} open={i === 0} data-rv="up" style={revealDelay(90 + i * 60)}>
                <summary>
                  {item.question}<span aria-hidden="true">+</span>
                </summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ) : null}

      <section className="ed-room" aria-labelledby="ed-room-h">
        <div className="container">
          <div className="section-head">
            <h2 id="ed-room-h" className="section-h2" data-rv="up">
              {roomEdition ? `The room at edition ${roomEdition}.` : 'The room.'}
            </h2>
            <Link className="link-arrow" to="/editions/past" data-rv="up" style={revealDelay(75)}>
              Browse past editions <Arrow />
            </Link>
          </div>
          {roomPhotos === null ? (
            <p className="ed-room-empty">Loading room photos…</p>
          ) : roomPhotos.length === 0 ? (
            <p className="ed-room-empty">Photos from the room land here after each edition.</p>
          ) : (
            <div className="ed-room-grid">
              {roomPhotos.slice(0, 3).map((src, i) => (
                <div
                  key={src}
                  className={i === 0 ? 'ed-room-main' : 'ed-room-side'}
                  data-rv="mask"
                  style={revealDelay(120 + i * 105)}
                >
                  <img src={src} alt={`Side A guests, photo ${i + 1}`} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {more.length > 0 ? (
        <section className="ed-next" aria-labelledby="ed-next-h">
          <div className="container">
            <h2 id="ed-next-h" className="section-h2" data-rv="up">
              Coming up next.
            </h2>
            <div className="ed-next-grid">
              {more.map((e, i) => {
                const details = [longDate(e.date), e.venue, e.price !== null ? naira(e.price) : null].filter(Boolean);
                return (
                  <article key={e.id} className="ed-next-card" data-rv="up" style={revealDelay(90 + i * 90)}>
                    <span className="ed-next-tag">
                      Edition {e.idx}, {e.kind === 'virtual' ? 'online' : 'in person'}
                    </span>
                    <h3>{e.name || e.album || `Edition ${String(e.idx).padStart(2, '0')}`}</h3>
                    {details.length > 0 ? <p>{details.join(' · ')}</p> : null}
                    {e.tix_africa_url ? (
                      <a className="link-arrow" href={e.tix_africa_url} target="_blank" rel="noopener noreferrer">
                        Get tickets <Arrow />
                      </a>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}
    </>
  );
}
