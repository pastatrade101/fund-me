# Fund-Me Backend

Express + Supabase backend for the Fund-Me workplace contribution management platform.

## Modules

- `auth`
- `members`
- `roles`
- `policies`
- `events`
- `contributions`
- `reports`
- `notifications`

## Run

```bash
npm install
npm run dev
```

## Docker

Build the production image:

```bash
docker build -t fund-me-backend .
```

Run it with your environment file:

```bash
docker run --env-file .env -p 5001:5001 fund-me-backend
```

For a full production-style local stack with the frontend reverse proxy, use the shared compose file in the parent folder:

```bash
cd ..
docker compose up --build
```

The container:

- listens on `0.0.0.0:5001`
- exposes `GET /health` for health checks
- uses system Chromium for Puppeteer PDF export via `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium`

## Database

Apply the SQL in:

`supabase/sql/001_initial_schema.sql` through `supabase/sql/010_payment_fee_settings.sql`

before calling the APIs.
