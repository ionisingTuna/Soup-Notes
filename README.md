# Soup Notes

One note. One line per fact, note, or to-do. This is a brutalist, local-first web app: no sign-in, cloud AI, analytics, or server database.

## Use it

- Add a line with Enter. Click an existing line to edit, date, or delete it. Search and the open to-do and focus views filter the same note. A multiline paste opens a preview. A duplicate needs an extra click. One long line can wrap on screen without becoming multiple entries.
- `[ ]` and `[x]` are ordinary text. Archive completed, unpinned tasks under `---`. Up to three pinned lines stay at the top; rank by use keeps their order and sorts the other lines highest count first. Ties preserve their previous order. A completed answer or conflict adds one point to each distinct cited line; an explicit source jump adds one point. Viewing, search, and question suggestions don't count. Undo keeps the last 12 edits, including reorders, and retains usage counts for lines that still exist.
- The note is saved unencrypted in this browser profile for this exact address. Clearing site data or losing the profile can erase it. Export `.txt` or copy the text. Import, paste and received sound show a preview before replacing the note. Text transfers preserve lines, order, optional plain-text dates and to-do marks. They do not transfer pin or usage metadata, completion timestamps or undo. Changes from another tab are checked before writing. This is not cross-device background sync.
- Home-screen quick capture uses the install controls in a supported browser. The first visit must be online and the service worker must finish preparing the app. Basic note actions work before AI setup. Print shows the entire note, not just the current filtered view; a long note naturally spans pages.
- On supported browsers you can tap Share to open the OS file picker/share sheet, with `.txt` download as fallback. A QR code can carry up to 600 UTF-8 bytes. Scan it as plain text and paste on the receiving device. The QR code contains the note in clear text.
- Experimental sound transfer sends the whole note text in 60-byte batches. The receiver checks packet CRCs, order, completeness and a whole-note CRC before showing any preview. Start Listen on the receiver, put the devices close in a quiet room, then tap Send. Progress is visible on both devices. The receiver waits up to 45 seconds for a first chunk and stops after 30 seconds without another valid chunk. No partial transfer applies. If chunks are missed, the receiver can keep them in memory and resume listening. The sender enters the missing numbers and replays only those chunks within the same session; this is manual, not an acknowledgement or automatic retry. Reloading or changing the sending note ends the repair path. Tones are audible and unencrypted. Anyone nearby who decodes them can read the note. Audio is processed in memory only. Needs HTTPS, Web Audio, AudioWorklet, a working microphone and a 48 kHz AudioContext. CRC detects corruption, not sender identity. The sender offers an optional slower modulation and a one-second audible test tone; hearing it does not verify that the receiver can decode the transfer. Measured fast-mode encoded playback: 60 bytes ~8 seconds, 300 bytes ~40 seconds, 1 KiB ~2 minutes 23 seconds. Setup, room acoustics, and retries can add time. Use text transfer for longer notes.
- The everyday editor and Ask strip stay in the main view. More holds transfer and print. The app uses device light/dark appearance without an account. The browser's physical keyboard and viewport behavior may vary by phone.

## More note and backup tools

Recent answers stay in the current tab until dismissed or reloaded. You can copy an answer with its quoted source, or append an extracted answer as a dated line. Use a line's action menu to scope a question, or select multiple lines to move, archive or delete them. On touch screens, swipe a task right to toggle it, or swipe any line left for its actions. A single-word search can find a one-edit typo. The Due Soon filter shows open tasks due in the next seven calendar days or overdue, from a trailing `due:YYYY-MM-DD`; no notifications are scheduled. Tags filter the same note. HTTP(S) links show their destination, do not load a preview, and open only when clicked. More includes storage protection, plain-text editing, and exact find-and-replace with a before/after preview. The app remembers the last reading position unless you launch Quick capture. Common count questions, such as “How many tasks are open?”, run without AI. A second open tab refreshes when it detects a saved change; it warns instead of overwriting stale data.

An encrypted `.soup` export uses AES-256-GCM with a fresh salt and IV and PBKDF2-SHA-256 (600,000 iterations) in Web Crypto. It encrypts the backup file only, not the live browser note. Use a strong passphrase, which cannot be recovered by the app. Decrypting a file opens a preview and does not change the note. Start Over requires typing the exact confirmation and removes the note, undo history and cached AI in this browser, leaving the offline shell.

## Local AI

Select **Set up offline AI** once while online. It stores 104,455,706 uncompressed bytes of pinned model/runtime assets, about 104 MB, plus the app shell. Browser storage may evict these files; retry online if that happens. The model can run without WebGPU, uses one WASM thread in a worker, and can be stopped. Setup must complete in each browser profile separately. Retry reuses completed downloads. Asking and suggesting don't download model weights or send private input anywhere. Browser/OS features such as keyboards and the share sheet have their own behavior outside the app.

The English-language model extracts an exact span from a note line rather than inventing text or summarizing across lines. It shows its source and the line's explicit date or age since creation on this device. It can miss answers or pick the wrong span, even with a source. Conflict checks are limited to same-label facts (`Key: Value`) and matching sentence frames with different extracted answers. Suggested questions are local question patterns tested with the same models; there may not be two usable suggestions for a given note. There is no cloud fallback.

- Retrieval: [Xenova/all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2/tree/751bff37182d3f1213fa05d7196b954e230abad9), revision `751bff37182d3f1213fa05d7196b954e230abad9`. The conversion model card labels it Apache-2.0.
- Extractive QA: [Xenova/distilbert-base-cased-distilled-squad](https://huggingface.co/Xenova/distilbert-base-cased-distilled-squad/tree/bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d), revision `bdbb0a5e9c617c3c7ea9f3cbaf2be3ad871bcd7d`. Its [upstream DistilBERT model](https://huggingface.co/distilbert/distilbert-base-cased-distilled-squad) is Apache-2.0. The Xenova conversion does not independently declare a license at the pinned revision; do not mirror or bundle those weights without resolving that. The app downloads both pinned models directly from their source, does not redistribute their weights and never submits note text to that host.
- Bundled third-party notices are in `public/licenses/`; the runtime is copied from the locked ONNX Runtime Web dependency during build. The models and WASM aren't checked into Git.

## Build and test

Use Node 22.24 or compatible, and a Chromium browser available to Playwright (the test scripts use installed Chrome by default).

```sh
npm ci
npm run lint
npm run build
npm run preview -- --port 4173
# In another terminal:
npm test
npm run test:sound
```

The tests populate synthetic notes only. The smoke test uses real pinned downloads, setup retry/cancel, exact source answers, conflict and unknown cases, export/restore, and a cold offline tab. `SOUP_SCREENSHOTS` optionally sets an output directory. The sound test sends synthetic UTF-8 note text through Chromium's fake microphone offline and checks local playback. Neither test verifies a physical Android device, iPhone/Safari, iOS installation, OS share sheet behavior, real acoustic performance, or low-memory phones. Deploy on HTTPS at a stable address and test those before a mobile-ready release. A phone can add and edit a note without running the AI.
