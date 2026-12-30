# Call it from your own code

While Nefas runs it listens at `http://localhost:4747/v1` on your computer, and only there. There is no account in between and no price per request.

Every sample on this page is run by a test before a version goes out.

## The access token

Any program on your computer may try that address, and so may any website open in your browser. That is why each request carries an access token. Nefas makes one on the first start. You find it in Settings, For your code, or in the terminal:

```sh
npx nefas token
```

The samples below expect it in `NEFAS_TOKEN`:

```sh
export NEFAS_TOKEN="$(npx nefas token)"
```

Whoever has the token can ask your models and the folders you added. They cannot add folders, change settings or say yes to a task. A new token in Settings makes the old one useless.

## Ask a question

The address speaks the common chat completions shape. Tools that let you set a "base URL" work with `http://localhost:4747/v1` and the access token.

```sh run
curl -s http://localhost:4747/v1/chat/completions \
  -H "Authorization: Bearer $NEFAS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"messages": [{"role": "user", "content": "Is my dating profile bad? Be honest."}]}'
```

Leave `model` out and Nefas uses the one you picked. With a name you choose another one that is on this computer.

```sh run
curl -s http://localhost:4747/v1/models -H "Authorization: Bearer $NEFAS_TOKEN"
```

With `"stream": true` the answer comes piece by piece as server-sent events, and `data: [DONE]` ends it.

```sh run
curl -sN http://localhost:4747/v1/chat/completions \
  -H "Authorization: Bearer $NEFAS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"stream": true, "messages": [{"role": "user", "content": "Write the first line of a toast."}]}'
```

`temperature`, `top_p`, `max_tokens`, `stop`, `seed`, `response_format` and `tools` are passed on to the model.

## SDK

For JavaScript and TypeScript. It has no dependencies and finds the address and the token of the running Nefas by itself.

```sh
npm install nefas-sdk
```

```js run
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
const reply = await nefas.ask("Should I quit my job?")

console.log(reply.answer)
```

### Ask about a folder

Add the folder in Nefas first, under Files. Then name it here. The answer says which file and which page it came from.

```js run folder
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
const reply = await nefas.ask("How much notice do I have to give?", { folder: "Lease" })

console.log(reply.answer)
for (const s of reply.sources) console.log(s.title, s.page ?? "")
```

### Piece by piece

```js run
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
for await (const e of nefas.stream("Write the toast.")) {
  if (e.type === "text") process.stdout.write(e.text)
}
```

### Make a picture

```js run pictures
import { writeFile } from "node:fs/promises"
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
const picture = await nefas.picture("A white spiral staircase seen from below", { size: "small" })

await writeFile("staircase.png", await picture.png())
```

### Plan a task

A program can ask for a plan. It gets the list of changes back, and nothing has happened yet. The person says yes in the Nefas window, and only there.

```js run task
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
const task = await nefas.propose("Receipts", "Sort these files into folders by month")

console.log(task.state)
for (const c of task.changes) console.log(c.do, c.from ?? "", c.to)
```

### Listen

Downloads, pictures and tasks, as they happen.

```js run events
import { Nefas } from "nefas-sdk"

const nefas = new Nefas()
for await (const e of nefas.events()) {
  console.log(e.type)
  if (e.type === "hello") break
}
```

### When something goes wrong

Every error is a `NefasError` with a `code`, a `status` and a message in plain words that says what to do.

```js run
import { Nefas, NefasError } from "nefas-sdk"

const nefas = new Nefas()
try {
  await nefas.ask("Hello", { folder: "A folder nobody added" })
} catch (e) {
  if (e instanceof NefasError) console.log(e.code, e.message)
}
```

## MCP server

MCP is a common way for AI tools to use other programs. Any tool that speaks it can ask your models and the folders you added.

```json run
{
  "mcpServers": {
    "nefas": { "command": "npx", "args": ["nefas", "mcp"] }
  }
}
```

| Tool | What it does |
|---|---|
| `ask` | Asks the model on this computer |
| `list_folders` | Names the folders you added |
| `ask_files` | Asks about one of them, with file and page |
| `make_picture` | Makes a picture on this computer |
| `run_task` | Plans a job. It waits for your yes in the Nefas window |

Nefas has to be running. If you do not want the whole app for this, `npx nefas-mcp` is the same server as a small package of its own.

## All addresses

| Request | What it does |
|---|---|
| `POST /v1/chat/completions` | A conversation in the common shape |
| `POST /v1/embeddings` | Texts as numbers for searching by meaning. Needs the file finder |
| `GET /v1/models` | The models on this computer |
| `POST /v1/ask` | `question`, and if you want `folder`, `character`, `web`, `model`, `think`, `stream` |
| `GET /v1/folders` | The folders you added |
| `GET /v1/characters` | The characters who live here |
| `POST /v1/pictures` | `prompt`, and if you want `shape`, `size`, `seed`. Answers when the picture is done |
| `GET /v1/pictures/{id}` | The picture as a PNG file |
| `POST /v1/tasks` | `folder` and `wish`. Answers with the plan |
| `GET /v1/tasks/{id}` | How far it is |
| `GET /v1/events` | What happens, as server-sent events |

Errors look like `{"error": {"code": "...", "message": "..."}}`.

## Good to know

- **One at a time.** There is one model in memory, so questions wait in line behind each other.
- **Not reachable from other computers.** Nefas listens on `127.0.0.1` and has no setting to change that.
- **Web pages cannot call it.** Requests with a foreign `Origin` are turned away, also with the right token. For a site there is [Connect Nefas](connect.md), where the person says yes first.
- **Web search** only works for code while it is switched on in Nefas.
