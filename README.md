# side-a

Lean single-app monolith — Fastify + raw Postgres (`postgres` tagged templates). No ORM, no Turbo/Redis.
Payments external: Tix Africa (tickets, per-edition) + Monnify payment link (merch, per-cart total). Backend tracks `spotsLeft = capacity - spotsSold` and merch `remaining`.

## Quick start

```sh
# backend
npm install
cp .env.example .env   # set DATABASE_URL + optional TIX_AFRICA/MONNIFY
npm run migrate
npm run dev            # http://localhost:3000

# frontend (separate terminal)
npm install --prefix web
npm run dev --prefix web  # http://localhost:5173 → proxies /api to 3000
```

## Scripts

| Script | Where | What it does |
|---|---:|---|
| `npm run dev` | `side-a/` | `tsx watch src/server.ts` |
| `npm run migrate` | `side-a/` | runs `src/db/sql/*.sql` in order |
| `npm run typecheck` | `side-a/` | `tsc --noEmit` |
| `npm run build` | `side-a/` | `tsc` → `dist/` |
| `npm run dev` | `side-a/web/` | `vite --port 5173` |
| `npm run build` | `side-a/web/` | `vite build` → `web/dist/` |

## Env

`DATABASE_URL` (required), `PORT`, `ALLOWED_ORIGINS`, `LOG_LEVEL`, `TIX_AFRICA_EVENT_ID`, `TIX_AFRICA_EVENT_URL`, `MONNIFY_PAYMENT_BASE_URL` (per-cart), `GOOGLE_CLIENT_ID` (board votes gated). See `src/config.ts:4`.

## Google sign-in

Sign-in is off until an OAuth client ID exists. Both sides read the same value.

1. In Google Cloud Console create an OAuth 2.0 Client ID of type **Web application**.
2. Add authorized JavaScript origins: `http://localhost:5173`, `http://localhost:3000`, and the production domains.
3. Put the client ID in the root `.env`:
   ```
   GOOGLE_CLIENT_ID=1234…apps.googleusercontent.com
   ```
4. Restart `npm run dev` in `side-a/` and in `side-a/web/`.

The backend uses it to verify ID tokens. The web app reads it at build/dev time (`web/vite.shared.ts`), so a standalone Vercel build needs `VITE_GOOGLE_CLIENT_ID` set in that project instead (see `web/.env.example`).

Optional: set `ADMIN_EMAILS` to a comma-separated list to limit `/api/admin/*`. Unset in development leaves admin routes open to any signed-in account.

## Payments & Inventory

- Tickets: “Get tickets” links to `editions.tix_africa_url` (one event per edition). Live `GET /api/editions` shows `spotsLeft`. Manual `POST /api/admin/sync/editions/:id` or `POST /api/webhooks/tix-africa` updates `spots_sold` (capped by capacity).
- Merch: `POST /api/merch/orders` returns `monnifyLink` (per-cart total) for redirect. `GET /api/merch` shows `remaining`. Webhook/manual sync increments `sold`.

## Structure

- `src/server.ts` — entry
- `src/app.ts` — `buildApp()` (Fastify wiring, registers `/api` prefix)
- `src/config.ts` — zod env
- `src/db/` — `postgres` singleton + file-based migrations (`00N_*.sql`, `name/kind` on editions, `upvotes/downvotes` on board, `source` on updates)
- `src/modules/editions` (`name`/`kind` physical/virtual + `meta`, spotsLeft, `tixAfricaUrl` per edition), `songs`, `recommendations`+`board` (top-12 by `score`), `merch`, `updates` (`source` manual), `site` (FAQ + voting close time), `home`, `webhooks`, `admin`
- `web/src/app` — public React app (Vite proxies `/api`), `web/src/admin` — admin app at `/admin`, `web/style.css` — shared styles. Board votes require `Authorization: Bearer <google_id_token>`.

## Board & Weekly Reset

- `GET /api/board` → 12 queued submissions by `score=upvotes-downvotes`. Votes via `POST /api/board/:id/vote` (Google-gated, 401 otherwise).
- `POST /api/admin/board/pick {id}` hand-picks winner → creates `songs` current, archives all other queued (new week = fresh board).
