# How fast it answers

Two things decide it: how big the model is, and how fast the memory is in which it sits. A rule that holds well: twice the size, half the speed. Models write in small pieces, often a bit shorter than a word. People read four or five words a second, so from about 8 pieces a second on the answer is ahead of your eyes.

## Measured by us

One computer, processor only, three threads, a laptop from 2019 with an Intel Core i9-9980HK.

| Model | Ready after | Reads | Writes |
|---|---|---|---|
| Qwen 3.5 2B (1.3 GB) | 2.5 seconds | 50 a second | 15 a second |

On the same laptop: one sentence of six and a half seconds is spoken after 1.2 seconds, and a sentence of that length is written down in about a quarter of a second.

## Asking on in the same chat

What a model has read once it keeps, as long as the start of the chat stays the same. So each page found in your files stays with the question it was found for. A follow-up question costs its own words, the last answer, the pages that are new, and the one page that fits best, which is shown again right beside the question.

Two chats about three papers, 12 follow-up questions, Qwen 3.5 2B on the laptop above:

| For each follow-up question | Read again |
|---|---|
| Every page at the start of the chat, as it was | 1,267 pieces |
| Every page at its question, as it is now | 391 pieces |

When a chat gets longer than the model can hold, the oldest questions give up their pages first, four at a time.

## Coming back to a chat

After a quarter of an hour without a question the model leaves the memory of the computer, and when you open another chat it turns to that one. Before it does, Nefas puts what the model has read on your disk. Come back an hour or a week later and it goes on where it was.

A chat of about 2,800 pieces, Qwen 3.5 2B on the laptop above, the model asleep, one more question asked. Waking the model is part of the time:

| The first word of the answer | After |
|---|---|
| The whole chat read again, as it was | 27.7 seconds |
| Picked up from disk, as it is now | 3.3 seconds |

That chat takes 118 MB on the disk. The copies lie in the folder `read`, together they use at most 4 GB and never more than a tenth of the free space, and the ones you have not used for the longest time go first. A copy goes when you delete its chat. In Settings, under Answers, you can switch it off or give it 20 GB.

A copy belongs to one chat and one model. The engine compares it word for word with the chat before it is used, so if you change an earlier question, everything after it is read again. A model that has eyes for pictures reads its chats from the start.

## Measured by others

These numbers come from the public scoreboards of llama.cpp, the engine Nefas uses. All of them were made with the same model, Llama 2 7B in Q4_0, a file of 3.8 GB. That is between Qwen 3.5 4B (2.7 GB) and Qwen 3.5 9B (5.6 GB) on our shelf.

| Computer | Pieces written per second |
|---|---|
| Mac with M1 | 14 |
| Mac with M2 | 22 |
| Mac with M4 | 24 |
| Mac with M5 | 32 |
| Mac with M4 Pro | 50 |
| Mac with M5 Pro | 66 |
| Mac with M4 Max, 40 cores | 83 |
| Laptop with built-in Intel Iris Xe | 6 to 8 |
| AMD Radeon RX 6600 | 51 |
| AMD Radeon RX 7800 XT | 121 |
| Intel Arc B580 | 70 |
| NVIDIA RTX 3060 | 76 |
| NVIDIA RTX 4060 Ti | 64 |
| NVIDIA RTX 5070 | 128 |
| NVIDIA RTX 4090 | 186 |

Sources, read on 27 December 2026: [Apple chips](https://github.com/ggml-org/llama.cpp/discussions/4167), [NVIDIA cards](https://github.com/ggml-org/llama.cpp/discussions/15013), [AMD and Intel](https://github.com/ggml-org/llama.cpp/discussions/10879).

Nefas shows the real speed under every answer, so you never have to guess on your own computer.

## How much memory

A model needs its own size, about 1 GB more for the conversation, and room for the rest of your computer. Nefas leaves at least 3 GB, or a quarter of the memory, for your other programs. On a Mac with an Apple chip it uses about two thirds.

| Memory | What fits well |
|---|---|
| 8 GB | Qwen 3.5 2B, Qwen 3.5 4B |
| 16 GB | Gemma 4 E4B, Qwen 3.5 9B |
| 24 GB | Gemma 4 12B |
| 32 GB | Gemma 4 26B |
| 48 GB or more | Everything on the shelf, with room for long chats |

Gemma 4 26B and Qwen 3.6 35B are built so that only a part of them works on each word. They need the memory of a big model and answer at the speed of a much smaller one.
