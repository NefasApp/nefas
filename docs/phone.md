# How the phone connection works

Your phone asks, your computer at home answers. The computer has to be on, awake and running Nefas.

## The way of a question

1. When you switch the connection on, your computer opens one connection out to a relay. Nothing on your home network has to be changed, and nobody can connect to your computer from outside.
2. The phone opens `nefas.app/phone` in its browser and connects to the same relay.
3. The relay passes bytes from one to the other. They are encrypted on one device and can be read only on the other.

## Pairing

Nefas on the computer shows a square code. It holds the room at the relay, the public half of your computer's identity, and a secret that works once and for ten minutes. All of it stands behind the `#` of an address, a part that browsers do not send to any website.

The two devices then greet each other and both show a six digit number that is worked out from that greeting. Say yes on the computer only if the numbers are the same. If somebody else had opened your code first, the numbers would differ or your phone would be refused.

After that both sides keep a fresh secret of their own for this pair. The code is worth nothing any more.

## The encryption

- The greeting is the Noise protocol, pattern `XKpsk3`, with X25519, ChaCha20-Poly1305 and SHA-256. The building blocks come from the [noble](https://paulmillr.com/noble/) libraries, which were audited. The greeting is checked against published test vectors.
- Every connection makes new session secrets. A message that is repeated, dropped or moved breaks the connection instead of being accepted.
- Our own code around it has not been audited by anybody else.

## What the relay sees

It sees that two devices are talking, their internet addresses, when, and how much. It cannot see what. It keeps no messages, and it writes no list of who was there. The operator of `nefas.app` also serves the phone page itself: if that page were replaced by a bad one, the encryption would not help you. That is true for every website that encrypts in the browser. If this matters to you, run your own relay and page, both are in this repository.

## What the phone may do

It can ask, also about the folders you added, open your chats, talk to your characters, use the voice and make pictures. It cannot add folders, open files, start tasks, change settings or see your access token.

Remove a phone in the list on the computer and it is cut off at once.

## Holding $NEFAS

The relay at `nefas.app` can be set to open only for wallets that hold a certain amount of $NEFAS on Solana. When it is, Nefas shows the amount and asks you to connect a wallet. The wallet signs a short message. That is not a transaction, it costs nothing and gives no access to anything you own. The relay looks up the balance once a day while you use the connection.

When it is not set that way, no wallet is asked for, and Nefas does not mention one.

## Your own relay

```sh
npm run build
PORT=8080 node relay/dist/relay.js
```

Then put its address into Nefas before you start it: `NEFAS_RELAY=wss://your.address/relay npx nefas`. The relay needs a web server with a certificate in front of it. The phone page comes from the same address, so run `web/` there as well.
