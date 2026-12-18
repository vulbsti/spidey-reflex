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
| Step to a side, return to the middle | A / D or arrows, one position per press | Step toward the cyan arrow and hold that lane until you pass. Amber rails also allow a jump. Red beams with a rider require a dodge |
| Punch with either hand | F | Punch once per glowing ring. In Cardio, the number shows the current hit and the size of the set, such as **Punch 2/3**. Pull back between punches |
| Jump | Space / W / ↑ | Clear a gap, a low tentacle or an amber rail |
| Duck | S / ↓ | Slide under a high tentacle |
| Reach up with either hand | E | Catch a line for a long swing. Relax the arm after launch |

Use Q to switch heroes, P / Esc to pause, C to recalibrate and M for mute. Eight clean clears restore a heart. Miss a gap and the automatic recovery line costs a heart. The camera controller uses the original Pose Lite implementation with CPU delegate fallback. If the model cannot load, Turbo CV takes over. Its **Auto arms** mode handles both punches and swings without adding them to your movement counts. Video is processed in the browser. Initial pose setup fetches the original model and runtime from Google and jsDelivr.

### Pace

**Story** has 128 encounters in six minutes. The opening minute keeps the original 20 contact times and uses eight jumps, four punches, four lane obstacles, two ducks and two swings. Across the mission there are 45 required jumps, 32 punches, 24 lane obstacles, 13 ducks and 14 swings. Glass Canyon gives you longer stretches in the air. The first pair of drones arrives on the Express at 3:14.375 and 3:15.625. A second jab needs a fresh motion, with either hand.

**Endless** shuffles the route after the opening minute. **Workout** runs for 10, 20 or 30 minutes with unlimited lives. **Steady** uses lighter sections throughout with fewer jumps and single drones. The original runner and its camera diagnostics remain at `/classic.html`.

**Workout → Cardio** cycles through 30 seconds of Cardio, 30 seconds of Push and 30 seconds of active Recovery. Each half-minute has one set of two or three punches. The first minute has 11 required jumps, eight ducks, four lane obstacles, one swing and five punches. Later sequences vary. In a typical ten-minute session, expect about 109 required jumps, 72 ducks, 40 lane obstacles, 44 punches and 13 swings. Your best score for the new Cardio route is tracked separately. Earlier scores stay on the device.

Most contacts are 1.875 or 2.5 seconds apart. A duck before a jump always leaves 2.5 seconds to stand up. Punches within a set are 1.25 seconds apart, with at least 1.875 seconds to reset after the last hit. A swing leaves five seconds until the next contact. Choosing to jump a rail keeps you in your lane. The next opening adjusts to stay one step away before it comes into view.

### Check the timing

In **Workout → Cardio**, the first gap arrives at 2.5 seconds, the high arm at 4.375 and the first two drones at 6.25 and 7.5. For the amber rail at 10 seconds, step left or jump. The rider at 15.625 requires a dodge. If you jumped the rail, step right. If you stepped left, return to center. The first triple arrives at 45.625, 46.875 and 48.125 seconds. Each punch needs a fresh strike. After a miss, the next drone still follows the count.

In **Story** with the intro off, the first jump is at 9 seconds, the first punch at 11.5, the low arm at 14, the duck at 16.5 and the swing at 19. Compare the two jumps at 37.5 and 40 seconds.

These times mark contact. **Move when the cue turns yellow**, 900 ms before a gap, low arm or duck, 750 ms before a punch, 1,150 ms before a lane obstacle (including a rail jump) and 1,250 ms before a swing. A jump up to 100 ms before yellow still counts. A takeoff during the last 140 ms of an earlier landing can be queued for the next obstacle.

Pause after a few encounters or finish a run, then choose **Save timing report**. The JSON stays on your device and contains the last 1,024 judged encounters. It has no video or pose coordinates.

| Field | How to read it |
|---|---|
| `targetSec` | Scheduled contact in seconds of game time |
| `gate`, `inputKind` | A lane obstacle is a `rail` or a `rider`. The first matching input can show `jump` or `lane` on a rail |
| `combo.hit`, `combo.size` | Position in a set of punches and total drones in the set |
| `cueMs`, `yellowMs` | First displayed cue and yellow prompt, relative to contact. Negative means early |
| `intentMs`, `inputMs` | First matching movement signal and first matching recognized action, also relative to contact |
| `sampleToHandlerMs` | Time from the webcam frame callback timestamp to handling the action. This excludes camera capture and display delay |
| `acceptedMs`, `judgedMs` | When the game accepted the move and when it checked the result, relative to contact |
| `result` | `clear`, `miss`, `motion-assist` for a fresh movement already underway at contact, or `auto` for Turbo CV |

A missing timestamp means the corresponding event wasn't observed. For example, staying in the correct lane can clear a gate without a new input. An early input followed by a miss can indicate a timing-window problem. The first movement signal only approximates when a person began moving.

## Production checkpoint

The four multipart Blender models adapt the supplied references for Miles, Gwen, the hooded Green Goblin and the masked Superior Octopus. The game uses the same hero models in character selection, cutscenes and gameplay. Run Blender in a scratch directory with `blender -b --python /absolute/path/to/art/runners.py` to regenerate them. Copy miles.glb, gwen.glb, goblin.glb and octopus.glb to public/. Three.js assembles the local pivots, drives the joints and draws the world. The skyline and façade atlas are generated images. Three.js animates the glider and four segmented mechanical arms. [One arm sweeps across the route](arm.jpg) at the height of the required jump or duck. Nearby buildings, rooftop pieces, machinery and characters are geometry. The C++ movement curves and lateral response ship as public/flight.wasm. To rebuild with Zig 0.13, run `sh art/compile.sh` at the project root.

Run `npm test` and `npm run build`. The tests replay Story and both Cardio rail choices through the gesture engine using synthetic body samples at 15, 24, 30 and 60 frames per second, with 50 or 100 ms of simulated delay and three response times. Physical fatigue, tracking in an actual room and perceived lag still need hands-on testing.

## Audio

**Neightwatcher** supplies the opening, chase and victory. The drums and bass drop back during a swing and return when you land. In the final minute, the track cuts to a guitar break and builds to the last drum fill. Gameplay runs on its own clock so a player can still clear every obstacle with sound off. See the [music build notes](../../src/rush/music/README.md) for the source arrangement and optional custom cues.

[Earlier scripted chase sample](chase-preview.mp3) · This predates the current Miles voice, route and music.

The game ships with 47 locally played ElevenLabs recordings. The voices are Andray for Miles, Jessica for Gwen, Harry for Goblin and George for Octavius. **Read the [voice and tone guide](voice-guide.md) before writing or recording dialogue.** All lines have subtitles. They work without an account or runtime voice requests. The music and chase effects drop in volume during speech. In a clean run, listen for Octavius predicting your next move. Clear his low arm to get a comeback. Miss it and the active hero reacts to the hit. The next attempt rotates the lines.

To regenerate a line, run `art/voices.py` from a scratch directory containing a copy of `src/rush/lines.json` with the desired entries. Set `ELEVENLABS_API_KEY` in the process environment. The script only generates missing files in `vo/`. Match the new take to the shipped volume (about −20 LUFS and a −2 dB true peak ceiling), check the line against its caption window and copy it to `src/rush/vo/`. Keep credentials outside the repository.

### Suno prompts

These were the original briefs for optional replacement cues. The shipped game uses the stem arrangement above.

Make four separate instrumentals. Start with **Pursuit** to find the hook. Use the same four notes (D, F, A, E) in all four cues. Keep the melody sparse in the center of the mix, where the voices sit. At 96 BPM a bar lasts 2.5 seconds, the spacing between most obstacles. Double-time hats supply the cardio pace. The game runs its own clock so timing a dodge to a drum hit is optional.

**Pursuit · Both Shoes On**

> Instrumental, 96 BPM, 4/4, D minor. Midnight rooftop chase over Manhattan. Start immediately with a dry chopped hip-hop break, a rubbery sliding sub and a four-note pizzicato hook, D F A E. A loose kick leans against crisp double-time hats. Answer the plucks with a live punk drummer, muted electric guitar and a sharp snare flam. Every eight bars let the bass fall away for a breath of wide airborne strings, then land hard on beat one. Mischievous and fast, like two friends trying to make each other laugh through sheer panic. Leave space for dialogue. Steady tempo, loopable downbeat, no fade, vocals, chants or sound effects.

**Intro · Emergency Channel**

> Instrumental 16-second opening score in D minor, 96 BPM. Start very close, a dusty electric piano tapping D F A E over distant tape flutter. At four seconds the last note bends flat, at seven seconds a bowed bass and metallic ticking creep in. Pull way back for a whispered plan on a rooftop. One sharp snare pickup and a rush of strings into silence at sixteen seconds. Suspense and teenage nerve. No vocals, speech or percussion wall.

**Oscorp · Last Minute**

> Instrumental, 96 BPM, 4/4, D minor. A sixty-second final ascent. Open right on the beat with the D F A E hook in low staccato strings, syncopated sub bass, double-time live punk drums and tight electronic breakbeats. First eight bars relentless, second eight bars add rising octave guitar answers, final eight bars open into big bright suspended brass chords. Stay in tempo with plenty of space for voices. Leave the final chord unresolved for the cutoff. No vocals, sirens, trailer booms or fade.

**Victory · Every Window**

> Instrumental five-second victory sting, two bars at 96 BPM. Play D F A E once on warm electric piano, resolve to F major with a muted trumpet and bright guitar harmonics. One soft kick like a heartbeat. Let the last chord ring, intimate and relieved, like a city block lighting up again. No voices or choir.

### Optional replacement cues

Treat Suno durations and pitches as targets. Check the actual tempo and cut at bar boundaries before importing. Use one file per cue in `src/rush/music/` and rebuild. WAV is a good choice for cutting precise loops. The built-in score remains available for omitted cues.

| File | Target length | Playback |
|---|---|---|
| `intro.wav` | 16 seconds | Story opening, stops on skip |
| `pursuit.wav` | 60 bars, 150 seconds | Loops twice in Story before the last minute, also loops in Workout and Endless |
| `oscorp.wav` | 24 bars, 60 seconds | Story only, from 5:00 to the rooftop cutoff. If omitted, a custom Pursuit continues |
| `victory.wav` | 2 bars, 5 seconds | Plays once under the closing exchange |
