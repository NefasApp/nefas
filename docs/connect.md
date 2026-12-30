# Connect Nefas

One button that lets your site or app use the AI on your visitor's own computer. It works like connect wallet. The visitor presses the button, a small window from their own Nefas asks them, and after the yes your page can ask the model that runs there.

There is no account to make and no bill per question, and your server never sees what people ask unless your page sends it there.

## The button

This is a whole page. Save it as a file on your site, open it and press the button.

```html run
<!doctype html>
<meta charset="utf-8">
<title>My app</title>

<nefas-button name="My app"></nefas-button>
<p id="answer"></p>

<script type="module">
  import "https://nefas.app/connect.js"

  const button = document.querySelector("nefas-button")
  button.addEventListener("nefas-connect", async (event) => {
    const nefas = event.detail
    document.querySelector("#answer").textContent = await nefas.ask("Write one line that welcomes me.")
  })
</script>
```

The button does the talking. It says when Nefas is not running, when there is no model yet and when somebody is on a phone. On the next visit it connects again by itself, where the browser allows that.

`theme="light"` makes it white. `--nefas-radius` sets the corners. When the visitor presses it again it disconnects and sends `nefas-disconnect`.

## Your own button

The same thing without our button, from npm:

```sh
npm install nefas-sdk
```

```js run
import { connect } from "nefas-sdk/connect"

document.querySelector("#write").addEventListener("click", async () => {
  const nefas = await connect({ name: "My app" })
  const page = document.querySelector("#answer")
  for await (const piece of nefas.stream("Write one line that welcomes me.")) page.textContent += piece
})
```

Call `connect()` straight from a click. Browsers block a window that opens by itself.

| Call | What it does |
|---|---|
| `connect({ name, port })` | Opens the small window and waits for the yes |
| `reconnect()` | The connection from the last visit, without a window. `null` when there is none |
| `nefas.ask(question, settings)` | The whole answer as text |
| `nefas.stream(question, settings)` | The same, piece by piece |
| `nefas.model`, `nefas.sees` | The name of the model, and whether it can look at pictures |
| `nefas.disconnect()` | Your page forgets the connection |

A question is a text, or a whole conversation as a list of `{ role, content }` with the roles `system`, `user` and `assistant`. The settings are `system`, `temperature`, `max_tokens` and `signal`, which stops an answer.

## When something goes wrong

Every error is a `ConnectError` with a `code` and a sentence that says what happened.

| Code | What it means |
|---|---|
| `not-running` | Nefas is not running, or it is older than 0.1.4 |
| `not-in` | Nefas runs, but this browser has not been let in yet |
| `no-model` | There is no model on that computer yet |
| `declined` | The visitor said no |
| `closed` | The visitor closed the window |
| `blocked` | The browser blocked the window |
| `phone` | Nefas runs on computers, and this is a phone |
| `not-connected` | The visitor took the yes back, also in the middle of an answer |
| `busy` | Your site already has four questions waiting |

## What a connected site can do

| It can | It cannot |
|---|---|
| Ask the model the person picked | Pick another model or download one |
| Send up to four pictures with a question | See chats, files, folders, characters or settings |
| Know the name of the model | Search the web through Nefas, or start a task |

The yes belongs to one exact address. `https://example.com` and `https://www.example.com` are two sites. It ends when the person takes it back in Settings, Websites, or after 90 days without a visit. Taking it back also stops an answer that is being written.

Like on any website, your page sees what people type into it and the answers it gets. Say what you do with them.

## How it travels

The page asks `http://localhost:4747` on the visitor's own computer. Chrome may ask the visitor once whether your site may reach apps on their device. Where a browser does not allow it, as Safari does not, the small window stays open and carries the questions and answers. Your code is the same in both cases.

- **Your site needs https**, or `localhost` while you build.
- **A content security policy** on your site has to allow `script-src https://nefas.app` if you use our script, and `connect-src http://localhost:4747` for the direct way.
- **`Cross-Origin-Opener-Policy: same-origin`** cuts your page off from windows it opens. Use `same-origin-allow-popups`.
- **One at a time.** There is one model in memory, so your question waits behind what the person is doing in Nefas.
- **Models differ.** Somebody with a small laptop has a small model. Keep the work you ask for small, and show the answer as text.
