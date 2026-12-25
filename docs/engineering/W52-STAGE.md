# W52 to W54: Privacy, security, your data

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No route, rule, migration or permission text changed.

## Built
- **52 Privacy** (`components/Privacy.jsx`, `lib/privacy.js`): twelve permissions in plain words, drawn as a flower with one petal each. Switching on always shows what it does first; switching off is one tap with undo. The full permission text and its version are there to read. After a no, she can delete what FEMME worked out under that permission. All her earlier answers are listed.
- **53 Security** (`components/Security.jsx`, `lib/security.js`): a second lock with an authenticator app (code to scan, key to type, ten spare codes), devices signed in now, sign out one or all others, what happened in her account, change password, lock the account.
- **54 Your data** (`components/MyData.jsx`, `lib/mydata.js`): one file with everything, her timeline or her medicines; it is made in the background, saved, and deleted after a day. Deleting the account takes typed words and proof that it is her, then waits 7 days with one button to keep everything.

Opened from the "You" sheet and from her profile. `components/Proof.jsx` asks for the password, or for a second step when she has one.

## Safety choices
- The scan code is drawn on the device (`lib/qr.js`, no library), so the key in it is never sent anywhere. It was read back correctly by macOS at six sizes.
- A wrong password or code says so and never signs her out. Before this, `lib/api.ts` would have treated it as an ended session. It also renews a session for account pages now.
- Passwords, keys and spare codes are held in memory only while the page is open, never stored.
- Two permissions nothing uses yet (statistics, research) are shown only if she once said yes.
- In a copy that sends no email (`docker-compose.yml`), changing the password and locking the account are not offered, because the way back is a link by email. The "This wasn't me" button in Notifications signs out every other device there instead.

## Sample data
`demo-women-run.ts` signs out its own sessions when it is done, so the device list starts clean. Browsers stay signed in.

## Known limits
- **Pausing an account** exists in the backend but has no button yet: coming back needs an emailed link and a page for it.
- The phone app cannot save the file; it says to use the website.
- Someone who signed up with Google has to choose a password before adding a second lock or taking a copy.
- While a deletion is waiting, only Your data shows it. The server also sends an email.
- The permission texts are placeholders and **not legally reviewed**; the screen says so.

## Checked
As Asha, Priya and the unused accounts at 320, 390 and 1440 wide, light and dark: permissions off, undone, deleted and on again; a second lock set up with real codes, a wrong code, a spare code, and signing in with it; a real zip made and saved; deletion asked for and cancelled; other devices signed out; wrong password; a lost connection. Web tests 383.
**Not tried:** the emailed links (this copy sends none), scanning with a real phone, an actual deletion after 7 days on screen (the backend tests cover it), a screen reader, the Android app.
