# Voice and tone guide

Read this before writing, changing or recording any dialogue in Blackout.

## Cast

| Character | ElevenLabs voice | Voice ID | Model |
|---|---|---|---|
| **Miles** | **Andray** (shared voice library) | `FsK9b8Cv2pGkFUtfpOyM` | `eleven_v3`, stability 0.0, similarity 0.75 |
| Gwen | Jessica | `cgSgspJ2msm6clMCkdW9` | `eleven_multilingual_v2` |
| Goblin | Harry | `SOYHLrjzK2X1ezoPC6cr` | `eleven_multilingual_v2` |
| Octavius | George | `JBFqnCBsd6RMkjVDRZzb` | `eleven_multilingual_v2` |

The owner chose Andray for Miles after rejecting two generated voices: good tone, but a voice that sounded like generic AI. Don't recast Miles without asking.

Never clone or imitate an actor who has played these characters, and don't use their audio as a reference. Use original or properly shared voices only. The tone comes from the writing and the direction below.

## How Miles sounds

Funny because he is nervous, not because he is cool. The joke slips out while he is still dealing with the problem.

- **Sarcasm is dry and quick.** He throws the line away and never waits for a laugh.
- **The energy swings.** Panic, joke, real excitement, then suddenly quiet.
- **He is the target as often as the villain.** He covers for mistakes badly.
- **He drops the jokes when people are in danger.** The hospital, the blackout and the ending are sincere.
- **With Gwen he is warm and a bit of a show-off.** With villains he is cheeky, never cruel.

| Moment | Direction | Example from the game |
|---|---|---|
| Taking a hit | Pain first, then sarcasm | "Ow! Do you even have a license?" |
| Missing a jump or web | Baffled or mock hurt | "That was my emotional support web." |
| Recovering | Embarrassed, rushed | "Totally meant to do that. The first time." |
| Big swing | Pure joy, no irony | "Woo! I can see my school from here!" |
| Taunting a villain | Gleeful | "You forgot to carry the one!" |
| Story stakes | Urgent, no joke | "Broadway’s gone dark. We’re running out of time." |
| Ending | Out of breath, soft | "The rift’s closed. Gwen, can you see the hospital?" |

## Writing lines

1. **One idea, about 4 to 9 words.** The player is mid-jump.
2. **React to what just happened:** this roof, this claw, this paint. A line that fits any superhero game is too generic.
3. **Write speech, not prose.** Fragments and contractions. Two short sentences beat one tidy one.
4. **Put the funny word last.** "Cool. Now I taste purple."
5. **Avoid the AI sound:** polished one-liners, setups that explain the joke, "Looks like...", "Time to...", "Let's do this", and stacks of slang. One "man" is enough.
6. **Write original lines.** No quotes or catchphrases from the films, games or comics.

The others need contrast. Gwen is drier and calmer, and understates things. Goblin is loud and enjoys himself. Octavius is precise and condescending, and never jokes on purpose.

## Directing Andray

Directions are `eleven_v3` audio tags in square brackets. They live in `DELIVERY` in [`art/voices.py`](../../art/voices.py), never in `lines.json`, whose text is shown as subtitles. The words in both places must match.

- Use one tag of one or two ideas: `[rushed, sarcastic]`, `[mock hurt]`, `[dazed, deadpan]`. Add a second tag only where the emotion turns.
- v3 pauses a lot. `rushed` or `rapid-fire` shortens a line. `[nervous laugh]`, `[muttering]` and `[sighs]` can add a second or more, so avoid them in gameplay lines.
- Stability 0.0 is the most expressive setting and varies between takes. Record at least three and choose by ear.

## Adding or changing a line

1. Edit `src/rush/lines.json`. For Miles, add the same words with a tag to `DELIVERY`.
2. Generate takes with `art/voices.py` ([steps](README.md#audio)). Keep the API key outside the repository.
3. Trim the silence at both ends and shorten long gaps. If the line is still too long, retake it or cut words. Keep any speed-up below about 1.1×.
4. Check the length of the finished clip:

   | Line | Maximum |
   |---|---|
   | Gameplay | 2.75 s, the minimum gap between lines |
   | `screen` | 2.2 s |
   | `grid` | 2.45 s |
   | `mission` | 2.85 s |
   | `win` | 3.4 s |

5. Export mono 44.1 kHz MP3 at about −20 LUFS (the average of the shipped cast) with peaks below −2 dBTP, to `src/rush/vo/<id>.mp3`.
6. Listen to it over the music, then run `npm test`.
