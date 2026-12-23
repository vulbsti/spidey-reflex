"""Trim and level a directory of selected v4 MP3 takes, then export captions and cue lengths."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import subprocess
import sys
from voices import captions, script


def master(item):
    name, source, dest = item
    ff = ['ffmpeg', '-hide_banner', '-nostdin', '-i', str(source)]
    norm = 'loudnorm=I=-20:TP=-2.5:LRA=11'
    report = subprocess.run(ff + ['-af', 'silencedetect=n=-43dB:d=0.04,' + norm +
                                    ':print_format=json', '-f', 'null', '-'],
                            capture_output=True, text=True, check=True).stderr
    stats = json.loads(report[report.rindex('{'):])
    duration = length(source)
    start = 0
    stop = ''
    for a, b in re.findall(r'silence_start: ([\d.]+).*?silence_end: ([\d.]+)', report, re.S):
        if float(a) < 0.015:
            start = max(0, float(b) - 0.035)
        # The last silence has a corresponding end at the decoded sample count.
        if abs(float(b) - duration) < 0.025:
            stop = f':end={float(a) + 0.045}'
    for key in ['I', 'TP', 'LRA', 'thresh']:
        norm += f':measured_{key}=' + stats['input_' + key.lower()]
    norm += ':linear=true:offset=' + stats['target_offset']
    filters = f'atrim=start={start}{stop},asetpts=PTS-STARTPTS,{norm}'
    subprocess.run(ff + ['-loglevel', 'error', '-af', filters, '-ar', '44100', '-ac', '1',
                         '-b:a', '128k', '-y', str(dest)], check=True)
    return name, round(length(dest), 3)


def length(path):
    pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 's16le',
                                   '-ar', '44100', '-ac', '1', '-'])
    return len(pcm) / 88200


if __name__ == '__main__':
    raw, output = map(Path, sys.argv[1:])
    dest = output / 'vo'
    dest.mkdir(exist_ok=True, parents=True)
    cues = script()
    jobs = [(key, raw / (key + '.mp3'), dest / (key + '.mp3')) for key in cues]
    for _, path, _ in jobs:
        if not path.exists():
            raise SystemExit(f'Missing take {path}')
    with ThreadPoolExecutor(4) as pool:
        durations = dict(pool.map(master, jobs))
    for filename, data in [('lines', captions(cues)), ('durations', durations)]:
        rows = (f'  "{k}": ' + json.dumps(v, ensure_ascii=False) for k, v in data.items())
        (output / (filename + '.json')).write_text('{\n' + ',\n'.join(rows) + '\n}\n')
