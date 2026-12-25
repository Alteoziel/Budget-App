# Response-time bot

Times every screen, the main taps, and the bank sync, then prints a table.

```bash
npm run perf                                    # everything, on a fake household
npm run perf:live -- --url https://your-app     # public pages of a real deployment
```

`npm run perf` builds the app and starts a throwaway copy of the whole stack:
Postgres with the real migrations, PostgREST, and stand-ins for Supabase Auth and
Plaid. The household is invented (two banks, 2,400 transactions). It never
touches real accounts.

**Reading the table.** "DB calls" is how many requests a screen makes to the
database. "DB waits in a row" is how many had to finish before the next could
start, which is what makes a screen feel slow.

**What is assumed.** 40 ms per database request (`--db-latency`) and 0.2–0.9 s
per Plaid call (`PLAID_DELAYS` in `bot.mjs`). The real times for a bank sync are
in the Vercel logs under `[plaid-sync] timing`.

**Needs** Node 22, Postgres, Chrome (or `--no-browser`), and
[PostgREST](https://github.com/PostgREST/postgrest/releases) on the PATH or in
`POSTGREST_BIN`.

Limits are in `LIMITS` in `bot.mjs`; `--enforce` fails the run when one is passed.
