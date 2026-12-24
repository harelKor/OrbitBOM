# A STEP file on the local site

Puts an assembly exported from Onshape as STEP on your local site: BOM, quantities, 3D model,
Suggest, automatic drawings. For testing on real parts with no Onshape calls and no production.

Needs the local Supabase and `.env.local` with the Dev sign-in (main README, "Local development"),
and once per checkout: `npm i --no-save replicad-opencascadejs`.

```
npm run step-site:load -- "C:/path/to/file.step"   # about 2 minutes the first time, 1.5 after
npm run step-site                                   # http://localhost:3410 → Dev sign-in → STEP test robot
npm run step-site:load -- change                    # a few changes "in Onshape", then Update System on the site
npm run step-site:load -- remove                    # takes out everything it added
```

Loading again replaces the test robot. Ports: `STEP_SITE_PORT` (3410), `STEP_STAND_IN_PORT` (9790).

How it works: `read.mjs` reads the STEP file into `cad-work/step-site/` (git-ignored: never commit
the team's CAD). `stand-in.mjs` answers what the app asks of Onshape's API and of R2, on this
computer. `preload.mjs`, loaded only into these commands' processes, sends every onshape.com request
to it. The app itself has no code for any of this, so nothing here can run in production; `load.mts`
also refuses a database that isn't on this computer.

What a STEP file doesn't have: materials, processes, mates, sheet metal flat patterns, sub-assemblies
the exporter flattened. Parts that aren't named like a team part (`1691-26-411-01A`, `Part 9`) are
put in a linked "Library" document, as COTS parts are in Onshape. Exports and translations answer 404.
