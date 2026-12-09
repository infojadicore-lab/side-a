# side-a

Lean single-app monolith — Fastify + raw Postgres (`postgres` tagged templates). No ORM, no Turbo/Redis.
Payments external: Tix Africa (tickets, per-edition) + Monnify payment link (merch, per-cart total). Backend tracks `spotsLeft = capacity - spotsSold` (`null` until a capacity is set) and merch `remaining`.

## Quick start

```sh
# backend
yarn install
cp .env.example .env   # set DATABASE_URL + optional TIX_AFRICA/MONNIFY/R2
yarn migrate
yarn dev               # http://localhost:3000

# frontend (separate terminal)
npm install --prefix web
npm run dev --prefix web  # http://localhost:5173 → proxies /api to 3000
```

Backend uses yarn (committed `yarn.lock`). `web/` is a separate package and still uses npm.

## Scripts

| Script | Where | What it does |
|---|---:|---|
| `yarn dev` | `side-a/` | `tsx watch src/server.ts` |
| `yarn migrate` | `side-a/` | runs `src/db/sql/*.sql` in order |
| `yarn typecheck` | `side-a/` | `tsc --noEmit` |
| `yarn build` | `side-a/` | `tsc` → `dist/` |
| `npm run dev` | `side-a/web/` | `vite --port 5173` |
| `npm run build` | `side-a/web/` | `vite build` → `web/dist/` |

## Env

`DATABASE_URL` (required), `PORT`, `ALLOWED_ORIGINS`, `LOG_LEVEL`, `TIX_AFRICA_EVENT_ID`, `TIX_AFRICA_EVENT_URL`, `MONNIFY_PAYMENT_BASE_URL` (per-cart), `GOOGLE_CLIENT_ID` (board votes gated), `R2_*` (edition photo uploads, optional). See `src/config.ts:4`.

## Edition photos

Admins upload room photos on the Editions page. Files go to a private Cloudflare R2 bucket and the object key is appended to `editions.meta.photos`. The public site resolves keys to `/api/media/<key>`, which streams the object back with a one-year immutable cache; full URLs already in `meta.photos` are left untouched. Removing a photo deletes the R2 object. Uploads are limited to 10 MB per file, 10 files per batch and 24 photos per edition.

R2 vars: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and optionally `R2_API_ENDPOINT_URL`. Without them the rest of the site works and uploads return 503.

Create the credentials in R2 → **Manage R2 API Tokens** → *Object Read & Write*. The access key ID is 32 characters and the secret key is 64; do not paste the same value in both.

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

- Editions: every field is optional, so an edition can be created with only the `idx` the server assigns. Blank fields are sent as `null` and left out of the public pages and admin lists instead of being filled with placeholder copy. An `upcoming` edition without a date is saved as `draft` and stays off the public site until you add a date and set it to Upcoming; `GET /api/editions` hides drafts, while `GET /api/admin/editions` lists them.
- Tickets: “Get tickets” links to `editions.tix_africa_url` (one event per edition). Live `GET /api/editions` shows `spotsLeft`. Manual `POST /api/admin/sync/editions/:id` or `POST /api/webhooks/tix-africa` updates `spots_sold` (capped by capacity).
- Merch: `POST /api/merch/orders` returns `monnifyLink` (per-cart total) for redirect. `GET /api/merch` shows `remaining`. Webhook/manual sync increments `sold`.

## Edition song boards

Every edition has two boards: Side A picks and room picks. Caps live on the edition (`admin_song_cap`, `public_song_cap`), default to 5 and 5, and cannot add up to more than 10. Change them on the edition create/edit form.

- `GET /api/editions/:id/songs` → both published boards plus `caps`.
- `POST /api/editions/:id/songs` → signed-in attendee pick on the room board. The author name is the first name from the verified Google profile.
- `POST /api/edition-songs/:id/vote {direction}` → Google-gated up/down vote. Sending the same direction again removes the vote.
- Admin forms on the Editions page add Side A picks in the same flow as the edition, so there is no second upload screen. Admin routes: `GET/POST /api/admin/editions/:id/songs`, `PATCH/DELETE /api/admin/edition-songs/:id`.
- Caps gate only new picks. Lowering a cap leaves existing picks in place until an admin removes them.

## Structure

- `src/server.ts` — entry
- `src/app.ts` — `buildApp()` (Fastify wiring, registers `/api` prefix)
- `src/config.ts` — zod env
- `src/db/` — `postgres` singleton + file-based migrations (`00N_*.sql`, `name/kind` on editions, `upvotes/downvotes` on board, `source` on updates)
- `src/modules/editions` (`name`/`kind` physical/virtual + `meta`, optional `album`/`artist`/`date`/`venue`/`price`/`capacity`, spotsLeft, `tixAfricaUrl`, per-edition song caps and two song boards), `songs`, `recommendations`+`board` (top-12 by `score`), `merch`, `updates` (`source` manual), `site` (FAQ + voting close time), `media` (streams uploaded photos from R2), `home`, `webhooks`, `admin`
- `web/src/app` — public React app (Vite proxies `/api`), `web/src/admin` — admin app at `/admin`, `web/style.css` — shared styles. Board votes require `Authorization: Bearer <google_id_token>`.

## Board & Weekly Reset

- `GET /api/board` → 12 queued submissions by `score=upvotes-downvotes`. Votes via `POST /api/board/:id/vote` (Google-gated, 401 otherwise).
- `POST /api/admin/board/pick {id}` hand-picks winner → creates `songs` current, archives all other queued (new week = fresh board).
