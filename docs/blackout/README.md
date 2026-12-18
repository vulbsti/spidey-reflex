# Spider-Man • Blackout

Doctor Octopus is diverting Midtown’s electricity into a rift. The next surge will hit a hospital. In the 16-second opening, Miles and Gwen pick up the emergency call and split up. You have six minutes to reach the cutoff on Oscorp Tower while Green Goblin and Doctor Octopus try to stop you.

![The call on the rooftop](midtown.jpg)

[Green Goblin on his glider](portal.jpg) · [Doctor Octopus at the rift](octopus.jpg) · [Launch toward Oscorp](launch.jpg)

The following views use the game renderer with scripted inputs and the HUD hidden.

![Midtown at night](rooftop.jpg)
![Swinging between buildings](swing.jpg)

## Playing

Run `npm ci` and `npm run dev`, then open the printed localhost URL. The webcam requires localhost or HTTPS. Choose Miles Morales or Gwen Stacy. Select Story with Intro on to see the opening. Stay centered for calibration, with room for the camera to see an overhead reach. Forward travel is automatic. Use the yellow part of each cue to time a move.

| Motion | Keyboard | In the chase |
|---|---|---|
| Step to a side, return to the middle | A / D or arrows, one position per press | Dodge Goblin’s glider and the drone |
| Jump | Space / W / ↑ | Flip across a short drop or vault a low tentacle |
| Duck | S / ↓ | Slide under a high tentacle |
| Reach up with either hand | E | Catch a line for a long swing. Relax the arm after launch |

Use Q to switch heroes, P / Esc to pause, C to recalibrate and M for mute. Eight clean clears restore a heart. Miss a gap and the automatic recovery line costs a heart. The camera controller uses the original Pose Lite implementation with CPU delegate fallback. If the model cannot load, Turbo CV takes over and swings are automatic. Video is processed in the browser. Initial pose setup fetches the original model and runtime from Google and jsDelivr.

Story has a six-minute finish. Endless remixes the same choreography until you run out of hearts. Workout has a 10, 20 or 30 minute timer, lighter intervals and unlimited retries in place. The original runner with tracking diagnostics remains at /classic.html.

## Production checkpoint

The four multipart Blender models adapt the supplied references for Miles, Gwen, the hooded Green Goblin and the masked Superior Octopus. The game uses the same hero models in character selection, cutscenes and gameplay. Run Blender in a scratch directory with `blender -b --python /absolute/path/to/art/runners.py` to regenerate them. Copy miles.glb, gwen.glb, goblin.glb and octopus.glb to public/. Three.js assembles the local pivots, drives the joints and draws the world. The skyline and façade atlas are generated images. Three.js animates the glider and four segmented mechanical arms. [One arm sweeps across the route](arm.jpg) at the height of the required jump or duck. Nearby buildings, rooftop pieces, machinery and characters are geometry. The C++ movement curves and lateral response ship as public/flight.wasm. To rebuild with Zig 0.13, run `sh art/compile.sh` at the project root.

Run `npm test` and `npm run build`. Scripted movement covers successful completion, misses, delayed tracking, automatic swings, swapping and long sessions. The planned route uses the same modular architecture through six sections. It has a limited set of threats and a single primary rooftop path. Physical fatigue, perceived latency and frame rate on the intended webcam hardware still need hands-on testing. First check the timing of the first jump, duck and swing at 9, 11.5 and 19 seconds of gameplay. Record difficult gestures with the classic runner's diagnostic panel if needed.

## Audio

[Listen to 32 seconds of a scripted chase](chase-preview.mp3). The capture uses the browser score. Miles hits a glider at four seconds. Goblin gets a comeback on the next pass, then Gwen takes over and clips a glider of her own. This capture predates the current Miles voice.

The game ships with 47 locally played ElevenLabs recordings. The voices are Andray for Miles, Jessica for Gwen, Harry for Goblin and George for Octavius. **Read the [voice and tone guide](voice-guide.md) before writing or recording dialogue.** All lines have subtitles. They work without an account or runtime voice requests. The music and chase effects drop in volume during speech. In a clean run, listen for Octavius predicting your next move. Duck in time to get a comeback. Miss it and the active hero reacts to the hit. The next attempt rotates the lines.

To regenerate a line, run `art/voices.py` from a scratch directory containing a copy of `src/rush/lines.json` with the desired entries. Set `ELEVENLABS_API_KEY` in the process environment. The script only generates missing files in `vo/`. Match the new take to the shipped volume (about −20 LUFS and a −2 dB true peak ceiling), check the line against its caption window and copy it to `src/rush/vo/`. Keep credentials outside the repository.

### Suno prompts

Make four separate instrumentals. Start with **Pursuit** to find the hook. Use the same four notes (D, F, A, E) in all four cues. Keep the melody sparse in the center of the mix, where the voices sit. At 96 BPM a bar lasts 2.5 seconds, the spacing between most obstacles. Double-time hats supply the cardio pace. The game runs its own clock so timing a dodge to a drum hit is optional.

**Pursuit · Both Shoes On**

> Instrumental, 96 BPM, 4/4, D minor. Midnight rooftop chase over Manhattan. Start immediately with a dry chopped hip-hop break, a rubbery sliding sub and a four-note pizzicato hook, D F A E. A loose kick leans against crisp double-time hats. Answer the plucks with a live punk drummer, muted electric guitar and a sharp snare flam. Every eight bars let the bass fall away for a breath of wide airborne strings, then land hard on beat one. Mischievous and fast, like two friends trying to make each other laugh through sheer panic. Leave space for dialogue. Steady tempo, loopable downbeat, no fade, vocals, chants or sound effects.

**Intro · Emergency Channel**

> Instrumental 16-second opening score in D minor, 96 BPM. Start very close, a dusty electric piano tapping D F A E over distant tape flutter. At four seconds the last note bends flat, at seven seconds a bowed bass and metallic ticking creep in. Pull way back for a whispered plan on a rooftop. One sharp snare pickup and a rush of strings into silence at sixteen seconds. Suspense and teenage nerve. No vocals, speech or percussion wall.

**Oscorp · Last Minute**

> Instrumental, 96 BPM, 4/4, D minor. A sixty-second final ascent. Open right on the beat with the D F A E hook in low staccato strings, syncopated sub bass, double-time live punk drums and tight electronic breakbeats. First eight bars relentless, second eight bars add rising octave guitar answers, final eight bars open into big bright suspended brass chords. Stay in tempo with plenty of space for voices. Leave the final chord unresolved for the cutoff. No vocals, sirens, trailer booms or fade.

**Victory · Every Window**

> Instrumental five-second victory sting, two bars at 96 BPM. Play D F A E once on warm electric piano, resolve to F major with a muted trumpet and bright guitar harmonics. One soft kick like a heartbeat. Let the last chord ring, intimate and relieved, like a city block lighting up again. No voices or choir.

### Edit points

Treat Suno durations and pitches as targets. Check the actual tempo and cut at bar boundaries before importing. Use one file per cue in `src/rush/music/` and rebuild. WAV is a good choice for cutting precise loops. The built-in score remains available for omitted cues.

| File | Target length | Playback |
|---|---|---|
| `intro.wav` | 16 seconds | Story opening, stops on skip |
| `pursuit.wav` | 60 bars, 150 seconds | Loops twice in Story before the last minute, also loops in Workout and Endless |
| `oscorp.wav` | 24 bars, 60 seconds | Story only, from 5:00 to the rooftop cutoff. If omitted, Pursuit continues |
| `victory.wav` | 2 bars, 5 seconds | Plays once under the closing exchange |
