# Kaze Rush

A browser skateboarding game: skate a coast road through eight kinds of weather, throw tricks, boot the spirits,
race (and slap) your friends. Peer-to-peer rooms, no accounts, no server of our own.

- `game3/` the game engine (three.js). `npm run build` writes `dist/game.js`; `index.html` runs it straight from disk.
- `web/` the site players open (Next.js, built to static files). See `web/README.md` for rooms, privacy and hosting.
- `CREDITS.md` where every asset and library comes from, and under which licence (all free for commercial use).
- `game3/assets/chars/` the eight riders (CC0), already shrunk for the web by `game3/tools/pack-avatars.mjs`.
- `vercel.json` how Vercel builds it: installs both folders, runs `npm run build` in `web/`, serves `web/out`.

## Run it here

```
cd game3 && npm install && cd ../web && npm install
npm run build
npm run serve        # http://localhost:4173
```

## Put it online

Push this repository to GitHub, then in Vercel: Add New → Project → import the repository → Deploy.
Root Directory can be left empty or set to `web`: there is a `vercel.json` for each (repo root and `web/`) holding the install, build and output settings. Leave the build overrides off and set no environment variables. After that, every push to `main` goes live.
