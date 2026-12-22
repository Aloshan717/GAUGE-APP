# Working on this repo

`evolve/` is the app people use (served at `/evolve/`). `npm run publish:gauge` there
builds it into `gauge-project/public/evolve`. `gauge-project/` is the older app and the site.

## After every change: check that it takes effect everywhere

The owner asked for this. A change is done only when its consequences have been checked,
not when the edited screen looks right.

1. List every place that reads what changed (search for the field and for what is derived
   from it): screens, reports, calorie targets, saved copies on the phone, the older app.
2. Go through it as the user does, in the built app: type, save, leave the page, come back,
   close and open the app. Look at each place from step 1 before and after.
3. Try the ways it can fail: not saved, refused by the server, no connection, answers that
   arrive late or in another order. The user must be able to see when something was not saved.
4. Imitated servers must behave like the real one. Don't hand back the answer the check hopes for.
5. Say in the reply which places were checked and what could not be checked.

Tests: `node tests/run.mjs` in `evolve/`, `npm test` in `gauge-project/`.
