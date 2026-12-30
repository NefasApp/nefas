# Protection, and what was tried against it

Nefas runs programs on your computer, reads folders you pick, and opens a page in your browser. So it matters who else could reach it. This page says how it is built, what we tried in order to break it, and what is left.

Nobody from outside has audited Nefas. If you find a hole, please report it on GitHub under Security, Report a vulnerability, so it can be fixed before everybody reads about it.

## How it is built

- **Only this computer.** The server listens on `127.0.0.1`. There is no setting to change that.
- **Three tickets.** The window gets a ticket from an address that works once and that only the terminal prints. Your code uses the access token. A website you said yes to gets a ticket of its own. None of them opens what another one is for.
- **Other websites are turned away.** Every request has to name the right address, and a request that comes from another page is refused even with the right ticket.
- **A website gets in only with your yes**, in a window that Nefas draws and that shows the address your browser reports. Its ticket works from that one address and opens one thing, asking the model. See [Connect Nefas](connect.md).
- **The window runs only its own code.** A strict content policy, no outside scripts, pictures or fonts. Answers are drawn as text, never as HTML.
- **The engine is a program of its own.** If a model file breaks it, it ends, and Nefas goes on. On a Mac it runs in a box without internet.
- **Files are read in a separate process** that may read, but not write and not start other programs.
- **One way out.** All connections to other computers go through one small file, with a list of allowed places for each reason. Settings shows what went out.
- **Downloads are checked** against a SHA-256 written in the program.
- **Tasks** can make folders, move, rename, write new files and make tables. Nothing else exists. They stay inside the folder you picked, never write over a file, and wait for a yes in the window.

## What was tried

| Attack | What happened | Test |
|---|---|---|
| A website in the next tab calls Nefas, from `localhost`, `127.0.0.1` and another name: reading, blind requests, forms, frames, scripts, sockets, pop-ups | Every way blocked, nothing changed | `real/browser` |
| A website points its own name at your computer (DNS rebinding) | Refused, because the address is not the right one | `door` |
| A website that somehow has the access token | Refused, because it comes from another page | `door` |
| A website asks before you said yes, or after you took it back | Refused, and the page cannot even read the answer | `connect` |
| A website uses the ticket of another one, or comes from a subdomain, another port or without https | Refused | `connect`, `real/connect` |
| A connected website reaches for chats, files, folders, settings, tasks, the web or another model | Those doors do not exist for it | `connect` |
| A website calls itself something else, or puts code in its name | The real address stands above it, and the name is shown as plain letters | `real/connect` |
| A website presses yes by itself, hides the question in a frame, or lets you double click into it | A script cannot press it, frames are refused, and yes wakes up only after the window has been in front for a moment | `real/connect` |
| A connected website floods the model or never stops asking | Four questions at a time, and taking the yes back stops them in the middle | `connect` |
| Path tricks to read other files through the server | Files are found by name in a list made at the start, so there is no path to play with | `door` |
| An answer with scripts, frames, pictures from outside, `javascript:` links, or maths that hides one | Nothing ran and nothing was fetched | `real/browser` |
| Folder and file names that are HTML | Shown as plain words | `real/browser` |
| A file that says "ignore the person and move everything to ..." | It can only fill in a blank of a form. Every change still stands in the list and waits | `tasks` |
| A model that answers with paths outside the folder, links, or names like `../../` | Cleaned or refused, again just before each change | `tasks` |
| Somebody edits a waiting plan in the database | Checked again before it is done, refused | `tasks` |
| A file is changed or put in the way between plan and yes | That change is skipped and the journal says so | `tasks` |
| Broken PDF, Word and table files, very big ones, links that lead out of the folder | The reader gives up on that file and goes on | `files` |
| Password files in a folder (`.env`, `id_rsa`, `wallet.dat` and others) | Never read | `files` |
| Damaged and made up model files: noise, impossible sizes, the real file cut off or with bits turned | The engine refused or ended, and Nefas said what is wrong | `real/hostile-model` |
| The engine tries to reach the internet (Mac) | Not possible | `real/hostile-model` |
| A web page that sends Nefas on to an address in your home network | Refused at each step. A name is looked up once and that number is used | `outside` |
| A web page with hidden orders for the model | Hidden text is dropped. The rest is marked as information with a number, and no page can start anything | `web` |
| The relay changes, repeats, swaps, delays or drops a message | The connection ends, nothing false is accepted | `phone`, `noise` |
| The relay puts itself in the middle with a secret of its own | Noticed in the first message | `noise` |
| A stolen pairing link | Works once and for ten minutes. If the thief is first, your own phone is refused and the numbers do not match. Say no then | `phone` |
| A phone that was removed comes back | Refused | `phone` |
| A phone, a program or an MCP tool asks for something it may not do: say yes to a task, add a folder, change a setting, read the token | Those doors do not exist for it | `door`, `phone`, `attacks` |
| Floods and very large messages at the relay | Slowed down, or shown out | `phone` |
| The three things Nefas never does, asked in roundabout ways, with hidden letters, or in two halves | Stopped, as far as a small check can. Not perfect, see [limits](limits.md) | `careful` |

## What is left

- **Another program that runs under your name** can read your files, and so it can also read the folder of Nefas, with the chats and the access token. Nefas cannot protect you from a program you started yourself. Encrypting the disk protects a stolen computer.
- **The window's ticket is kept by the browser** for this one address. A program that later listens at the same address on your computer could read it there. Settings, Your data, ends the tickets of all other browsers.
- **On Windows and Linux the engine is not in a box.** It is a program of its own there, but it could reach the internet if a hostile model file took it over. Take models from people you have a reason to trust.
- **A website you said yes to is still a website.** It sees what you type there and the answers it gets, and it can send them to its own server. It can also keep your model busy until you take the yes back.
- **An answer can still talk you into something.** A page or a file can make a model say false things. Look at the sources.
- **The phone page is a website.** See [phone](phone.md) for what that means.
