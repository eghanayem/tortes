# Run Tortes outside Replit

Run these commands from the repository root. Use Node.js 24, pnpm 10, PostgreSQL 16, and a Clerk development instance you control. The workspace includes native build dependencies for Windows x64 and glibc-based Linux x64. On other platforms, use an x64 Linux development environment.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

## 1. Set up a development database

Use an empty PostgreSQL database dedicated to this checkout. If you have Docker running, this example publishes PostgreSQL on loopback and keeps its data in a named volume. The example password is for this local container.

```sh
docker run -d --name tortes-postgres -e POSTGRES_USER=tortes -e POSTGRES_PASSWORD=tortes_local_only -e POSTGRES_DB=tortes -p 127.0.0.1:5432:5432 -v tortes-postgres-data:/var/lib/postgresql/data postgres:16
docker exec tortes-postgres pg_isready -U tortes -d tortes
```

Run the readiness check again if it reports that the database is still starting. You can also use a native installation or a hosted development database. Use the connection string supplied by that installation, including its TLS options if required. The schema command below creates the tracker and calendar tables in the selected development database. Review the target and any schema changes prompted by Drizzle.

## 2. Create a Clerk development instance

Create a Clerk application with a sign-in method you can exercise locally, such as email and password. On the **API Keys** page for its development instance, get the `pk_test_…` and matching `sk_test_…` values. Set the publishable key in both terminals below. Keep the secret key in the API terminal and leave `VITE_CLERK_PROXY_URL` unset for direct access to your Clerk instance. [Clerk environment variables](https://clerk.com/docs/guides/development/clerk-environment-variables)

This instance has its own sign-in identities. A fresh database contains no Replit records. Use a new local test account after setup.

## 3. Start the API

In the first terminal, replace the Clerk placeholders and change `DATABASE_URL` if you supplied a different database. `APP_ORIGIN` is the exact browser origin, including the port. The API uses it for private request checks, Google redirects, and generated feed links.

**PowerShell**

```powershell
$env:DATABASE_URL = 'postgresql://tortes:tortes_local_only@127.0.0.1:5432/tortes'
$env:CLERK_PUBLISHABLE_KEY = 'pk_test_REPLACE_ME'
$env:CLERK_SECRET_KEY = 'sk_test_REPLACE_ME'
$env:APP_ORIGIN = 'http://localhost:22479'
$env:HOST = '127.0.0.1'
$env:PORT = '8080'
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
```

**Bash**

```bash
export DATABASE_URL='postgresql://tortes:tortes_local_only@127.0.0.1:5432/tortes'
export CLERK_PUBLISHABLE_KEY='pk_test_REPLACE_ME'
export CLERK_SECRET_KEY='sk_test_REPLACE_ME'
export APP_ORIGIN='http://localhost:22479'
export HOST='127.0.0.1'
export PORT='8080'
pnpm --filter @workspace/db run push
pnpm --filter @workspace/api-server run dev
```

Run the schema command when setting up a development database or applying a schema change. The API dev command builds once and starts the compiled server. Restart it after editing API code.

## 4. Start the web app

In a second terminal, set the same publishable key. Vite serves the UI and forwards `/api` to the API on port 8080. The browser uses one origin for the UI, cookies, and API requests.

**PowerShell**

```powershell
$env:VITE_CLERK_PUBLISHABLE_KEY = 'pk_test_REPLACE_ME'
$env:PORT = '22479'
$env:BASE_PATH = '/'
$env:API_PROXY_TARGET = 'http://127.0.0.1:8080'
pnpm --filter @workspace/steady run dev --host localhost
```

**Bash**

```bash
export VITE_CLERK_PUBLISHABLE_KEY='pk_test_REPLACE_ME'
export PORT=22479 BASE_PATH=/ API_PROXY_TARGET=http://127.0.0.1:8080
pnpm --filter @workspace/steady run dev --host localhost
```

Open [Tortes](http://localhost:22479) and [the proxied health endpoint](http://localhost:22479/api/healthz). The endpoint returns `{"status":"ok"}`. Sign up, create a job, start and stop its timer, then reload Sessions to confirm persistence. Health checks cover HTTP liveness. The signed-in flow also exercises Clerk and the database.

## Optional Google Calendar

Enable the Google Calendar API in your Google Cloud project, configure the OAuth consent screen, and create a **Web application** OAuth client. For an external app in testing, add the account you will use for consent to the project's test users. Register this exact redirect URI for the local origin. [Google OAuth for web applications](https://developers.google.com/identity/protocols/oauth2/web-server)

```text
http://localhost:22479/api/steady/calendar/google/callback
```

Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a stable, private `SESSION_SECRET` in the API terminal and restart it. You can generate a local secret with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. Connect from Tortes Settings and choose a test calendar. Calendar consent is separate from login. Keep the same `SESSION_SECRET` for as long as you retain that database's encrypted Calendar credentials.

## When setup fails

| Symptom | Check |
| --- | --- |
| Vite returns HTML for `/api/healthz` or reports proxy connection refused | Set `API_PROXY_TARGET` before starting Vite. Check `http://127.0.0.1:8080/api/healthz` directly and confirm both configured ports. |
| Private writes return 403 | Match `APP_ORIGIN` to the address in your browser, including the scheme and port. The examples use `localhost` for the browser. |
| Sign-in fails or private requests return 401 | Confirm both publishable keys and the API secret come from the same Clerk development instance. Restart the processes after changing the values and sign in on the web origin. |
| A worker or signed-in request reports a missing table | Confirm the API and schema command use the same `DATABASE_URL` and apply the development schema. |
| Google returns a redirect mismatch or denies consent | Check the OAuth client's exact callback URI and test-user list in the project that issued the client ID. |
| A native module is missing | Confirm you are using Node 24 and pnpm 10 on a supported platform and installed optional dependencies from the current lockfile. |

## Hosting elsewhere

Build the two artifacts using the commands in [testing](testing.md). Serve `artifacts/steady/dist/public` at the root of an HTTPS origin and fall back to `index.html` for client-side routes such as `/today`. Route `/api/*` first to the running API, preserving the path and original host. Start the API with `pnpm --filter @workspace/api-server run start`, set `NODE_ENV=production`, and supply its port, database URL, Clerk keys, and the exact HTTPS `APP_ORIGIN`. If you use the built-in Replit Clerk proxy, preserve the canonical forwarded host and scheme from your trusted edge.

Use production Clerk keys and configure your custom domain with Clerk. Build the frontend with that instance's public key. A new host needs a reviewed schema rollout before serving traffic. The API assumes the schema is already present and starts its schedule and Calendar workers when it listens. Register the hosted Google callback separately if you enable Calendar. Keep secret values in your host's secret manager and restrict access to the API listener through the reverse proxy. [Clerk production deployment](https://clerk.com/docs/guides/development/deployment/production)
