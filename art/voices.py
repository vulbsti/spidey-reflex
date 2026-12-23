"""Record selected Blackout cues with Eleven v4. Never overwrite an existing take."""
import argparse
import json
import os
from pathlib import Path
import re
import urllib.error
import urllib.request

VOICES = {
    'Miles': 'FsK9b8Cv2pGkFUtfpOyM',
    'Gwen': 'cgSgspJ2msm6clMCkdW9',
    'Goblin': 'SOYHLrjzK2X1ezoPC6cr',
    'Octavius': 'JBFqnCBsd6RMkjVDRZzb',
}


def script():
    cues = {}
    for row in Path(__file__).with_name('takes.txt').read_text().splitlines():
        if not row or row.startswith('#'):
            continue
        key, actor, prompt = row.split(' ', 2)
        if key in cues or actor not in VOICES:
            raise ValueError(row)
        cues[key] = (actor, prompt)
    return cues


def captions(cues):
    return {key: [actor, re.sub(r'\[[^\]]+\]\s*', '', prompt)]
            for key, (actor, prompt) in cues.items()}


def generate(actor, prompt):
    key = os.environ.get('ELEVENLABS_API_KEY') or os.environ['ELEVEN_LABS']
    req = urllib.request.Request(
        'https://api.elevenlabs.io/v1/text-to-speech/' + VOICES[actor],
        headers={'xi-api-key': key, 'Content-Type': 'application/json'},
        data=json.dumps({'model_id': 'eleven_v4', 'text': prompt}).encode())
    try:
        with urllib.request.urlopen(req, timeout=90) as result:
            if result.headers.get_content_type() != 'audio/mpeg':
                raise SystemExit('Expected MP3')
            return result.read(), result.headers.get('character-cost', '?')
    except urllib.error.HTTPError as error:
        raise SystemExit(f'Eleven v4 failed (HTTP {error.code})') from None


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=Path('takes'))
    parser.add_argument('--captions', action='store_true')
    parser.add_argument('ids', nargs='*')
    args = parser.parse_args()
    cues = script()
    if args.captions:
        print(json.dumps(captions(cues), ensure_ascii=False, indent=2))
    elif not args.ids:
        parser.error('Choose at least one cue ID')
    else:
        args.out.mkdir(exist_ok=True)
        for name in args.ids:
            if name not in cues:
                parser.error('Unknown cue ' + name)
            path = args.out / (name + '.mp3')
            if not path.exists():
                audio, cost = generate(*cues[name])
                path.write_bytes(audio)
                print(name, cost, flush=True)
