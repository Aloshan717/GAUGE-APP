# Evolve

Weight, InBody, training and nutrition — one plan, built around your goal.
English and Arabic, light and dark, invite-only. A phone web app (add it to the Home Screen).

It shares Gauge's Supabase project, so your weigh-ins, InBody scans, measurements,
goals and lifts are already there — nothing to import.

## Where it runs

Evolve is served inside Gauge's live site at **`/evolve/`** — same Vercel project, same
domain, same InBody reader (`/api/scan`) and the same accounts. Nothing to set up in Vercel.

After changing Evolve, rebuild it into Gauge and commit both folders:

```
npm run publish:gauge    # builds to gauge-project/public/evolve, copies api/burn.js + api/invite.js
```

Gauge's `vercel.json` rewrites `/evolve` to Evolve's page, and Gauge's `index.html` forwards
invite / password-reset email links to `/evolve/`.

## One-time database setup

The first time you open Evolve it shows **“Set up now”**: copy the setup, open Supabase,
paste, Run. (Same as running `supabase/evolve_setup.sql` in Supabase → SQL Editor.)
Until then weight, scans, goal and lifts work; calories/protein, profile, plans and
Apple Watch sync need it.

## Optional

- **Invites from inside the app**: add `SUPABASE_SERVICE_ROLE_KEY` and `ADMIN_EMAILS` to the
  Vercel project's environment variables. Without them, invite from Supabase → Authentication →
  Users → Invite user — the email link opens Evolve.
- **Invite only**: Supabase → Authentication → Sign In / Providers → turn off “Allow new users to sign up”.
- **Own address**: a separate Vercel project with Root Directory `evolve` also works
  (`evolve/vercel.json` is ready); add `ANTHROPIC_API_KEY` there.

## Apple Watch burn (free)

Account → Apple Watch sync → make your key → follow the steps to build a Shortcuts automation
that sends each day's Active + Resting energy to `/api/burn` at 11:55 pm. Or type it in by hand.

## Develop

```
npm install
npm run dev      # http://localhost:5173
npm test         # logic tests (core from Gauge + Evolve)
npm run build
```

Weight suggestions: the Train page stays quiet until a weight has been the same for four weeks
(and four workouts), then suggests the smallest plate or one more set, at most every two weeks.
The rule and the studies behind it are in `src/lib/train.js` (`recommend`).

Code map: `src/lib/` pure logic (tested) · `src/screens/` pages · `src/sheets/` bottom sheets ·
`api/` Vercel functions (`scan`, `burn`, `invite`) · `supabase/` SQL.

Exercise clips: [Open Exercises Dataset](https://github.com/laurentwu/open-exercises-dataset) by Laurent Wu
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), recoloured to the app's green by `scripts/bake-moves.py`.
Which exercise shows which clip is in `src/lib/moves.js`; the files are in `../gauge-project/public/moves` (served at `/moves/`).
Exercises without a clip use photos from [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (public domain).
