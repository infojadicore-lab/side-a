import { sql } from '../../db/index.js';

export type FaqItem = { question: string; answer: string };

export type SiteSettings = {
  voteClosesAt: string | null;
  faq: FaqItem[];
};

const VOTE_KEY = 'vote_closes_at';
const FAQ_KEY = 'faq';

function cleanFaq(value: unknown): FaqItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (typeof row !== 'object' || row === null) return null;
      const r = row as Record<string, unknown>;
      const question = typeof r.question === 'string' ? r.question.trim() : '';
      const answer = typeof r.answer === 'string' ? r.answer.trim() : '';
      return question && answer ? { question, answer } : null;
    })
    .filter((row): row is FaqItem => row !== null);
}

export async function getSiteSettings(): Promise<SiteSettings> {
  const rows = await sql<{ key: string; value: unknown }[]>`
    select key, value from site_settings where key in (${VOTE_KEY}, ${FAQ_KEY})
  `;
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const rawVote = byKey.get(VOTE_KEY);
  const voteClosesAt = typeof rawVote === 'string' && rawVote.trim() ? rawVote.trim() : null;
  return { voteClosesAt, faq: cleanFaq(byKey.get(FAQ_KEY)) };
}

async function setSetting(key: string, value: unknown): Promise<void> {
  if (value === null || (Array.isArray(value) && value.length === 0)) {
    await sql`delete from site_settings where key = ${key}`;
    return;
  }
  await sql`
    insert into site_settings (key, value, updated_at)
    values (${key}, ${sql.json(value as never)}, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()
  `;
}

export async function saveSiteSettings(input: {
  voteClosesAt?: string | null | undefined;
  faq?: FaqItem[] | undefined;
}): Promise<SiteSettings> {
  if (input.voteClosesAt !== undefined) {
    await setSetting(VOTE_KEY, input.voteClosesAt?.trim() || null);
  }
  if (input.faq !== undefined) {
    await setSetting(FAQ_KEY, cleanFaq(input.faq));
  }
  return getSiteSettings();
}
