import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api, fingerprint, get, post } from '../../lib/api.js';
import type { BoardEntry, SiteSettings, Song } from '../../lib/types.js';
import { useYouTubePlayer } from '../../lib/youtube.js';
import { revealDelay } from '../reveal.js';
import { SignInButton, displayNameFromToken, readToken, useSignedIn } from '../../components/SignInButton.js';
import { Spinner } from '../../components/Spinner.js';

type ReactionKind = 'repeat' | 'needed' | 'skip';

function countdownLabel(closesAt: string | null, now: number): string {
  if (!closesAt) return 'Closes weekly';
  const end = new Date(closesAt).getTime();
  if (Number.isNaN(end)) return 'Closes weekly';
  const diff = end - now;
  if (diff <= 0) return 'Voting is closed';
  const mins = Math.floor(diff / 60000);
  const days = Math.floor(mins / 1440);
  const hrs = Math.floor((mins % 1440) / 60);
  const rem = mins % 60;
  if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'}, ${hrs} hrs`;
  if (hrs > 0) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}, ${rem} mins`;
  return `${rem} ${rem === 1 ? 'min' : 'mins'}`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function Arrow(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SA';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function RecordDisc({ closesAt }: { closesAt: string | null }): React.ReactElement {
  const now = useNow(Boolean(closesAt));
  const label = countdownLabel(closesAt, now);
  return (
    <div className="record" aria-hidden="true">
      <div className="record-grooves" />
      <div className="record-shine" />
      <svg className="record-ring" viewBox="0 0 440 440" width="440" height="440">
        <defs>
          <path id="community-ring" d="M 220,220 m -194,0 a 194,194 0 1,1 388,0 a 194,194 0 1,1 -388,0" />
        </defs>
        <text fill="#d6cce3" fontFamily="Space Grotesk, sans-serif" fontSize="13" fontWeight="600" letterSpacing="5">
          <textPath href="#community-ring" textLength="1211">
            RECOMMEND · VOTE · LISTEN TOGETHER · RECOMMEND · VOTE · LISTEN TOGETHER ·
          </textPath>
        </text>
      </svg>
      <div className="record-center">
        <strong>
          Voting
          <br />
          {label === 'Voting is closed' ? 'is closed' : 'is open'}
        </strong>
        <span>{label === 'Voting is closed' ? 'This week has ended' : label}</span>
      </div>
    </div>
  );
}

function FeaturedSong({ song }: { song: Song }): React.ReactElement {
  const [counts, setCounts] = useState({
    repeat: song.reaction_repeat,
    needed: song.reaction_needed,
    skip: song.reaction_skip,
  });
  const [active, setActive] = useState<Partial<Record<ReactionKind, boolean>>>({});
  const [comments, setComments] = useState(song.comments);
  const [roomOpen, setRoomOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(false);
  const signedIn = useSignedIn();
  const authRef = useRef<HTMLDivElement>(null);
  const yt = useYouTubePlayer(song.youtube_url);

  useEffect(() => {
    if (signedIn) setNeedsAuth(false);
  }, [signedIn]);

  const react = (kind: ReactionKind): void => {
    const wasActive = active[kind] ?? false;
    setActive((p) => ({ ...p, [kind]: !wasActive }));
    setCounts((c) => ({ ...c, [kind]: c[kind] + (wasActive ? -1 : 1) }));
    try {
      const fp = fingerprint();
      void fetch(`/api/songs/${song.id}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-fingerprint': fp },
        body: JSON.stringify({ kind }),
      })
        .then((res) => {
          if (!res.ok) throw new Error('reaction failed');
        })
        .catch(() => {
          setActive((p) => ({ ...p, [kind]: wasActive }));
          setCounts((c) => ({ ...c, [kind]: c[kind] + (wasActive ? 1 : -1) }));
        });
    } catch {
      /* offline */
    }
  };

  const promptAuth = (): void => {
    setNeedsAuth(true);
    setRoomOpen(true);
    requestAnimationFrame(() => authRef.current?.scrollIntoView({ block: 'nearest' }));
  };

  const submitComment = (): void => {
    const text = draft.trim();
    if (!text || commenting) return;
    if (!readToken()) {
      promptAuth();
      return;
    }
    setNeedsAuth(false);
    setCommenting(true);
    const localId = `local-${Date.now()}`;
    const optimistic = {
      id: localId,
      song_id: song.id,
      who: displayNameFromToken(readToken()) ?? 'You',
      text,
      created_at: new Date().toISOString(),
    };
    setComments((c) => [...c, optimistic]);
    setDraft('');
    void post<{ comment: { id: string; who: string } }>(`/api/songs/${song.id}/comments`, { text }, { auth: true })
      .then((res) => {
        if (!res.ok) {
          if (res.status === 401) {
            setComments((c) => c.filter((x) => x.id !== localId));
            setDraft(text);
            promptAuth();
            return;
          }
          throw new Error('comment failed');
        }
        const serverWho = res.body.comment.who;
        setComments((c) => c.map((x) => (x.id === localId ? { ...x, id: res.body.comment.id, who: serverWho } : x)));
      })
      .catch(() => {
        setComments((c) => c.filter((x) => x.id !== localId));
        setDraft(text);
      })
      .finally(() => setCommenting(false));
  };

  return (
    <section className="community-song" aria-labelledby="now-h">
      <div className="container">
        <div className="song-grid">
          <div className="song-photo" data-rv="mask">
            {song.image_url ? (
              <img src={song.image_url} alt={`Artist photo for ${song.title}`} />
            ) : (
              <span className="song-photo-fallback" aria-hidden="true">
                {song.title.slice(0, 1)}
              </span>
            )}
          </div>
          <div className="song-info">
            <p className="kicker" data-rv="up" style={revealDelay(60)}>
              Song of the week
            </p>
            <h2 id="now-h" className="song-title" data-rv="up" style={revealDelay(130)}>
              {song.title} {yt.toggle}
            </h2>
            <p className="song-artist" data-rv="up" style={revealDelay(200)}>
              {song.artist}
            </p>
            <p className="song-desc" data-rv="up" style={revealDelay(270)}>
              &ldquo;{song.note}&rdquo;
            </p>
            <div className="picked-by">
              <span className="avatar" aria-hidden="true">
                {initials(song.picked_by)}
              </span>
              <span>
                Picked by <strong>{song.picked_by}</strong>
              </span>
            </div>
            {yt.embed}
            <div className="land">
              <p className="land-label">How does it land?</p>
              <div className="chips" role="group" aria-label="React to this song">
                {(
                  [
                    ['repeat', 'On repeat'],
                    ['needed', 'Needed this'],
                    ['skip', 'Not for me'],
                  ] as [ReactionKind, string][]
                ).map(([kind, label]) => (
                  <button
                    key={kind}
                    type="button"
                    className={`chip${active[kind] ? ' active' : ''}`}
                    aria-pressed={active[kind] ?? false}
                    onClick={() => react(kind)}
                  >
                    {label} <span>{counts[kind]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="room-thinks" data-rv="up" style={revealDelay(120)}>
          <button
            type="button"
            className="room-thinks-head"
            aria-expanded={roomOpen}
            aria-controls="room-comments"
            onClick={() => setRoomOpen((v) => !v)}
          >
            <span>What the room thinks.</span>
            <span className="room-thinks-meta">
              {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
              <span className={`room-chev${roomOpen ? ' open' : ''}`} aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </span>
            </span>
          </button>
          {roomOpen ? (
            <div id="room-comments" className="room-comments">
              <form
                className="comment-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitComment();
                }}
              >
                <label htmlFor="c-comment" className="visually-hidden">
                  Add a comment
                </label>
                <input
                  id="c-comment"
                  type="text"
                  placeholder="Add a comment"
                  value={draft}
                  disabled={commenting}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={() => {
                    if (!readToken()) setNeedsAuth(true);
                  }}
                />
                <button type="submit" className="cta cta-purple" disabled={commenting} aria-busy={commenting}>
                  {commenting ? <Spinner /> : null} Post
                </button>
              </form>
              {needsAuth ? (
                <div ref={authRef} className="auth-prompt">
                  <p>Sign in to comment and join the conversation.</p>
                  <SignInButton contextLabel="commenting" />
                </div>
              ) : null}
              <ul className="comment-grid">
                {comments.map((c) => (
                  <li key={c.id}>
                    <span className="comment-head">
                      <span className="avatar" aria-hidden="true">
                        {initials(c.who)}
                      </span>
                      <strong>{c.who}</strong>
                    </span>
                    <span className="comment-text">{c.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function VoteBoard({ closesAt }: { closesAt: string | null }): React.ReactElement {
  const [board, setBoard] = useState<BoardEntry[] | null>(null);
  const [index, setIndex] = useState(0);
  const [voted, setVoted] = useState<Set<string>>(new Set());
  const [voting, setVoting] = useState<string | null>(null);
  const [authEntryId, setAuthEntryId] = useState<string | null>(null);
  const signedIn = useSignedIn();
  const authRef = useRef<HTMLDivElement>(null);
  const dragX = useRef<number | null>(null);
  const dragMoved = useRef(false);
  const validClosesAt = closesAt && !Number.isNaN(new Date(closesAt).getTime()) ? closesAt : null;
  const now = useNow(Boolean(validClosesAt));
  const closesLabel = countdownLabel(validClosesAt, now);
  const closed = validClosesAt ? new Date(validClosesAt).getTime() <= now : false;

  useEffect(() => {
    void get<{ board: BoardEntry[] }>('/api/board')
      .then((d) => setBoard(d.board))
      .catch(() => setBoard([]));
  }, []);

  useEffect(() => {
    if (signedIn) setAuthEntryId(null);
  }, [signedIn]);

  const current = board && board.length > 0 ? board[Math.min(index, board.length - 1)] : null;

  const vote = (direction: 'up' | 'down'): void => {
    if (!current || voting || closed) return;
    if (!readToken()) {
      setAuthEntryId(current.id);
      requestAnimationFrame(() => authRef.current?.scrollIntoView({ block: 'nearest' }));
      return;
    }
    setAuthEntryId(null);
    setVoting(current.id);
    void api(`/api/board/${current.id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ direction }),
      auth: true,
    }).then((res) => {
      setVoting(null);
      if (!res.ok) {
        if (res.status === 401) {
          setAuthEntryId(current.id);
          requestAnimationFrame(() => authRef.current?.scrollIntoView({ block: 'nearest' }));
          return;
        }
        alert((res.body as { error?: string }).error ?? 'Vote failed');
        return;
      }
      if (direction === 'up') setVoted((v) => new Set(v).add(current.id));
      void get<{ board: BoardEntry[] }>('/api/board')
        .then((d) => setBoard(d.board))
        .catch(() => {});
    });
  };

  if (board === null) {
    return (
      <section id="board" className="community-board" aria-labelledby="board-h">
        <div className="container">
          <div className="board-head" data-rv="up">
            <div>
              <p className="kicker">Top 12 this week</p>
              <h2 id="board-h" className="section-h2">
                Vote for next week&apos;s song.
              </h2>
            </div>
          </div>
          <p className="board-empty">Loading the board…</p>
        </div>
      </section>
    );
  }

  if (!current) {
    return (
      <section id="board" className="community-board" aria-labelledby="board-h">
        <div className="container">
          <div className="board-head" data-rv="up">
            <div>
              <p className="kicker">Top 12 this week</p>
              <h2 id="board-h" className="section-h2">
                Vote for next week&apos;s song.
              </h2>
              <p className="board-lede">
                The board is empty right now. Recommend a track and it lands here for everyone to vote on.
              </p>
            </div>
          </div>
          <Link className="cta cta-solid" to="/submit">
            Recommend a track
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section id="board" className="community-board" aria-labelledby="board-h">
      <div className="container">
        <div className="board-head" data-rv="up">
          <div>
            <p className="kicker">Top 12 this week</p>
            <h2 id="board-h" className="section-h2">
              Vote for next week&apos;s song.
            </h2>
            <p className="board-lede">
              Browse the 12 songs on the board and vote for the ones you want. The top track when voting closes becomes
              next week&apos;s song.
            </p>
          </div>
          <span className="board-clock">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2.5M9 2h6" />
            </svg>
            {closed ? 'Voting is closed' : validClosesAt ? `Voting closes in ${closesLabel}` : 'Voting closes weekly'}
          </span>
        </div>

        <div
          className="coverflow"
          data-rv="up"
          style={revealDelay(90)}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            dragX.current = e.clientX;
            dragMoved.current = false;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (dragX.current === null) return;
            const dx = e.clientX - dragX.current;
            if (Math.abs(dx) < 44) return;
            dragMoved.current = true;
            setIndex((i) => (i + (dx < 0 ? 1 : -1) + board.length) % board.length);
            dragX.current = e.clientX;
          }}
          onPointerUp={() => {
            dragX.current = null;
          }}
          onPointerCancel={() => {
            dragX.current = null;
          }}
        >
          {board.map((e, i) => {
            const offset = i - index;
            const abs = Math.abs(offset);
            const visible = abs <= 2;
            return (
              <button
                key={e.id}
                type="button"
                className="flow-card"
                aria-label={`${e.track} by ${e.name}`}
                aria-current={offset === 0}
                tabIndex={offset === 0 ? 0 : -1}
                onClick={() => {
                  if (dragMoved.current) {
                    dragMoved.current = false;
                    return;
                  }
                  setIndex(i);
                }}
                style={{
                  display: visible ? 'flex' : 'none',
                  transform: `translateX(${offset * 54}%) scale(${1 - abs * 0.14}) rotateY(${offset * -14}deg) translateZ(${-abs * 60}px)`,
                  zIndex: 10 - abs,
                  opacity: visible ? 1 - abs * 0.22 : 0,
                  filter: abs === 2 ? 'blur(1px)' : 'none',
                  pointerEvents: visible ? 'auto' : 'none',
                }}
              >
                <span className={`flow-art art-${i % 4}`}>
                  <span className="flow-initial">{e.track.slice(0, 1)}</span>
                </span>
                <span className="flow-body">
                  <strong title={e.track}>{e.track}</strong>
                  <span>{e.name}</span>
                  <span className="flow-rank">
                    #{i + 1} <span aria-hidden="true">·</span> {e.upvotes} {e.upvotes === 1 ? 'vote' : 'votes'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="flow-by">
          Recommended by <strong>{current.name}</strong>
        </p>

        <div className="flow-controls" data-rv="up" style={revealDelay(140)}>
          <button type="button" aria-label="Previous song" className="flow-nav" onClick={() => setIndex((i) => (i + board.length - 1) % board.length)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <button type="button" aria-label={`Not for me: ${current.track}`} className="flow-down" onClick={() => vote('down')} disabled={closed}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: 'rotate(180deg)' }}>
              <path d="M7 11v9H4.5A1.5 1.5 0 013 18.5v-6A1.5 1.5 0 014.5 11H7z" />
              <path d="M7 11l3.6-7.2A2 2 0 0114.3 5l-.8 4.5h5.6a2 2 0 012 2.4l-1.3 6.5A2 2 0 0117.8 20H7" />
            </svg>
          </button>
          <button type="button" className="flow-up" onClick={() => vote('up')} disabled={voting === current.id || closed}>
            {voting === current.id ? <Spinner /> : null}
            {closed ? 'Voting closed' : voted.has(current.id) ? 'Voted' : 'Vote'}
          </button>
          <button type="button" aria-label="Next song" className="flow-nav" onClick={() => setIndex((i) => (i + 1) % board.length)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
        {authEntryId === current.id ? (
          <div ref={authRef} className="auth-prompt flow-auth">
            <p>Sign in to vote. Your pick counts.</p>
            <SignInButton contextLabel="voting" />
          </div>
        ) : null}
        <p className="flow-count" data-rv="up" style={revealDelay(180)}>
          You&apos;ve voted for <strong>{voted.size}</strong> of {board.length}
        </p>
      </div>
    </section>
  );
}

export function SongPage(): React.ReactElement {
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [site, setSite] = useState<SiteSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    void get<{ songs: Song[] }>('/api/songs')
      .then((d) => {
        if (!cancelled) setSongs(d.songs);
      })
      .catch(() => {
        if (!cancelled) setSongs([]);
      });
    void get<SiteSettings>('/api/site')
      .then((d) => {
        if (!cancelled) setSite(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const current = songs?.find((s) => s.is_current) ?? songs?.[0] ?? null;
  const others = current ? (songs ?? []).filter((s) => s.id !== current.id) : [];
  const pastPicks = others.slice(0, 4).map((s) => ({
    title: s.title,
    artist: s.artist,
    by: s.picked_by,
    href: s.youtube_url ?? null,
  }));
  const closesAt = site?.voteClosesAt ?? null;

  return (
    <>
      <section className="community-hero" aria-labelledby="c-title">
        <div className="community-hero-glow" aria-hidden="true" />
        <div className="container community-hero-grid">
          <div>
            <h1 id="c-title" data-rv="up">
              Pick the music with us.
            </h1>
            <p className="community-lede" data-rv="up" style={revealDelay(90)}>
              Every week the community recommends tracks and votes on the board. The winner becomes next week&apos;s
              song.
            </p>
            <div className="community-ctas" data-rv="up" style={revealDelay(180)}>
              <Link className="cta cta-solid" to="/submit">
                Recommend a track
              </Link>
              <a className="cta cta-ghost" href="#board">
                Vote on the board
              </a>
            </div>
          </div>
          <RecordDisc closesAt={closesAt} />
        </div>
      </section>

      {current ? (
        <FeaturedSong song={current} />
      ) : songs === null ? (
        <section className="community-song" aria-live="polite">
          <div className="container">
            <p className="home-empty">Loading the song of the week…</p>
          </div>
        </section>
      ) : (
        <section className="community-song">
          <div className="container song-empty">
            <p className="kicker">Song of the week</p>
            <h2 className="song-title">The next pick lands soon.</h2>
            <p className="song-desc">
              The community is voting on next week&apos;s song right now. Add your pick or vote on the board.
            </p>
            <div className="song-actions">
              <Link className="link-arrow" to="/submit">
                Recommend a track <Arrow />
              </Link>
            </div>
          </div>
        </section>
      )}
      <VoteBoard closesAt={closesAt} />

      <section className="community-recommend" aria-labelledby="rec-h">
        <div className="container">
          <div className="recommend-card" data-rv="up">
            <span className="recommend-glow" aria-hidden="true" />
            <p className="kicker kicker-light">Recommend a track</p>
            <h2 id="rec-h">Got a song that fits right now?</h2>
            <p>Paste a link, tell us why, and it goes straight onto the board for everyone to vote on.</p>
            <Link className="cta cta-solid" to="/submit">
              Recommend a track
            </Link>
          </div>
        </div>
      </section>

      <section className="community-past" aria-labelledby="past-h">
        <div className="container">
          <div className="section-head">
            <h2 id="past-h" className="section-h2" data-rv="up">
              Past picks.
            </h2>
          </div>
          {pastPicks.length === 0 ? (
            <p className="home-empty">Past picks appear here after the first week closes.</p>
          ) : (
            <div className="past-picks" data-rv="up" style={revealDelay(140)}>
              {pastPicks.map((p) => {
                const body = (
                  <>
                    <strong>{p.title}</strong>
                    <span>{p.artist}</span>
                    <span className="past-pick-by">
                      By <strong>{p.by}</strong>
                    </span>
                    <span className="past-pick-link">Listen ↗</span>
                  </>
                );
                return p.href ? (
                  <a key={`${p.title}-${p.by}`} className="past-pick" href={p.href} target="_blank" rel="noopener noreferrer">
                    {body}
                  </a>
                ) : (
                  <div key={`${p.title}-${p.by}`} className="past-pick">
                    {body}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
