# nefas-sdk

Ask the [Nefas](https://nefas.app) on this computer from your own code. No dependencies, types included.

```js
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
const { answer } = await nefas.ask("Should I quit my job?")
```

It finds the address and the access token of the running Nefas by itself. If Nefas is not running, type `npx nefas` first.

| Call | What comes back |
|---|---|
| `ask(question, { folder, web, model, character })` | `answer` and `sources`, with file and page |
| `stream(question, options)` | The same, piece by piece |
| `chat(messages)` | The next answer in a conversation |
| `picture(prompt, { shape, size, seed })` | A picture, with `png()` for the file |
| `propose(folder, wish)` | A plan. Nothing changes until somebody says yes in the Nefas window |
| `models()`, `folders()`, `task(id)`, `events()` | What is there, and what is happening |

## In a website

`nefas-sdk/connect` lets a page ask the Nefas of its visitor, after the visitor said yes. Call `connect()` from a click.

```js
import { connect } from "nefas-sdk/connect"

const nefas = await connect({ name: "My app" })
for await (const piece of nefas.stream("Write one line that welcomes me.")) page.textContent += piece
```

There is a finished button too, `<nefas-button>`. Everything about it is at [nefas.app/docs/connect](https://nefas.app/docs/connect).

Errors are a `NefasError` with a `code` and a sentence that says what to do.

More at [nefas.app/docs](https://nefas.app/docs). Apache-2.0.
