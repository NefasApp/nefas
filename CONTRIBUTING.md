# Working on Nefas

You need Node 22.18 or newer. Nothing is compiled, and no model is needed for the quick tests.

```sh
npm ci --ignore-scripts
npm run build      # app, SDK, MCP server, relay and site, each into its dist folder
npm test           # the quick tests, with a stand-in for the engine
npm run types
node app/dist/nefas.js
```

`NEFAS_HOME=/tmp/try node app/dist/nefas.js` keeps your own Nefas out of it.

## Where things are

| Folder | What is in it |
|---|---|
| `app/src/base` | Settings, the database, errors in plain words, and `outside.ts`, the only way to another computer |
| `app/src/machine` | Looks at the computer and says which model fits |
| `app/src/parts` | What can be downloaded, with address, size and fingerprint |
| `app/src/brain` | Starts and stops the engine, and the check for the three things Nefas never does |
| `app/src/rooms` | Chats, files, pictures, voice, web, characters, tasks |
| `app/src/phone` | Pairing and the encrypted line |
| `app/src/door` | The local server, for the window and for your code |
| `app/ui` | The window |
| `packages` | The SDK and the MCP server |
| `relay` | Passes encrypted bytes between a phone and a computer |
| `web` | nefas.app, with the phone page |
| `tests` | One file for each part. `tests/stand-in` plays the engine |

## With a real model

```sh
npm test -- real
```

This downloads the smallest model, the engine, the voice and the file finder (about 1.8 GB, kept in a temporary folder, or where `NEFAS_REAL_HOME` points) and then uses them in a process that has no internet. `NEFAS_CHROME=/path/to/chrome npm test -- real browser` attacks the window from a second website.

## Rules of the house

- **One way out.** A connection to another computer goes through `app/src/base/outside.ts`, needs a reason, and is written down where the person can read it. A test looks for others.
- **No packages for the person who installs it.** What Nefas needs is built in. New dependencies need a good reason and a licence that fits. Run `node tools/notices.ts` afterwards.
- **An error has two sentences.** What happened, and what to do now. In words a person without a technical background understands.
- **A task has a short list of things it can do.** Deleting is not on it, and will not be.
- **Text from files, pages and models is a stranger's text.** It is never run, never shown as HTML, and never decides anything by itself.
- **No counting of people,** no reports.

A change comes with a test that failed before it.
