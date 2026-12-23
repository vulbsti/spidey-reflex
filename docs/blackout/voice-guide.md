# Blackout voice and tone guide

[Listen to the revised Cardio takes over Neightwatcher](v4-preview.mp3) · Passing at 0:01, short reactions from 0:05, the chase exchange at 0:19 and a swing at 0:24.

## Cast and direction

The cast uses Eleven v4 (`eleven_v4`) throughout. Keep the selected original or shared library voices. Never clone a performer or use an actor's audio as a reference. Keep Andray unless the owner asks for a change.

| Role | Voice | Direction |
|---|---|---|
| Miles | Andray | Tries to impress Gwen. Let his words get faster when he scrambles to explain a mistake. Play outrage over a scuffed suit with crisp consonants. A great swing gets pure joy. |
| Gwen | Jessica | A drummer who can keep time under pressure. Let her start the joke, get excited, or almost laugh at what she’s about to say. When she worries about Miles, keep her voice direct and clear. |
| Goblin | Harry | Enjoys the chase. Tease the player from the glider. |
| Octavius | George | Speaks with absolute certainty. Leave the joke to the runner who proves him wrong. |

Write original, short reactions to something the player just did. One image per line. Use a detail from their lives when it helps a joke land. Keep the hospital and the last stretch sincere. For a two-person exchange, decide what the second person heard that made them answer. For example, Miles hears an invitation to join the band. Gwen needs help moving the kit.

Start on the words. Keep a supported speaking voice and a short, decisive ending. Avoid pain, exertion, sigh, whisper and breath cues. Skip prolonged opening vowels and isolated grunts. The hit sound already carries the impact. In a double punch, the comedy comes from how quickly Gwen goes from approving the kick to criticizing the snare.

## Recording

[The cue sheet](../../art/takes.txt) contains one ID, speaker and directed prompt per row. Put short delivery cues in brackets. A second cue can mark a turn from fear to relief. The caption exporter removes those cues. [The generator](../../art/voices.py) holds the four voice IDs and requests the full v4 model. Playback uses bundled MP3s.

From the checkout root, with Python 3 and FFmpeg installed, use a private scratch directory for takes. Supply the key through ELEVENLABS_API_KEY or ELEVEN_LABS in the recording process only. The captions command is offline. The second command spends credits for missing takes only.

```sh
python3 art/voices.py --captions
python3 art/voices.py --out /tmp/blackout-take-a band1 band2 band3
```

Use separate output directories to try alternate reads. Compare the whole exchange over the music. Keep a copy of the selected prompt in the cue sheet. Keep raw takes outside the checkout. A new request can sound different even with identical input.

To export a full selected set, put one raw MP3 per cue in the input directory. The following command writes to a scratch directory for review.

```sh
python3 art/master.py /tmp/blackout-selected /tmp/blackout-export
```

The export trims edge silence, targets −20 LUFS with a −2.5 dB true peak ceiling before encoding, and measures decoded lengths. Copy the selected files from vo/ and their corresponding entries in lines.json and durations.json into src/rush/. Keep these three in sync. If replacing a single take, use the master function in art/master.py on just that file and update its duration and caption. Run npm test and npm run build.

## Timing and memory

The dispatcher uses the game clock and measured clip lengths. Quick replies have a 150 ms gap, and the last word in the headline joke gets 320 ms. The hero’s comeback waits for a successful clear. A hit cancels the pending exchange. The scheduler waits up to one extra second for late playback.

History lasts for the open page. Only dispatched lines count. An eight-line minimum also applies across immediate retries. Story additionally retires used lines for the rest of that run. A follow-up is eligible 45 seconds after the setup’s final line finishes in the same run. A missing setup, automatic punch or interrupted combo should never trigger its payoff. Silence is fine.

Keep the six opening clips and their gaps inside 16 seconds. Check that captions are legible during the next movement prompt and that the music leaves room for the last quiet answer.

Workout refills hearts, so it skips the last-life conversation and the shouted gap exchange. An obstacle can trigger a spoken miss reaction at most every 12 seconds in Workout. Hit effects and movement cues still play immediately.
