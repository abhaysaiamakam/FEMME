# The FEMME phone app

The app on the phone is the screens. The records, the calculations and FEMME AI run on your laptop. A free Cloudflare address joins the two, so the phone may use any internet, not only your Wi-Fi.

## Every time

```bash
./start.sh
```

It opens Docker, starts everything, opens the phone address and keeps the laptop awake. Leave the window open while you use the phone. `Ctrl-C` closes the phone address only; FEMME stays on http://localhost:3000.

| Command | When |
|---|---|
| `./start.sh` | Always. Without the setup below it gives a temporary address |
| `./start.sh --backup` | The network blocks the permanent address. It gives a temporary one, new each time |
| `./start.sh --local` | This computer only, no phone |

The phone address also needs `cloudflared` on the laptop, once: `brew install cloudflared`.

## Install the app

1. Send `FEMME.apk` to the phone (Drive, WhatsApp as a document, or a cable) and tap it.
2. Android asks to allow installs from that app: allow it. If Play Protect warns that it does not know the app, choose **More details**, then **Install anyway**.
3. Open FEMME. The first time it asks **Where is your FEMME?** Type the address that `./start.sh` prints. The phone remembers it.

It needs Android 8 or newer. If the address changes, the app says it cannot reach FEMME; choose **Use another address**.

## A permanent address, free, once

You need a free Cloudflare account. No domain and no card. Workers VPC is a beta, so names in the dashboard may move a little.

1. **The tunnel.** At dash.cloudflare.com open **Workers VPC**, then **Tunnels**, then **Create**. Name it `femme`. Cloudflare shows a command with a long token (it starts with `ey`). Copy only the token.
2. **Your laptop's part.** In the FEMME folder, open the file `.env` (make it if there is none) and add the token. It is a secret: never post it or put it on GitHub. Git ignores this file.
   ```text
   CLOUDFLARE_TUNNEL_TOKEN=paste-the-token-here
   ```
3. **The service.** In **Workers VPC**, **VPC Services**, choose **Create**. Name `femme`, tunnel `femme`, host `127.0.0.1`, HTTP port `3000`.
4. **The address.** In **Workers & Pages** create a Worker called `femme` and deploy the example. Then:
   - **Settings**, **Bindings**, **Add**, **VPC service**: variable name `WEB`, service `femme`.
   - **Edit code**: replace everything with [`phone/worker.js`](../phone/worker.js) and deploy.
5. Cloudflare shows the address, like `https://femme.your-name.workers.dev`. Add it to `.env`:
   ```text
   FEMME_PUBLIC_URL=https://femme.your-name.workers.dev
   ```
6. Run `./start.sh`. It says **Phone address** and yours. Type it into the app once.

The free plan allows 100,000 requests a day, far more than a demonstration uses. Some college networks block the kind of connection the tunnel needs (UDP port 7844). `./start.sh` notices and gives a temporary address instead; a phone hotspot for the laptop also solves it.

**Keep the address to yourself.** Anyone who has it can open the sign-in page, and the passwords of the made-up women are printed in the README. Enter only made-up records.

## Continue with Google

The button appears when `.env` holds the Google client ID of a project whose Android client names the package `app.femme.demo` and the certificate the app was signed with:

```text
GOOGLE_CLIENT_ID=your-id.apps.googleusercontent.com
```

For the button on the **website** at the permanent address, also add that address to the same Google client, under authorised JavaScript origins and redirect URIs. The app does not need this.

## Speaking to FEMME AI

`./start.sh` turns voice on by itself when the speech model is on the laptop. The recording is turned into words on the laptop and then deleted; it is sent to no one else. It is a conversation: FEMME listens, answers in a kind voice, and listens again, until she says goodbye or presses End.

- **Voice:** made by the phone or the computer itself, so nothing is sent away. Settings, FEMME's voice, changes how it sounds.
- **Checking:** doubtful words, and numbers in a question, are said back first. An entry is read out whole, and saved only when she says yes or presses Save it. Anything clinical has to be read and saved in the chat.
- **What it can say:** her own records, the calming pages, and warm fixed phrases. It does not make up medical answers.

The model is free: `ggml-small.bin` (488 MB) from [the whisper.cpp models](https://huggingface.co/ggerganov/whisper.cpp/tree/main). Put it at `femme-models/whisper/ggml-small.bin` in your home folder, or anywhere, with its place in `.env`:

```text
FEMME_SPEECH_MODEL=/full/path/to/ggml-small.bin
```

The first start with voice takes a few minutes longer. English works best. Without `start.sh`, on any system:

```bash
FEMME_SPEECH_MODEL=/full/path/to/ggml-small.bin docker compose -f docker-compose.yml -f docker-compose.voice.yml up --build
```

## Updating the app

From version 1.2 the app looks for a newer one on your laptop when she opens it, and in **Settings, Check for an update**. She taps **Update**, the phone fetches it, and Android asks her to confirm. The first time, Android also asks to allow installs from FEMME; Google Play Protect may offer to scan it. She stays signed in.

To offer a new version: raise `versionCode` and `versionName` in `frontend/web/android/app/build.gradle`, build it as below, then from `frontend/web`:

```bash
npm run apk:share -- "What is new, in one sentence"
```

That puts it in `phone/latest/`, which is not on GitHub. No restart is needed. Build it on the same computer as the last one: Android refuses an update signed by another.

## Build the app yourself

Needs Android Studio. From `frontend/web`:

```bash
NEXT_PUBLIC_NO_EMAIL=on npm run apk:release
```

The file is `android/app/build/outputs/apk/release/app-release.apk`. To build an address in, so nobody types it, put `NEXT_PUBLIC_FEMME_SERVER=https://...` in front as well.
