# MediCore

Clinic management system for McPherson University Clinic.

**Status: demo in development.** MediCore uses fictional data only. It is not approved for real patient records. Real data requires university approval, a security review and data protection checks first.

## What works today

| Area | State |
|---|---|
| Database schema (15 tables, constraints, privileges) | Built and verified |
| Migration runner, reset, seed, first-admin script | Built and verified |
| Express API (131 integration tests) | Built and verified; contract in [`docs/API_SPECIFICATION.md`](docs/API_SPECIFICATION.md) |
| React frontend: staff sign-in, password change, dashboard | Built; more screens in progress |

Design documents live in [`docs/`](docs/). Start with [`docs/database-design.md`](docs/database-design.md).

## Requirements

- **Node.js 22 or newer** (`node --version`)
- **Docker** with Compose (`docker compose version`). On Windows and macOS, install Docker Desktop.
- **Git**

Windows users: run the commands below in **Git Bash** or PowerShell. Every `npm run` command works the same on all systems.

## First-time setup

Run everything from the project folder.

```bash
# 1. Get the code and install dependencies
git clone https://github.com/work-frame/medicore.git
cd medicore
npm install

# 2. Create your .env with random passwords (refuses if .env already exists)
npm run env:init

# 3. Start MySQL 8.4 in Docker
docker compose up -d
docker compose ps          # wait until STATUS shows (healthy), about 30 seconds

# 4. Create the database, apply migrations, set the app's privileges
npm run db:setup
npm run db:migrate
npm run db:grant

# 5. Load fictional demo data: 4 DEV- staff, 8 demo patients, 10,000 synthetic students
npm run db:seed

# 6. Create the first administrator (prints a temporary password once: save it straight away)
npm run create-admin
#    or without prompts (note the = signs):
#    npm run create-admin -- --staff-number=ADM001 --surname=Adeyemi --first-name=Ada
```

Check it worked:

```bash
npm run db:status          # expect: 20 applied, 0 pending
```

### Run the frontend

The React app lives in `client/` and has its own dependencies. In a **second terminal**, with the API running (`npm run dev` in the project folder):

```bash
cd client
npm install      # first time only
npm run dev
```

Open **http://localhost:5173** (use `localhost`, not `127.0.0.1`: the API only accepts requests from the origins in `APP_ORIGINS`). Vite forwards every `/api` request to the API on port 4000, so the browser sees a single origin and the session cookie works without any extra setup.

### Development logins

The seed creates four staff accounts. Each logs in with **your own** `DEV_SEED_PASSWORD` from `.env`:

| Staff number | Role |
|---|---|
| `DEV-REC01` | Receptionist |
| `DEV-NUR01` | Nurse |
| `DEV-DOC01` | Doctor |
| `DEV-PHA01` | Pharmacist |

Staff sign in at **http://localhost:5173/staff/login**. Students use the portal at **http://localhost:5173/portal/login**.

**Student logins.** Seeded students have no portal account until reception gives them one: sign in as `DEV-REC01`, open the student's record, then **Create portal account**. The temporary password is shown once. The student signs in with their matric number or clinic number (short forms like `MCU/2026/2027/6` work) and must choose a new password straight away.

The admin comes from `npm run create-admin`, never from the seed.

## Testing on a phone (Cloudflare quick tunnel)

A quick tunnel gives your laptop a temporary public `https://….trycloudflare.com` address, so someone can test on their own phone. It serves the **production build** through `vite preview` (never the dev server). The address changes every time the tunnel starts, and it only works while your laptop is awake and online. Only fictional data, and stop the tunnel when testing is done.

One-time install (Arch): `sudo pacman -S cloudflared`

Each session uses **three terminals, all left running**. A Ctrl+C in the wrong one stops that piece.

```bash
# Terminal A: build the app and serve it on 127.0.0.1:4173
cd client && npm run build && npm run preview

# Terminal B: open the tunnel. Wait for "Registered tunnel connection".
# The address is saved to /tmp/medicore-cloudflared.log for terminal C.
npm run tunnel

# Terminal C (stop the normal `npm run dev` first): the API in tunnel mode.
# Reads the address from that log; prints "API accepting requests from https://…".
npm run dev:tunnel
```

Open the address printed by terminal C on the phone **and** on the laptop. In tunnel mode the session cookie is HTTPS-only, so `localhost:5173` will not keep you signed in.

If the phone shows **Cloudflare error 1033**, cloudflared (terminal B) is not running or not yet registered. If sign-in says the request **did not come from MediCore**, terminal C was started with an old address: Ctrl+C it and run `npm run dev:tunnel` again. A new tunnel always means a new address.

When done: Ctrl+C in all three terminals, then go back to `npm run dev` and `cd client && npm run dev`.

## Everyday commands

| Command | What it does | When |
|---|---|---|
| `docker compose up -d` | Starts MySQL | When you start working, if it is not running |
| `npm run db:status` | Lists applied and pending migrations | Any time; changes nothing |
| `npm run db:migrate` | Applies new migrations | After every `git pull` |
| `npm run db:grant` | Re-applies the app user's privileges | After migrations that add tables |
| `npm run db:seed` | Loads fictional demo data; skips anything already present | Development only |
| `npm run db:reset` | **Deletes all data**, rebuilds the database and reseeds it | Development only; asks you to type the database name |
| `npm run create-admin` | Creates the first administrator | Once, after setup or a reset |
| `npm run dev` | Starts the API on http://127.0.0.1:4000, restarting on changes | While developing |
| `npm test` | Rebuilds the separate `medicore_test` database, then runs every API test against it. Never touches your dev data | Before every commit |

## Continuous integration

GitHub Actions runs `.github/workflows/ci.yml` on every pull request and every push to `main`:

| Check | Runs |
|---|---|
| `server` | `npm ci` and `npm test` against a throwaway `mysql:8.4`, started like `docker-compose.yml` starts it |
| `client` | `npm ci`, `npm run lint` and `npm run build` in `client/` |

The passwords in the workflow are throwaway values for a database that exists only during the run. They are not secrets, and no real password ever goes into the workflow. `server/test/ci-workflow.test.js` keeps the workflow's rules: actions pinned to full commit SHAs, a read-only token, no secrets, a time limit on every job, and the same MySQL image and time zone as `docker-compose.yml`.

## Rules for contributors

- **Never commit `.env`.** It holds real passwords. `git status` must never list it.
- **`main` takes changes only through pull requests.** Work on a branch; GitHub refuses the merge until `server` and `client` pass on the latest `main`. This applies to admins too.
- **Never edit a migration that has been applied.** Put the fix in a new numbered file. The runner refuses to continue if an applied file changes.
- **One table per migration file.** MySQL cannot roll back `CREATE TABLE`.
- **Fictional data only.** No real student names, matric numbers or medical details, ever.

## Troubleshooting

| Problem | Fix |
|---|---|
| `connect ECONNREFUSED 127.0.0.1:3306` | MySQL is not running: `docker compose up -d`, then wait for `(healthy)` |
| `Missing ... in .env` | Run `npm run env:init`, or copy the missing line from `.env.example` |
| `Another migration run is in progress` | Another terminal is migrating. Wait, then retry |
| `has changed since it was applied` | Someone edited an applied migration. Restore it with `git checkout -- database/migrations/<file>` |
| `Access denied for user 'root'` | Your `.env` root password does not match the one MySQL was created with. In development only: `docker compose down -v` (**deletes all data**), then start again from step 3 |
