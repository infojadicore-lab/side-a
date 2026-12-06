import { useEffect, useState } from 'react';
import { api, get } from '../../lib/api.js';
import type { FaqItem, SiteSettings } from '../../lib/types.js';
import { Spinner } from '../../components/Spinner.js';

interface FaqDraft {
  question: string;
  answer: string;
}

function emptyFaq(): FaqDraft {
  return { question: '', answer: '' };
}

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  } catch {
    return '';
  }
}

export function SettingsManager(): React.ReactElement {
  const [closesAt, setClosesAt] = useState('');
  const [faq, setFaq] = useState<FaqDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    void get<SiteSettings>('/api/site')
      .then((d) => {
        if (cancelled) return;
        setClosesAt(toLocalInput(d.voteClosesAt));
        setFaq(d.faq.length > 0 ? d.faq : []);
      })
      .catch(() => {
        if (!cancelled) setMsg('Could not load settings.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setRow = (i: number, key: keyof FaqDraft, value: string): void => {
    setFaq((rows) => rows.map((row, index) => (index === i ? { ...row, [key]: value } : row)));
  };

  const save = (e: React.FormEvent): void => {
    e.preventDefault();
    if (saving) return;
    const cleanFaq: FaqItem[] = faq
      .map((row) => ({ question: row.question.trim(), answer: row.answer.trim() }))
      .filter((row) => row.question && row.answer);
    setSaving(true);
    setMsg('');
    void api<SiteSettings>('/api/admin/site', {
      method: 'PATCH',
      body: JSON.stringify({
        voteClosesAt: closesAt ? new Date(closesAt).toISOString() : null,
        faq: cleanFaq,
      }),
    })
      .then((res) => {
        if (!res.ok) {
          setMsg((res.body as { error?: string }).error ?? 'Save failed');
          return;
        }
        setClosesAt(toLocalInput(res.body.voteClosesAt));
        setFaq(res.body.faq);
        setMsg('Saved');
      })
      .finally(() => setSaving(false));
  };

  return (
    <section className="screen active">
      <h2 className="section-title">Site settings</h2>
      <p className="lede">
        The FAQ on the editions page and the board voting close time. Leave the close time empty to hide the countdown.
      </p>

      {loading ? (
        <p className="board-empty">Loading settings…</p>
      ) : (
        <div className="card" style={{ marginTop: 16 }}>
          <form className="rec-form" style={{ maxWidth: '100%' }} onSubmit={save}>
            <div className="field">
              <label htmlFor="site-close">Voting closes at</label>
              <input
                id="site-close"
                type="datetime-local"
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
              />
              <p className="lede" style={{ marginTop: 4 }}>
                Shown on the community page. Votes stop when this time passes.
              </p>
            </div>

            <div className="field">
              <label>FAQ</label>
              {faq.length === 0 ? (
                <p className="board-empty">No questions yet. Add one below.</p>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {faq.map((row, i) => (
                    <div
                      key={i}
                      style={{
                        border: '1px solid var(--line-strong)',
                        borderRadius: 8,
                        padding: 12,
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <input
                        aria-label={`Question ${i + 1}`}
                        value={row.question}
                        onChange={(e) => setRow(i, 'question', e.target.value)}
                        placeholder="Question"
                      />
                      <textarea
                        aria-label={`Answer ${i + 1}`}
                        value={row.answer}
                        onChange={(e) => setRow(i, 'answer', e.target.value)}
                        placeholder="Answer"
                      />
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => setFaq((rows) => rows.filter((_, index) => index !== i))}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <button type="button" className="btn" onClick={() => setFaq((rows) => [...rows, emptyFaq()])}>
                  Add question
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button type="submit" className="btn primary" disabled={saving} aria-busy={saving}>
                {saving ? <Spinner /> : null} Save settings
              </button>
              {msg ? <span className="lede">{msg}</span> : null}
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
