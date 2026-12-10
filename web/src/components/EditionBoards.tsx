import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, get } from '../lib/api.js';
import { photoSrc } from '../lib/content.js';
import type { EditionSong, EditionSongsPayload } from '../lib/types.js';
import { SignInButton, readToken, useSignedIn } from './SignInButton.js';
import { Spinner } from './Spinner.js';

type BoardKind = 'admin' | 'public';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SA';
  return (parts[0]![0]! + (parts[1]?.[0] ?? '')).toUpperCase();
}

function sortSongs(songs: EditionSong[]): EditionSong[] {
  return [...songs].sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at));
}

function sortPayload(payload: EditionSongsPayload): EditionSongsPayload {
  return { ...payload, admin: sortSongs(payload.admin), public: sortSongs(payload.public) };
}

function scoreLabel(score: number): string {
  return `${score > 0 ? '+' : ''}${score} pts`;
}

function ArrowUp(): React.ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

function ArrowDown(): React.ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

function PlusIcon(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function Chevron({ direction }: { direction: 'left' | 'right' }): React.ReactElement {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={direction === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  );
}

function CloseIcon(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function UploadIcon(): React.ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
    </svg>
  );
}

function AddPickModal({
  editionId,
  editionIdx,
  open,
  onClose,
  onAdded,
}: {
  editionId: string;
  editionIdx: number;
  open: boolean;
  onClose: () => void;
  onAdded: (song: EditionSong) => void;
}): React.ReactElement | null {
  const signedIn = useSignedIn();
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState('');
  const [cover, setCover] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setNeedsAuth(!readToken());
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => titleRef.current?.focus(), 60);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], select:not([disabled])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (signedIn) setNeedsAuth(false);
  }, [signedIn]);

  if (!open) return null;

  const uploadCover = (file: File | undefined): void => {
    if (!file || coverBusy) return;
    if (!readToken()) {
      setNeedsAuth(true);
      setError('Sign in to upload a cover.');
      return;
    }
    setCoverBusy(true);
    setError('');
    const body = new FormData();
    body.append('file', file);
    void api<{ key: string; message?: string }>('/api/edition-picks/cover', {
      method: 'POST',
      auth: true,
      body,
    })
      .then((res) => {
        if (!res.ok) {
          setError(res.body.message ?? 'Could not upload that image.');
          return;
        }
        setCover(res.body.key);
      })
      .catch(() => setError('Could not upload that image. Try again.'))
      .finally(() => {
        setCoverBusy(false);
        if (fileRef.current) fileRef.current.value = '';
      });
  };

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (sending) return;
    if (!readToken()) {
      setNeedsAuth(true);
      return;
    }
    if (!title.trim() || !artist.trim()) {
      setError('Add a song or album and the artist.');
      return;
    }
    setSending(true);
    setError('');
    void api<{ song: EditionSong; error?: string; issues?: { message?: string }[] }>(
      `/api/editions/${editionId}/songs`,
      {
        method: 'POST',
        auth: true,
        body: JSON.stringify({
          title: title.trim(),
          artist: artist.trim(),
          note: note.trim() || null,
          link: link.trim() || null,
          cover_url: cover.trim() || null,
        }),
      },
    )
      .then((res) => {
        if (!res.ok) {
          if (res.status === 401) {
            setNeedsAuth(true);
            setError('Sign in to add your pick.');
            return;
          }
          setError(res.body.issues?.[0]?.message ?? res.body.error ?? 'Could not add that pick.');
          return;
        }
        onAdded(res.body.song);
        setTitle('');
        setArtist('');
        setNote('');
        setLink('');
        setCover('');
        onClose();
      })
      .catch(() => setError('Could not add that pick. Try again.'))
      .finally(() => setSending(false));
  };

  return createPortal(
    <div className="pick-modal-layer" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pick-modal" role="dialog" aria-modal="true" aria-labelledby="pick-modal-title" ref={panelRef}>
        <span className="pick-modal-aura" aria-hidden="true" />
        <span className="pick-modal-ring" aria-hidden="true" />
        <button type="button" className="pick-modal-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <div className="pick-modal-head">
          <p className="kicker">Edition {editionIdx} · room board</p>
          <h2 id="pick-modal-title">Add your pick.</h2>
          <p>
            Put a song or album in front of the room. Your first name shows on the card, and everyone can vote on it.
          </p>
        </div>
        {!signedIn ? (
          <div className="pick-modal-auth">
            <p>Sign in with Google to add a pick. It keeps the room board honest.</p>
            <SignInButton contextLabel="adding a pick" />
          </div>
        ) : (
          <form className="pick-form" onSubmit={submit}>
            <div className="pick-form-grid">
              <label className="pick-field">
                <span>Song or album</span>
                <input
                  ref={titleRef}
                  value={title}
                  maxLength={200}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Optimistic"
                  autoComplete="off"
                />
              </label>
              <label className="pick-field">
                <span>Artist</span>
                <input
                  value={artist}
                  maxLength={200}
                  onChange={(e) => setArtist(e.target.value)}
                  placeholder="e.g. Sounds of Blackness"
                  autoComplete="off"
                />
              </label>
            </div>
            <label className="pick-field">
              <span>Why this one? <em>Optional</em></span>
              <textarea
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="One line for the room."
                rows={3}
              />
            </label>
            <div className="pick-field">
              <span>Album cover <em>Optional</em></span>
              <div className="pick-cover-row">
                <input
                  value={cover}
                  maxLength={500}
                  onChange={(e) => setCover(e.target.value)}
                  placeholder="Paste an image link"
                  autoComplete="off"
                  aria-label="Album cover link"
                />
                <button
                  type="button"
                  className="pick-cover-upload"
                  onClick={() => fileRef.current?.click()}
                  disabled={coverBusy}
                  aria-busy={coverBusy}
                >
                  {coverBusy ? <Spinner /> : <UploadIcon />} {coverBusy ? 'Uploading…' : 'Upload'}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                  hidden
                  onChange={(e) => uploadCover(e.target.files?.[0])}
                />
              </div>
              {cover ? (
                <div className="pick-cover-preview">
                  <img src={photoSrc(cover)} alt="" />
                  <button type="button" onClick={() => setCover('')}>
                    Remove cover
                  </button>
                </div>
              ) : null}
            </div>
            <label className="pick-field">
              <span>Listening link <em>Optional</em></span>
              <input
                value={link}
                type="url"
                onChange={(e) => setLink(e.target.value)}
                placeholder="Spotify, Apple Music or YouTube"
                autoComplete="off"
              />
            </label>
            {needsAuth ? (
              <div className="pick-modal-auth compact">
                <p>Sign in to send this pick.</p>
                <SignInButton contextLabel="adding a pick" />
              </div>
            ) : null}
            {error ? <p className="pick-form-error" role="alert">{error}</p> : null}
            <div className="pick-form-actions">
              <button type="button" className="cta cta-outline" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="cta cta-solid" disabled={sending} aria-busy={sending}>
                {sending ? <Spinner /> : <PlusIcon />} {sending ? 'Adding…' : 'Add to the room board'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}

function PickFlowCard({
  song,
  index,
  offset,
  isAdmin,
  onSelect,
}: {
  song: EditionSong;
  index: number;
  offset: number;
  isAdmin: boolean;
  onSelect: () => void;
}): React.ReactElement {
  const abs = Math.abs(offset);
  const visible = abs <= 2;
  return (
    <button
      type="button"
      className={`pick-flow-card${isAdmin ? ' is-admin' : ''}`}
      aria-label={`${song.title} by ${song.artist}`}
      aria-current={offset === 0}
      tabIndex={offset === 0 ? 0 : -1}
      onClick={onSelect}
      style={{
        display: visible ? 'flex' : 'none',
        transform: `translateX(${offset * 52}%) scale(${1 - abs * 0.12}) rotateY(${offset * -15}deg) translateZ(${-abs * 70}px)`,
        zIndex: 10 - abs,
        opacity: visible ? 1 - abs * 0.22 : 0,
        filter: abs === 2 ? 'blur(1px)' : 'none',
        pointerEvents: visible ? 'auto' : 'none',
      }}
    >
      <span className={`pick-art art-${index % 4}${song.cover_url ? ' has-cover' : ''}`}>
        {song.cover_url ? (
          <img className="pick-art-img" src={photoSrc(song.cover_url)} alt="" loading="lazy" />
        ) : (
          <span className="pick-art-mark">{song.title.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="pick-art-index">{String(index + 1).padStart(2, '0')}</span>
      </span>
      <span className="pick-flow-body">
        <span className="pick-source">{isAdmin ? 'Side A' : 'From the room'}</span>
        <strong className="pick-flow-title">{song.title}</strong>
        <span className="pick-flow-artist">{song.artist}</span>
        {song.note ? <span className="pick-flow-note">“{song.note}”</span> : null}
        <span className="pick-flow-foot">
          <span className="pick-author">
            <span className="pick-avatar" aria-hidden="true">{initials(song.author_name)}</span>
            <span>{song.author_name}</span>
          </span>
          <span className="pick-score">{scoreLabel(song.score)}</span>
        </span>
      </span>
    </button>
  );
}

function BoardColumn({
  kind,
  songs,
  cap,
  onVote,
  votingId,
  canAdd,
  onAdd,
}: {
  kind: BoardKind;
  songs: EditionSong[];
  cap: number;
  onVote: (song: EditionSong, direction: 'up' | 'down') => void;
  votingId: string | null;
  canAdd: boolean;
  onAdd: () => void;
}): React.ReactElement {
  const isAdmin = kind === 'admin';
  const [index, setIndex] = useState(0);
  const dragX = useRef<number | null>(null);
  const dragMoved = useRef(false);
  const full = songs.length >= cap;

  useEffect(() => {
    setIndex((current) => (songs.length === 0 ? 0 : Math.min(current, songs.length - 1)));
  }, [songs.length]);

  const current = songs[Math.min(index, songs.length - 1)] ?? null;
  const step = (direction: 1 | -1): void => {
    if (songs.length < 2) return;
    setIndex((i) => (i + direction + songs.length) % songs.length);
  };

  return (
    <section className={`pick-board ${isAdmin ? 'pick-board-admin' : 'pick-board-public'}`} aria-labelledby={`pick-board-${kind}`}>
      <header className="pick-board-head">
        <div>
          <p className="pick-board-kicker">{isAdmin ? 'Curated by Side A' : 'Picked by attendees'}</p>
          <h3 id={`pick-board-${kind}`}>{isAdmin ? 'Side A picks' : 'From the room'}</h3>
        </div>
        {isAdmin ? null : (
          <div className="pick-board-count">
            <strong>{songs.length}</strong>
            <span>of {cap}</span>
          </div>
        )}
      </header>
      <p className="pick-board-lede">
        {isAdmin
          ? 'Records Side A wants the room to hear. Slots can change from edition to edition.'
          : 'Add what you want on the turntable. Signed-in attendees get one board, ranked by the room.'}
      </p>
      {songs.length > 0 ? (
        <>
          <div
            className="pick-flow"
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
              step(dx < 0 ? 1 : -1);
              dragX.current = e.clientX;
            }}
            onPointerUp={() => {
              dragX.current = null;
            }}
            onPointerCancel={() => {
              dragX.current = null;
            }}
          >
            {songs.map((song, i) => (
              <PickFlowCard
                key={song.id}
                song={song}
                index={i}
                offset={i - index}
                isAdmin={isAdmin}
                onSelect={() => {
                  if (dragMoved.current) {
                    dragMoved.current = false;
                    return;
                  }
                  setIndex(i);
                }}
              />
            ))}
          </div>
          {current ? (
            <div className="pick-flow-controls">
              <button
                type="button"
                className="pick-flow-nav"
                aria-label="Previous pick"
                onClick={() => step(-1)}
                disabled={songs.length < 2}
              >
                <Chevron direction="left" />
              </button>
              <button
                type="button"
                className="pick-vote-down"
                aria-label={`Downvote ${current.title}. ${current.downvotes} downvotes`}
                onClick={() => onVote(current, 'down')}
                disabled={votingId === current.id}
              >
                <ArrowDown />
                <span>{current.downvotes}</span>
              </button>
              <button
                type="button"
                className="pick-vote-up"
                aria-label={`Upvote ${current.title}. ${current.upvotes} upvotes`}
                onClick={() => onVote(current, 'up')}
                disabled={votingId === current.id}
              >
                {votingId === current.id ? <Spinner /> : <ArrowUp />}
                <span>{current.upvotes}</span>
              </button>
              <button
                type="button"
                className="pick-flow-nav"
                aria-label="Next pick"
                onClick={() => step(1)}
                disabled={songs.length < 2}
              >
                <Chevron direction="right" />
              </button>
            </div>
          ) : null}
          {current ? (
            <p className="pick-flow-by">
              Picked by <strong>{current.author_name}</strong>
            </p>
          ) : null}
          {current?.link ? (
            <a className="pick-flow-link" href={current.link} target="_blank" rel="noopener noreferrer">
              Listen to this pick <span aria-hidden="true">↗</span>
            </a>
          ) : null}
        </>
      ) : (
        <div className="pick-empty">
          <span className="pick-empty-mark" aria-hidden="true">{isAdmin ? 'A' : '?'}</span>
          <p>{isAdmin ? 'Side A picks land here before the room opens.' : 'The room board is empty. Be the first to add one.'}</p>
        </div>
      )}
      {!isAdmin && canAdd ? (
        <button type="button" className="pick-add" onClick={onAdd} disabled={full || cap === 0}>
          <PlusIcon />
          {cap === 0 ? 'Room picks are closed for this edition' : full ? 'Room board is full' : 'Add a song or album'}
        </button>
      ) : null}
    </section>
  );
}

export function EditionBoards({
  editionId,
  editionIdx,
  allowAdd = true,
}: {
  editionId: string;
  editionIdx: number;
  allowAdd?: boolean;
}): React.ReactElement {
  const [data, setData] = useState<EditionSongsPayload | null>(null);
  const [error, setError] = useState('');
  const [votingId, setVotingId] = useState<string | null>(null);
  const [voteMessage, setVoteMessage] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const signedIn = useSignedIn();

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    void get<EditionSongsPayload>(`/api/editions/${editionId}/songs`)
      .then((payload) => {
        if (!cancelled) setData(sortPayload(payload));
      })
      .catch(() => {
        if (!cancelled) setError('The picks for this edition could not load.');
      });
    return () => {
      cancelled = true;
    };
  }, [editionId]);

  useEffect(() => {
    if (signedIn) setNeedsAuth(false);
  }, [signedIn]);

  const vote = (song: EditionSong, direction: 'up' | 'down'): void => {
    if (votingId) return;
    if (!readToken()) {
      setNeedsAuth(true);
      setVoteMessage('Sign in to vote on this board.');
      return;
    }
    setNeedsAuth(false);
    setVoteMessage('');
    setVotingId(song.id);
    void api<{ song: EditionSong; error?: string }>(`/api/edition-songs/${song.id}/vote`, {
      method: 'POST',
      auth: true,
      body: JSON.stringify({ direction }),
    })
      .then((res) => {
        if (!res.ok) {
          if (res.status === 401) {
            setNeedsAuth(true);
            setVoteMessage('Sign in to vote on this board.');
            return;
          }
          setVoteMessage(res.body.error ?? 'That vote did not go through.');
          return;
        }
        setData((current) => {
          if (!current) return current;
          const update = (songs: EditionSong[]): EditionSong[] =>
            sortSongs(songs.map((row) => (row.id === res.body.song.id ? res.body.song : row)));
          return { ...current, admin: update(current.admin), public: update(current.public) };
        });
      })
      .catch(() => setVoteMessage('That vote did not go through. Try again.'))
      .finally(() => setVotingId(null));
  };

  const addSong = (song: EditionSong): void => {
    setData((current) => (current ? { ...current, public: sortSongs([...current.public, song]) } : current));
  };

  return (
    <section className="edition-picks" aria-labelledby="edition-picks-title">
      <span className="edition-picks-aura" aria-hidden="true" />
      <span className="edition-picks-aura second" aria-hidden="true" />
      <div className="container">
        <div className="edition-picks-head">
          <div>
            <p className="kicker">The shortlist</p>
            <h2 id="edition-picks-title" className="section-h2">
              What edition {editionIdx} could sound like.
            </h2>
          </div>
          <p className="edition-picks-lede">
            Two boards, one room. Side A sets the table, attendees add their own, and votes decide the order.
          </p>
        </div>

        {data === null && !error ? (
          <p className="pick-loading" aria-live="polite">Loading the picks…</p>
        ) : error ? (
          <p className="pick-loading" role="alert">{error}</p>
        ) : data ? (
          <>
            <div className="pick-boards">
              <BoardColumn
                kind="admin"
                songs={data.admin}
                cap={data.caps.admin}
                onVote={vote}
                votingId={votingId}
                canAdd={false}
                onAdd={() => {}}
              />
              <BoardColumn
                kind="public"
                songs={data.public}
                cap={data.caps.public}
                onVote={vote}
                votingId={votingId}
                canAdd={allowAdd}
                onAdd={() => {
                  if (!readToken()) {
                    setNeedsAuth(true);
                    setVoteMessage('Sign in to add a pick.');
                    return;
                  }
                  setNeedsAuth(false);
                  setVoteMessage('');
                  setModalOpen(true);
                }}
              />
            </div>
            {voteMessage ? <p className="pick-vote-message" role="status">{voteMessage}</p> : null}
            {needsAuth ? (
              <div className="pick-auth">
                <p>Sign in with Google to add a pick or vote. Your first name is the only name shown.</p>
                <SignInButton contextLabel="joining the edition board" />
              </div>
            ) : null}
            <AddPickModal
              editionId={editionId}
              editionIdx={editionIdx}
              open={modalOpen}
              onClose={() => setModalOpen(false)}
              onAdded={addSong}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
