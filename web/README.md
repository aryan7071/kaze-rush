# Kaze Rush (web)

The site players open. A Next.js app that builds to plain static files, wrapped around the game engine in `../game3`.

## Run it on this computer

```
cd web
npm install        # once
npm run build      # builds the engine, copies it into public/game, writes the site to out/
npm run serve      # http://localhost:4173
```

`npm run dev` gives live reload for the lobby page (the engine is rebuilt once at start).

## How friends join

1. One person opens the site, types a name and presses **Create a room**.
2. They press **Copy invite link** and send the link to their friends (it looks like `https://your-site/#room=QK7M2PXW`).
3. Each friend opens the link, types a name and presses **Join room**.
4. Anyone presses **Start race**: everybody is put on the start line and a 3-2-1 countdown runs.

Up to 8 players per room. Without a link, a friend can type the 8-character room code on the front page instead.

## Put it online (GitHub + Vercel)

1. Push the repository to GitHub (from the folder above this one): `gh repo create kaze-rush --private --source . --push`
2. In Vercel: Add New → Project → import that repository → Deploy. Change nothing: `vercel.json` in the repository root
   already says how to install, build and what to serve, and sets the security headers.
3. From then on every push to `main` is built and goes live; other branches get preview links.

Vercel only builds and hands out the files in `web/out`. There are no functions, no database and no environment variables to set.
(The avatar file is about 17 MB, so the first load takes a moment on a slow connection.)

## What is stored, and where data goes

- **No server of ours.** No API routes, no database, no accounts, no analytics, no cookies. The host only hands out files.
- **Achievements** are kept in the player's own browser (`localStorage`), nowhere else.
- **Game data goes browser to browser** over WebRTC, encrypted in transit. Nothing passes through this site.
- **Finding each other** needs an introduction. [Trystero](https://github.com/dmotz/trystero) does it through public Nostr relays run by other people. The introduction is encrypted with the room code, so a relay sees that two browsers are meeting, not what they say. After that the relay is out of the picture.
- **The room code is the key.** Anyone who has the link can join. Codes are 8 random characters (about 40 bits); the code sits after `#` in the link, which browsers do not send to web servers.

## Things to know before sharing a link widely

- **Players in a room can see each other's IP address.** That is how any direct connection works. Share links with people you trust.
- **Some networks cannot connect directly** (strict company or mobile networks). Fixing that needs a relay server (TURN), which means either running one or paying for one; it is left out so that nothing sits in the middle.
- **Kicks and slaps between players:** your game tells the other player's game "I hit you"; theirs only believes it if you really are right beside them, and at most once every two seconds.
- **Each player's own browser decides where their rider is.** Among friends that is fine; a determined cheater could fake a score.
- **What the game accepts from another player** is a name (letters, digits, spaces, `_`, `-`, 14 characters), and short lists of numbers, rate-limited per player and range-checked (`../game3/src/remote.js`, `lib/net.js`). Nothing received is run as code or inserted into the page as markup.
- The page sets a Content-Security-Policy (in `app/layout.js`) that only allows scripts from the site itself and network connections to the site and to `wss:` relays.

## Layout

- `app/page.js` lobby: name, solo / create / join, the room panel during play
- `lib/net.js` rooms: Trystero wiring, what is let in from other players
- `scripts/copy-game.mjs` copies the engine build and unpacks the avatar into `public/game`
- `../game3/src` the game engine (three.js); `KazeRush.start(opts)` returns the hooks the room layer calls
