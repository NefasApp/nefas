# nefas.app

The website, the page that phones open, and the relay behind both. One small server with everything in memory, no database.

```sh
npm ci
npm run build:web
PORT=3000 node web/dist/server.js
```

| Where | What |
|---|---|
| `pages/` | The pages. `<!--when holders-->` and the like show a part only while it is true |
| `updates.json` | The posts of the Updates page. Each has a time (`at`, in UTC) and appears when it has come |
| `inside/` | What `/inside` plays back: `record.json`, made by `node tools/inside.ts` with the real program and a real model, and the example papers it read |
| `links.json` | GitHub, X, the place to buy and the token address, each in one line. `null` means: not there yet, and the page says so |
| `photos/` | A day and a night file for each picture. Put a new file with the same name there and build again |
| `src/` | The server, and what runs in the browser |
| `../docs/` | The docs pages are made from these files |

## Settings of the server

| Name | What it does |
|---|---|
| `PORT`, `HOST` | Where it listens |
| `BEHIND_PROXY=1` | It stands behind a web server that says in `x-real-ip` who is visiting |
| `MINT`, `AMOUNT` | Together: the phone connection opens only for wallets that hold this much of this token. Neither: it is open for everybody. All pages follow by themselves |
| `HIDDEN=1` | Asks search engines to stay away, until the site is open |
| `RELAY_SECRET` | Long random text. Without it everybody has to sign again after a restart |
| `SOLANA_RPC` | One or more addresses, with commas, to read balances from. Without it: the public one |
| `RELAY_URL` | Use a relay that runs somewhere else |
| `TOKEN`, `BUY` | Instead of the two lines in `links.json` |

`web/Dockerfile` builds the whole thing, `relay/Dockerfile` only the relay.
