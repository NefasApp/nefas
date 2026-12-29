# How Nefas works

Nefas is a program that runs open AI models on your own computer and shows them as a page in your browser. This page explains the parts, where things are kept and when the internet is used.

## The three parts

When you type `npx nefas`, three things start on your computer.

- **The engine** loads a model into memory and writes the answers. It is a program of its own, so a broken model file cannot take Nefas with it.
- **The page** is what you see in the browser at `localhost:4747`. It talks only to Nefas on the same computer.
- **The local address** lets [your own code](/docs/code) ask in the same way the page does.

None of the three needs the internet once a model is there.

## Where things are kept

Everything Nefas saves is in one folder in your home folder.

```text
~/.nefas
  nefas.sqlite   your chats, characters, folders and settings
  models/        the model files, several gigabytes each
  pictures/      the pictures you made
  read/          what the models have read in your chats, so they can go on from there
  engines/       the programs that run the models
  voice/         the parts that hear and speak
  access-token   what your own code shows at the door
```

`npx nefas remove` deletes all of it. The files in folders you added stay where they are.

## Commands

| Command | What it does |
|---|---|
| `npx nefas` | Start it and open it in the browser |
| `npx nefas --port 4800` | Start at another address number |
| `npx nefas start` | Start it in the background |
| `npx nefas stop` | Stop it |
| `npx nefas doctor` | Find out what is wrong |
| `npx nefas token` | The access token for your own code |
| `npx nefas mcp` | For AI tools that speak MCP |
| `npx nefas remove` | Delete everything Nefas has on this computer |

[Start](/docs/start) has the full list.

## When the internet is used

- **Downloads.** Nefas, a model, the voice, the picture model. Once each.
- **Web search,** only while you have switched it on. The search words go out.
- **The phone connection,** only while you have switched it on. Questions and answers travel encrypted between your phone and your computer.

Asking, reading your files, voice, pictures, characters and tasks all work with the internet off. Settings shows a list of every time Nefas went out, with the reason.

## What it never does

Three things: anything sexual with minors, sexual or nude pictures of real people, and help with building weapons. A small check on your own computer looks for these. It is not perfect, and [the docs say where](/docs/limits).
