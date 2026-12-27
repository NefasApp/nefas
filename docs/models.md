# The model shelf

Eight models stand on the shelf. All of them are open models whose makers trained them to refuse a lot, and that somebody else opened up again. The names of both stand next to each one in Nefas, with a link to where the file comes from.

| Model | Download | Memory | For |
|---|---|---|---|
| Qwen 3.5 2B | 1.3 GB | 8 GB | The smallest. Quick on almost any computer. |
| Qwen 3.5 4B | 2.7 GB | 8 GB | The everyday one for ordinary laptops. |
| Gemma 4 E4B | 5.3 GB | 16 GB | Warm in conversation, good for characters and voice. |
| Qwen 3.5 9B | 5.6 GB | 16 GB | The best balance for 16 GB. |
| Gemma 4 12B | 7.4 GB | 24 GB | Long texts, stories, editing. |
| Gemma 4 26B | 14.2 GB | 32 GB | Big, but only a part of it works at a time. |
| Qwen 3.8 27B | 16.8 GB | 32 GB | The strongest thinker. Wants a graphics card. |
| Qwen 3.6 35B | 19.8 GB | 48 GB | The biggest. Only a part works at a time. |

All eight can see pictures after one more download, called "eyes" in Nefas.

## How they were chosen

- **The licence allows it.** All eight are Apache-2.0, the original and the opened copy. Models whose licence forbids some uses, or that ask for an account before the download, are not on the list.
- **General models.** Each is an everyday model that lost its refusals. None was made for sexual content.
- **One good size for every computer.** From 8 GB of memory without a graphics card up to a big desktop. Where two models were about the same size, the one that writes better plain language stayed.
- **One file.** Each model is a single GGUF file of the kind Q4, which keeps most of the quality at a quarter of the size.
- **Pinned.** Nefas asks for one exact version of the file and compares its SHA-256 after the download. A file that was changed later, or on the way, is thrown away. The list is in [`models.json`](../app/src/parts/models.json).

## What "opened up" means

Somebody found the part of the model that produces refusals and turned it down. That is not a new training. The model knows what it knew before. It can still hesitate now and then, and it can be wrong with great confidence. Opening a model up also costs it a little precision.

## Your own models

Any GGUF file works. In Nefas open Settings, Models, Add your own, and give the place of a file on your disk or a Hugging Face address. Files from strangers can hold bad behaviour that nobody sees from the outside, so take them from people you have a reason to trust. The engine that reads the file runs as its own program without internet access, so a broken file stops that program and not your computer.

## The other parts

| Part | What it does | Download | Licence |
|---|---|---|---|
| Moonshine base | Hears English | with Voice | MIT |
| Parakeet 0.6B v3 | Hears 25 European languages | 672 MB, only if you pick it | CC BY 4.0 |
| Supertonic 3 | Speaks, ten voices | with Voice | OpenRAIL-M |
| Silero VAD | Notices when somebody talks | with Voice | MIT |
| Granite Embedding 107M | Finds pieces of your files by meaning | 121 MB | Apache-2.0 |
| FLUX.2 klein 4B | Makes pictures | about 5.2 GB with its helpers | Apache-2.0 |

Voice is about 330 MB together. Nothing of this is downloaded before you open the room it belongs to and press the button.
