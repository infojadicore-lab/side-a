import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, get } from '../lib/api.js';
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

function CloseIcon(): React.ReactElement {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function PickCard({
  song,
  index,
  voting,
  onVote,
}: {
  song: EditionSong;
  index: number;
  voting: boolean;
  onVote: (song: EditionSong, direction: 'up' | 'down') => void;
}): React.ReactElement {
  const tone = index % 4;
  return (
    <article className="pick-card">
      <div className={`pick-art pick-art-${tone}`} aria-hidden="true">
        <span className="pick-art-mark">{song.title.slice(0, 1).toUpperCase()}</span>
        <span className="pick-art-index">{String(index + 1).padStart(2, '0')}</span>
        <span className="pick-art-glow" />
      </div>
      <div className="pick-body">
        <div className="pick-topline">
          <span className="pick-source">{song.board === 'admin' ? 'Side A' : 'From the room'}</span>
          <span className="pick-score">{song.score > 0 ? `+${song.score}` : song.score} pts</span>
        </div>
        <h3 className="pick-title">{song.title}</h3>
        <p className="pick-artist">{song.artist}</p>
        {song.note ? <p className="pick-note">&ldquo;{song.note}&rdquo;</p> : null}
        <div className="pick-foot">
          <span className="pick-author">
            <span className="pick-avatar" aria-hidden="true">
              {initials(song.author_name)}
            </span>
            <span>{song.author_name}</span>
          </span>
          <span className="pick-votes">
            <button
              type="button"
              className="pick-vote up"
              aria-label={`Upvote ${song.title}. ${song.upvotes} upvotes`}
              aria-pressed={false}
              disabled={voting}
              onClick={() => onVote(song, 'up')}
            >
              <ArrowUp />
              <span>{song.upvotes}</span>
            </button>
            <button
              type="button"
              className="pick-vote down"
              aria-label={`Downvote ${song.title}. ${song.downvotes} downvotes`}
              aria-pressed={false}
              disabled={voting}
              onClick={() => onVote(song, 'down')}
            >
              <ArrowDown />
              <span>{song.downvotes}</span>
            </button>
          </span>
        </div>
        {song.link ? (
          <a className="pick-link" href={song.link} target="_blank" rel="noopener noreferrer">
            Listen to this pick <span aria-hidden="true">↗</span>
          </a>
        ) : null}
      </div>
    </article>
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
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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
  const full = songs.length >= cap;
  return (
    <section className={`pick-board ${isAdmin ? 'pick-board-admin' : 'pick-board-public'}`} aria-labelledby={`pick-board-${kind}`}>
      <header className="pick-board-head">
        <div>
          <p className="pick-board-kicker">{isAdmin ? 'Curated by Side A' : 'Picked by attendees'}</p>
          <h3 id={`pick-board-${kind}`}>{isAdmin ? 'Side A picks' : 'From the room'}</h3>
        </div>
        <div className="pick-board-count">
          <strong>{songs.length}</strong>
          <span>of {cap}</span>
        </div>
      </header>
      <p className="pick-board-lede">
        {isAdmin
          ? 'Records Side A wants the room to hear. Slots can change from edition to edition.'
          : 'Add what you want on the turntable. Signed-in attendees get one board, ranked by the room.'}
      </p>
      {songs.length > 0 ? (
        <div className="pick-grid">
          {songs.map((song, index) => (
            <PickCard key={song.id} song={song} index={index} voting={votingId === song.id} onVote={onVote} />
          ))}
        </div>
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
