"""Generate only missing dialogue takes. Run beside lines.json with ELEVENLABS_API_KEY set."""
import json
import os
from pathlib import Path
import urllib.error
import urllib.request

# Casting and tone rules: docs/blackout/voice-guide.md
VOICES = {
    'Miles': 'FsK9b8Cv2pGkFUtfpOyM',  # Andray, shared voice library
    'Gwen': 'cgSgspJ2msm6clMCkdW9',
    'Goblin': 'SOYHLrjzK2X1ezoPC6cr',
    'Octavius': 'JBFqnCBsd6RMkjVDRZzb',
}

# Acting notes for Miles (eleven_v3 audio tags). The words must match lines.json, which supplies the subtitles.
DELIVERY = {
    'screen': '[worried] Gwen? Midtown just went dark.',
    'grid': "[alarmed] Goblin! He's covering for Octavius.",
    'mission': "[determined] Oscorp Tower. There's a cutoff on the roof.",
    'mGlider': '[pained] Ow! [sarcastic] Do you even have a license?',
    'mGlider2': '[dazed, deadpan] Cool. Now I taste purple.',
    'mArm': '[rushed, sarcastic] I said I could use a hand. One!',
    'mArm2': '[baffled] Okay. Who high-fives with a claw?',
    'mGap': '[out of breath, baffled] Did that roof just quit?',
    'mGap2': '[strained] I’m good! [deadpan] The sidewalk blinked first.',
    'mWeb': '[sarcastic] Oh, NOW the web comes out.',
    'mWeb2': '[mock hurt] That was my emotional support web.',
    'mSave': '[rushed, embarrassed] Totally meant to do that. The first time.',
    'mSwing': '[thrilled, shouting] Woo! I can see my school from here!',
    'mClean': '[proud, playful] Hey, Gwen. Still got both shoes!',
    'mReply': '[teasing] A lot of pink. Very fast pink.',
    'mMath': '[gleeful, taunting] You forgot to carry the one!',
    'mEngine': '[annoyed, joking] Man, get that thing a muffler.',
    'crane': '[rapid-fire, shouting] Ock just tore a crane clean off its hinges!',
    'broadway': '[rushed, urgent] Broadway’s gone dark. We’re running out of time.',
    'win': '[out of breath, softly] The rift’s closed. Gwen, can you see the hospital?',
}


def request_body(name, speaker, text):
    if speaker == 'Miles':
        return {
            'text': DELIVERY.get(name, text),
            'model_id': 'eleven_v3',
            'voice_settings': {'stability': 0.0, 'similarity_boost': 0.75},
        }
    return {
        'text': text,
        'model_id': 'eleven_multilingual_v2',
        'voice_settings': {
            'stability': 0.52 if speaker == 'Octavius' else 0.38,
            'similarity_boost': 0.75,
            'speed': 1.02 if speaker in ('Goblin', 'Octavius') else 1.10,
        },
    }


def generate(name, speaker, text):
    request = urllib.request.Request(
        'https://api.elevenlabs.io/v1/text-to-speech/' + VOICES[speaker],
        headers={'xi-api-key': os.environ['ELEVENLABS_API_KEY'], 'Content-Type': 'application/json'},
        data=json.dumps(request_body(name, speaker, text)).encode(),
    )
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            if response.headers.get_content_type() != 'audio/mpeg':
                raise SystemExit('Expected MP3 audio')
            return response.read()
    except urllib.error.HTTPError as error:
        raise SystemExit(f'Voice request failed (HTTP {error.code})') from None


if __name__ == '__main__':
    output = Path('vo')
    output.mkdir(exist_ok=True)
    for name, (speaker, text) in json.loads(Path('lines.json').read_text()).items():
        path = output / (name + '.mp3')
        if not path.exists():
            path.write_bytes(generate(name, speaker, text))
            print(name, path.stat().st_size, flush=True)
