# Start

You need a computer with at least 8 GB of memory, some free disk space, and Node 22.18 or newer. Everything else comes by itself.

## 1. Node

Nefas is started with Node, a small program many tools use. Type this into a terminal to see if you have it:

```sh
node --version
```

If a number of 22.18 or higher comes back, go on. If not, get it from [nodejs.org](https://nodejs.org), install it like any other program, and open a new terminal.

On a Mac the terminal is an app called Terminal. On Windows it is called Terminal or PowerShell.

## 2. One line

```sh
npx nefas
```

It may ask once if it may install the package. Say yes. Then a page opens in your browser. It is not a website: it comes from your own computer.

## 3. Pick a model

Nefas looks at your memory, processor and graphics, and names the model that fits. You can take another one. The size stands next to each. The download can stop and go on later, and every byte is checked at the end.

## 4. Ask

From here on it works without internet.

## Check an answer about your files

Add a folder in Files and ask about it. The numbers in an answer, and the names under it, open the page next to the chat. The sentences that hold the answer are marked, and the page is already scrolled to them.

Nefas finds them on your computer by comparing the words and numbers of the question and the answer with each sentence of the page. No model is asked, so nothing gets slower. When no sentence clearly fits, or too many do, the whole piece of text the model read is marked instead. Then read a little more of it yourself.

## Commands

| Command | What it does |
|---|---|
| `npx nefas` | Start and open it. Ctrl+C stops it |
| `npx nefas start` | Start it in the background, so the terminal can be closed |
| `npx nefas stop` | Stop it |
| `npx nefas status` | Is it running, and where |
| `npx nefas doctor` | Find out what is wrong. `--deep` checks every byte of your models |
| `npx nefas token` | The access token for your own code. `--new` makes a new one |
| `npx nefas mcp` | For programs that speak MCP |
| `npx nefas update` | See if there is a newer version |
| `npx nefas@latest` | Start the newest version. It takes the place of an older one that still runs, and asks first if that one is busy |
| `npx nefas remove` | Delete everything Nefas has on this computer |

`--port 4800` lets it listen at another address on your computer.

If you use it every day, `npm install -g nefas` installs the command, and then `nefas` alone is enough.

## Where things are

Everything is in one folder: `.nefas` in your home folder. Models, chats, characters, pictures, settings. "Delete everything" in Settings, or `npx nefas remove`, empties it. The files in folders you added stay where they are, Nefas only reads them.

## What leaves your computer

Three things, and Settings shows a list of each time one of them happened.

1. **Downloads.** Models come from Hugging Face, the engines from GitHub and npm. `npx nefas update` asks npm for the newest version number. These sites see your internet address, as with any download.
2. **Web search**, while you have it switched on. The search words go to the search service, and the pages that are read see a visit.
3. **The phone connection**, while you have it switched on. It goes through a relay that sees only encrypted bytes. See [phone](phone.md).

A website you connected with [Connect Nefas](connect.md) is a case of its own. It sees what you type on that site and the answers it gets, as any website does.

Everything else, your questions, files, voice, pictures and characters, stays on your computer.

## When something does not work

- **"The model did not start."** Mostly there is not enough free memory. Close other programs or take a smaller model.
- **It is slow.** A smaller model helps the most. A graphics card, or a Mac with an Apple chip, makes a big difference. See [speed](speed.md).
- **The page says it has not been let in.** Type `npx nefas` again. It opens the page with a fresh link.
- **Anything else.** `npx nefas doctor` looks at everything and says what to do.

## Settings for the terminal

| Name | What it does |
|---|---|
| `NEFAS_HOME` | Another folder instead of `.nefas` |
| `NEFAS_PORT` | Another port, the same as `--port` |
| `NEFAS_THREADS` | How many processor threads the model may use |
| `NEFAS_GRAPHICS=off` | Use the processor only |
| `NEFAS_ENGINE` | Your own build of `llama-server` |
| `NEFAS_RELAY` | Your own relay for the phone |
| `NEFAS_NO_OPEN=1` | Do not open the browser |
| `NEFAS_STAY_IN=1` | Never open a connection to another computer, whatever is switched on |
