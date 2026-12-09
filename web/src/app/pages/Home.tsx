import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../../lib/api.js';
import type { EditionsPage, HomeData, Song, UpdateItem } from '../../lib/types.js';
import { naira } from '../../lib/format.js';
import { metaPhotos, photoSrc } from '../../lib/content.js';
import { useYouTubePlayer } from '../../lib/youtube.js';
import { revealDelay } from '../reveal.js';

const HERO_VIDEO = '/design/hero.mp4';
const HERO_POSTER = '/design/hero-poster.jpg';

type SongView = Pick<Song, 'title' | 'artist' | 'picked_by' | 'note'> & {
  youtube_url: string | null;
  image_url: string | null;
};

interface UpdateView {
  id: string;
  date: string;
  title: string;
  description: string;
  source: string;
  source_url: string | null;
}

// Null when the field is missing, so the page does not invent placeholder copy.
function longDate(s: string | null): string | null {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

function shortDateLabel(s: string): string {
  try {
    return new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return s;
  }
}

function updateCta(source: string): string {
  if (source === 'instagram') return 'Watch on Instagram';
  if (source === 'youtube') return 'Watch on YouTube';
  if (source === 'twitter_spaces') return 'Listen on X';
  return 'Read update';
}

function Arrow(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function UpdateCard({ u, delay = 0 }: { u: UpdateView; delay?: number }): React.ReactElement {
  const inner = (
    <>
      <span className="update-card-date">{shortDateLabel(u.date)}</span>
      <span className="update-card-title">{u.title}</span>
      <span className="update-card-desc">{u.description}</span>
      <span className="update-card-cta">
        {updateCta(u.source)} <Arrow />
      </span>
    </>
  );
  if (u.source_url) {
    return (
      <a className="update-card" href={u.source_url} target="_blank" rel="noopener noreferrer" data-rv="up" style={revealDelay(delay)}>
        {inner}
      </a>
    );
  }
  return (
    <Link className="update-card" to="/updates" data-rv="up" style={revealDelay(delay)}>
      {inner}
    </Link>
  );
}

export function HomePage(): React.ReactElement {
  const [home, setHome] = useState<HomeData | null>(null);
  const [homeReady, setHomeReady] = useState(false);
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [songReady, setSongReady] = useState(false);
  const [updates, setUpdates] = useState<UpdateItem[] | null>(null);
  const [roomPhotos, setRoomPhotos] = useState<string[] | null>(null);
  const [notified, setNotified] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const homeReq = get<HomeData>('/api/home')
      .then((h) => {
        if (!cancelled) setHome(h);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHomeReady(true);
      });
    // Home carries the now-spinning song, but fall back to the songs list so
    // a current song still shows if none is flagged as current.
    const songsReq = get<{ songs: Song[] }>('/api/songs')
      .then((d) => {
        if (!cancelled) setSongs(d.songs);
      })
      .catch(() => {
        if (!cancelled) setSongs([]);
      });
    void Promise.allSettled([homeReq, songsReq]).then(() => {
      if (!cancelled) setSongReady(true);
    });
    void get<{ updates: UpdateItem[] }>('/api/updates')
      .then((d) => {
        if (!cancelled) setUpdates(d.updates);
      })
      .catch(() => {
        if (!cancelled) setUpdates([]);
      });
    // Room photos live on the newest past edition's meta.
    void get<EditionsPage>('/api/editions?status=past&page=1&limit=1')
      .then((d) => {
        if (!cancelled) setRoomPhotos(metaPhotos(d.editions[0]?.meta).map(photoSrc));
      })
      .catch(() => {
        if (!cancelled) setRoomPhotos([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const currentSong = songs?.find((s) => s.is_current) ?? songs?.[0] ?? null;
  const song: SongView | null = home?.nowSpinning
    ? {
        title: home.nowSpinning.title,
        artist: home.nowSpinning.artist,
        picked_by: home.nowSpinning.picked_by,
        note: home.nowSpinning.note,
        youtube_url: home.nowSpinning.youtube_url ?? home.nowSpinning.link ?? null,
        image_url: home.nowSpinning.image_url ?? null,
      }
    : currentSong
      ? {
          title: currentSong.title,
          artist: currentSong.artist,
          picked_by: currentSong.picked_by,
          note: currentSong.note,
          youtube_url: currentSong.youtube_url ?? currentSong.link ?? null,
          image_url: currentSong.image_url,
        }
      : null;

  const edition = home?.nextEdition ?? null;
  const editionSub = edition ? (edition.album && edition.artist ? `${edition.album} by ${edition.artist}` : edition.album) : null;
  const editionDate = edition ? longDate(edition.date) : null;
  const hasEditionRows = edition ? Boolean(editionDate || edition.venue || edition.price !== null) : false;

  const updateList: UpdateView[] = (updates ?? []).slice(0, 3);

  const yt = useYouTubePlayer(song?.youtube_url ?? null);

  return (
    <>
      {/* HERO: full-bleed looping video, tagline and two ways in */}
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-media" data-rv="zoom">
          <video
            className="home-hero-video"
            src={HERO_VIDEO}
            poster={HERO_POSTER}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            aria-hidden="true"
          />
        </div>
        <div className="home-hero-scrim" aria-hidden="true" />
        <div className="home-hero-inner">
          <h1 id="home-title" className="home-hero-title" data-rv="up" style={revealDelay(375)}>
            Find your frequency.
          </h1>
          <div className="home-hero-ctas" data-rv="up" style={revealDelay(525)}>
            <Link className="cta cta-solid" to="/song">
              Vote for next week&apos;s song
            </Link>
            <Link className="cta cta-ghost" to="/editions">
              See the next edition
            </Link>
          </div>
        </div>
      </section>

      {/* SONG OF THE WEEK */}
      <section className="home-section" aria-labelledby="song-h">
        <div className="container">
          {song ? (
            <div className="song-grid">
              <div className="song-photo">
                {song.image_url ? (
                  <img src={song.image_url} alt={`Artist photo for ${song.title}`} />
                ) : (
                  <span className="song-photo-fallback" aria-hidden="true">
                    {song.title.slice(0, 1)}
                  </span>
                )}
              </div>
              <div className="song-info">
                <p className="kicker">Song of the week</p>
                <h2 id="song-h" className="song-title">
                  {song.title} {yt.toggle}
                </h2>
                <p className="song-artist">{song.artist}</p>
                <p className="song-desc">{song.note}</p>
                {yt.embed}
                <p className="song-picked">
                  Picked by <strong>{song.picked_by}</strong>
                </p>
                <div className="song-actions">
                  <Link className="link-arrow" to="/song">
                    React and comment <Arrow />
                  </Link>
                </div>
              </div>
            </div>
          ) : !songReady ? (
            <p className="home-empty">Loading the song of the week…</p>
          ) : (
            <div className="song-empty">
              <p className="kicker">Song of the week</p>
              <h2 id="song-h" className="song-title">
                The next pick lands soon.
              </h2>
              <p className="song-desc">
                The community is voting on next week&apos;s song right now. Add your pick or vote on the board.
              </p>
              <div className="song-actions">
                <Link className="link-arrow" to="/song">
                  Go to the board <Arrow />
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* NEXT EDITION */}
      <section className="home-section edition-band" aria-labelledby="next-h">
        <div className="container">
          {!homeReady ? (
            <p className="home-empty home-empty-light">Loading the next edition…</p>
          ) : edition ? (
            <div className="edition-feature">
              <span className="edition-glow" aria-hidden="true" />
              <div className="edition-feature-inner">
                <p className="kicker kicker-light" data-rv="up">
                  Next edition, in person
                </p>
                <h2 id="next-h" className="edition-title" data-rv="up" style={revealDelay(60)}>
                  {String(edition.idx).padStart(2, '0')}–{' '}
                  {edition.name || edition.album || `Edition ${String(edition.idx).padStart(2, '0')}`}
                </h2>
                {editionSub ? (
                  <p className="edition-sub" data-rv="up" style={revealDelay(105)}>
                    {editionSub}
                  </p>
                ) : null}
                {hasEditionRows ? (
                  <dl className="edition-dl" data-rv="up" style={revealDelay(150)}>
                    {editionDate ? (
                      <div>
                        <dt>Date</dt>
                        <dd>{editionDate}</dd>
                      </div>
                    ) : null}
                    {edition.venue ? (
                      <div>
                        <dt>Where</dt>
                        <dd>{edition.venue}</dd>
                      </div>
                    ) : null}
                    {edition.price !== null ? (
                      <div>
                        <dt>Ticket</dt>
                        <dd>{naira(edition.price)}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
                {edition.tix_africa_url ? (
                  <div className="edition-cta" data-rv="up" style={revealDelay(240)}>
                    <a className="cta cta-solid" href={edition.tix_africa_url} target="_blank" rel="noopener noreferrer">
                      Get tickets
                    </a>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="edition-feature">
              <div className="edition-feature-inner">
                <p className="kicker kicker-light">Next edition</p>
                <h2 id="next-h" className="edition-title">
                  The next date is being planned.
                </h2>
                <p className="edition-sub">Join the list below and we will message you the moment tickets open.</p>
                <div className="edition-cta">
                  <Link className="cta cta-solid" to="/editions/past">
                    Browse past editions
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* INSIDE THE ROOM */}
      <section className="home-section" aria-labelledby="room-h">
        <div className="container">
          <div className="section-head">
            <h2 id="room-h" className="section-h2" data-rv="up">
              Inside the room.
            </h2>
            <Link className="link-arrow" to="/editions/past" data-rv="up" style={revealDelay(80)}>
              Browse past editions <Arrow />
            </Link>
          </div>
          {roomPhotos === null ? (
            <p className="home-empty">Loading room photos…</p>
          ) : roomPhotos.length === 0 ? (
            <p className="home-empty">Photos from the room land here after each edition.</p>
          ) : (
            <div className="room-grid">
              {roomPhotos.slice(0, 3).map((src, i) => (
                <div className="room-photo" key={src} data-rv="mask" style={revealDelay(i * 100)}>
                  <img src={src} alt={`Side A guests, photo ${i + 1}`} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* LATEST UPDATES */}
      <section className="home-section updates-band" aria-labelledby="upd-h">
        <div className="container">
          <div className="section-head">
            <h2 id="upd-h" className="section-h2" data-rv="up">
              Latest updates.
            </h2>
            <Link className="link-arrow" to="/updates" data-rv="up" style={revealDelay(80)}>
              See all updates <Arrow />
            </Link>
          </div>
          {updates === null ? (
            <p className="home-empty">Loading updates…</p>
          ) : updateList.length === 0 ? (
            <p className="home-empty">Updates land here as they happen.</p>
          ) : (
            <div className="updates-grid">
              {updateList.map((u) => (
                <UpdateCard key={u.id} u={u} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* STAY IN THE LOOP */}
      <section className="home-section" aria-labelledby="loop-h">
        <div className="container">
          <div className="loop-card" data-rv="up">
            <div>
              <h2 id="loop-h" className="loop-title">
                Hear about the next date first.
              </h2>
              <p className="loop-sub">Seats go fast. We will message you the moment tickets open.</p>
            </div>
            <form
              className="loop-form"
              onSubmit={(e) => {
                e.preventDefault();
                setNotified(true);
              }}
            >
              <label htmlFor="loop-email">Email address</label>
              <div className="loop-row">
                <input id="loop-email" type="email" placeholder="you@example.com" autoComplete="email" required />
                <button type="submit" className="cta cta-solid">
                  Notify me
                </button>
              </div>
              {notified ? <p className="loop-note">Thank you. We will let you know.</p> : null}
            </form>
          </div>
        </div>
      </section>
    </>
  );
}
