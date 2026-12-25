# W37 to W39: FEMME AI (chat, voice, chat history and memory)

Designed, built and wired 2026-12-25 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No migration.

The FEMME AI tab now opens from every screen.

## Built
- **37 Chat** (`components/Talk.jsx`, `lib/talk.js` with tests, `app/talk.css`): questions that fit her, answers from her records in plain words with their dates, links to the screen that holds the rest, "Where this came from", read aloud, and whether it helped. What she tells it becomes an entry she can change, save or refuse. Entries that need reading first, and changes, take a second yes. Entries left over from earlier wait for her in the next chat.
- **38 Voice** (`components/TalkVoice.jsx`): permission, listening (the petals follow the loudness), the words that were heard with numbers and dates marked, then send or say again. The recording is deleted after it is read. The website uses only voices on her own device to read aloud.
- **39 Chats and memory** (`components/TalkPast.jsx`): open or delete a chat, how long chats are kept (a shorter time asks first), what FEMME AI remembers, the kinds of records it may read, and switching it off.
- The Android app now asks for the microphone, only when she speaks, and waits up to 90 seconds for an answer.

## Honest states
- No language model: it says so once in a chat and shows her records. A written answer that fails the safety check: it says that too.
- No speech engine, a refused microphone, no connection, the question limit, no permission: each has its own words and a way on.

## Backend changes
- `GET /ai/voice/status` says whether voice can be used here.
- Records named by her question come right after what describes her, at most 12, so a question about headaches brings her headaches. Without a model, the same records are shown first, and a medicine before its doses.
- More everyday words lead to the right kind of record ("sleeping", "eaten", "drunk", "hot flashes", "skin").
- Claude models that think before they answer get 4,000 more tokens for it, counted by the spending cap. Before this, an answer could have been cut off and then refused.
- Each time, the full offline AI evaluation passed before `eval/ai-safety/baseline.json` was updated with the project's own command.

## Checked
- Website, live as Asha at 390 and 1280 wide, light and dark: questions, logging a headache by chat with a follow-up question, changing and saving it, reading back the chat, deleting one, memory with undo, a health detail refused by memory, switching FEMME AI off and on, a lost connection and Try again.
- Voice with a spoken test sentence through the local speech model: heard correctly, 500 marked for checking.
- 53 questions as the five women, to find wording that was not plain.
- `lib` tests: 300 passed. Backend AI unit tests: 747 passed. AI and voice end-to-end tests: 336 passed, 1 skipped.

## Not checked, or known
- **No answer written by a real Claude model has been seen**, as no key was used. With the local model `gemma4:12b`, all eight answers tried on the screen were refused by the safety check (wrong form, a number not in her records, unsupported words), so she saw her records. The look of a written answer and of urgent guidance was checked with made-up replies.
- A real microphone (the listening screen was opened with a pretend one), the Android app, and a screen reader.
- While an entry waits for a day, "I slept 7 hours last night" is taken as the day of that entry, not as a new one. One sentence with a symptom and a dose prepares only the symptom.
- The urgent-symptom check on her words has no approved rules in the demonstration, so it reports that it could not run.
- **Found in older code, not changed, needs the owner's decision:** `linkFacts` finds a record by its id, but a timeline summary line (`timelineFacts`) carries the id of the newest record it counts. When that newest record is a medicine, its dose is linked to the summary line instead. A language model would read a wrong link; the screens do not show it. `test/ai-orchestrator.e2e-spec.ts` ("links a dose to its medicine") fails for this reason between midnight and 5:30 in India, and passes at other times.
- Whole test suites, 2026-12-26: unit 3,667 passed; end-to-end 3,169 passed and 3 failed (the one above, and the 2 in `security-probes` that wait for the owner).
