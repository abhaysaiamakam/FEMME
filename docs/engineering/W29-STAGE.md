# W29: Documents

Designed, built and wired 2026-12-25 on the owner's request, in one go with W30. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

Screens built: 30 of 65 with W30 (counted as in W13). It opens from Today, and from "Add or see my reports" in PCOS and Thyroid.

## Built
- `components/Documents.jsx`, `components/SeeFile.jsx`, `app/documents.css`, `lib/documents.js` with tests; wired in `components/Today.jsx`, `Pcos.jsx` and `Thyroid.jsx`.
- Values waiting for her come first. Under them, her papers by year, with a filter by kind and by her own labels.
- Add a PDF or picture, or take a photo. She says what it is; the date is optional. Reading the values is her choice each time and asks for permission first.
- One paper: its date, file, labels, the operation or stay it belongs to, what happened to it, and removal for good.
- `lib/api.ts`: file upload and file opening, on the web and in the phone app. `PdfPagesPlugin.java` draws PDF pages in the phone app, because Android's web view cannot show a PDF; its working copy is deleted at once.
- `components/space.jsx`: Back from a sheet opened on top of another returns to the first one.
- Sample papers for Asha: a December lab report with six values to check, an ultrasound report and a prescription photo (`src/cli/demo-documents.ts`). All synthetic.

## Found while testing, and fixed
- **Signing in by typing could crash the page**, on the web and the phone: the sign-in page and the opening under it used one name, `shown`, for two things. Renamed; `lib/flow-names.test.js` guards it. Earlier tests signed in directly and missed it.
- **The phone app's debug log held whole server answers, including the sign-in token.** `loggingBehavior` is now `none` in `capacitor.config.json`. The emulator log was checked after: none.
- A file name in Hindi or Telugu came back broken, because the server reads upload names one byte per letter. The app puts it together again; the server still stores it broken.
- Typing a label she already has made a second one that looked the same. It is now the same label.

## Stays open
- The server does not say why a reading failed, so the screen names the usual causes.
- Archiving is not offered: the server cannot undo it, and the file can no longer be opened.
- `test/security-probes.e2e-spec.ts` fails in two places: its fixed list of public addresses lacks the two Google sign-in ones approved in ADR-124 (`POST /auth/google`, `GET /auth/google/client`). It is a safety list, so it was left for the owner to decide.

## Checked
- Live as Asha: adding, a wrong file type, the same file twice, a file locked with a password and trying again, permission off and on, labels, kind, date, operation, history, removal, every Undo. At 390, 320 and 1440 wide, day and night. Failed saves and a failed load with stand-in answers. No documents: as Meera.
- In an Android emulator with the built app: typed sign-in, adding a PDF, seeing its page.
- Not checked: a real phone, the phone's camera and file picker, a screen reader, a new account.
