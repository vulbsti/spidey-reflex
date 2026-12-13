"""Generate only missing dialogue takes. Run beside lines.json with ELEVENLABS_API_KEY set."""
import json
import os
from pathlib import Path
import urllib.error
import urllib.request

VOICES = {
    'Miles': 'TX3LPaxmHKxFdv7VOQHJ',
    'Gwen': 'cgSgspJ2msm6clMCkdW9',
    'Goblin': 'SOYHLrjzK2X1ezoPC6cr',
    'Octavius': 'JBFqnCBsd6RMkjVDRZzb',
}

def generate(speaker, text):
    settings = {
        'stability': 0.52 if speaker == 'Octavius' else 0.38,
        'similarity_boost': 0.75,
        'speed': 1.02 if speaker in ('Goblin', 'Octavius') else 1.10,
    }
    request = urllib.request.Request(
        'https://api.elevenlabs.io/v1/text-to-speech/' + VOICES[speaker],
        headers={'xi-api-key': os.environ['ELEVENLABS_API_KEY'], 'Content-Type': 'application/json'},
        data=json.dumps({'text': text, 'model_id': 'eleven_multilingual_v2',
                         'voice_settings': settings}).encode(),
    )
    try:
        with urllib.request.urlopen(request, timeout=35) as response:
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
            path.write_bytes(generate(speaker, text))
            print(name, path.stat().st_size, flush=True)
