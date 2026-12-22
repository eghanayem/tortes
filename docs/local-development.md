# Run Tortes outside Replit

Follow the [README quickstart](../README.md#run-locally) to start PostgreSQL, configure Clerk, and run both services on Windows or Linux.

If you use a native or hosted development database, use the supplied connection string, including TLS options if required. The schema command creates the tracker and calendar tables in that database. Review its target and any schema changes prompted by Drizzle.

The API dev command builds once and starts the compiled server. Restart it after editing API code. Vite reloads web changes during development. A fresh database and Clerk development instance have their own records and accounts.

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
