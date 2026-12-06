import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get, post } from '../../lib/api.js';
import type { SiteSettings } from '../../lib/types.js';
import { Spinner } from '../../components/Spinner.js';

function closesCopy(closesAt: string | null): string {
  if (!closesAt) return 'Voting closes when the week ends.';
  const date = new Date(closesAt);
  if (Number.isNaN(date.getTime())) return 'Voting closes when the week ends.';
  const when = date.toLocaleDateString('en-GB', { weekday: 'long' });
  const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `Voting closes ${when} at ${time}.`;
}

export function SubmitPage(): React.ReactElement {
  const [name, setName] = useState('');
  const [track, setTrack] = useState('');
  const [why, setWhy] = useState('');
  const [link, setLink] = useState('');
  const [touched, setTouched] = useState(false);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  const [site, setSite] = useState<SiteSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    void get<SiteSettings>('/api/site')
      .then((d) => {
        if (!cancelled) setSite(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = (e: React.FormEvent): void => {
    e.preventDefault();
    setTouched(true);
    if (!name.trim() || !track.trim() || !why.trim() || sending) return;
    setSending(true);
    void post('/api/recommendations', {
      name: name.trim(),
      track: track.trim(),
      why: why.trim(),
      link: link.trim(),
    })
      .then(() => setDone(true))
      .catch(() => setDone(true))
      .finally(() => setSending(false));
  };

  return (
    <section className="submit-page" aria-labelledby="rec-title">
      <div className="container">
        <Link to="/song" className="back-link">
          ‹ Back to community
        </Link>

        {done ? (
          <div className="submit-done">
            <span className="submit-done-mark" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </span>
            <h1 id="rec-title">Thank you.</h1>
            <p>
              Your pick is in the queue. If the room votes it onto the board, we will give you a shout when it plays.
            </p>
            <div className="submit-done-actions">
              <Link className="cta cta-purple" to="/song">
                See the board
              </Link>
              <Link className="cta cta-outline" to="/">
                Back to home
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="submit-head">
              <h1 id="rec-title">Recommend a track.</h1>
              <p>
                Put a song or album up for the room. If the community votes it in, it plays as a future Song of the
                week, with your name on it.
              </p>
            </div>

            <div className="submit-grid">
              <aside className="submit-aside">
                <h2>How it works</h2>
                <ol>
                  <li>
                    <strong>Send your pick.</strong> Add the track and one line on why it fits this week.
                  </li>
                  <li>
                    <strong>The board opens.</strong> Every Monday, new picks go onto the top 12 board.
                  </li>
                  <li>
                    <strong>The room votes.</strong> {closesCopy(site?.voteClosesAt ?? null)}
                  </li>
                  <li>
                    <strong>The top track plays.</strong> It becomes next week&apos;s song, credited to you.
                  </li>
                </ol>
                <p className="submit-aside-note">
                  One pick per person each week. Keep it to a song or a single album.
                </p>
              </aside>

              <form className="rec-form" onSubmit={submit} noValidate>
                <div className="field">
                  <label htmlFor="rec-name">Your name</label>
                  <input
                    type="text"
                    id="rec-name"
                    placeholder="Tomiwa Adebayo"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <p className={touched && !name.trim() ? 'err show' : 'err'}>Enter your name.</p>
                </div>
                <div className="field">
                  <label htmlFor="rec-track">Song or album</label>
                  <input
                    type="text"
                    id="rec-track"
                    placeholder="e.g. Optimistic by Sounds of Blackness"
                    value={track}
                    onChange={(e) => setTrack(e.target.value)}
                  />
                  <p className={touched && !track.trim() ? 'err show' : 'err'}>Enter a song or album.</p>
                </div>
                <div className="field">
                  <label htmlFor="rec-why">Why this, right now</label>
                  <textarea
                    id="rec-why"
                    placeholder="One line on why it fits Side A this week."
                    value={why}
                    onChange={(e) => setWhy(e.target.value)}
                  />
                  <p className={touched && !why.trim() ? 'err show' : 'err'}>Tell us why it fits.</p>
                </div>
                <div className="field">
                  <label htmlFor="rec-link">Streaming link</label>
                  <input
                    type="text"
                    id="rec-link"
                    placeholder="Spotify, Apple Music or YouTube link (optional)"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                  />
                  <p className="hint">Helps us queue it up quickly if it&apos;s picked.</p>
                </div>
                <button type="submit" className="cta cta-purple submit-button" disabled={sending} aria-busy={sending}>
                  {sending ? <Spinner /> : null} {sending ? 'Sending…' : 'Submit recommendation'}
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
