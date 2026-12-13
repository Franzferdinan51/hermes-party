"""Rebuild the game-ready SFX bank and manifest (Python 3 + NumPy).

Run `python3 tools/audio/build_sfx.py` after any legacy write_manifest.py run.
The seed commit is the lossless backup for the capture hashes in assets/sfx/*json.
Read it, never our processed outputs: rebuilding must not apply a second envelope.
Add --board-edits to regenerate the local MPDS music alternatives in tracks.json
(also requires ffmpeg and soundfile, like build_bgm.py).
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BANK = ROOT / 'assets/sfx'
MANIFEST = ROOT / 'assets/audio-manifest.json'
PROVENANCE = ROOT / 'assets/bgm/PROVENANCE.json'
SEED = 'e2ebd0584f0decbce44924fb8981a094a18b75b3'
SR = 32000

# A level for each role, not just each file. Leave room for simultaneous players.
# Reference: loudest 100 ms at -16 dB, with a little more space for frequent cues.
SLOTS = {
    'menu_move': ('mpds-item-focus', .88),
    'menu_ok': ('mpds-item-confirm', .72),
    'menu_back': ('sfx-menu-back', .39),
    'dialog_ok': ('mpds-menu', .57),
    'dice_spin': ('mpds-dice-spin', .35),
    'dice_hit': ('mpds-die-hit', .39),
    'step': ('mpds-board-step', 1.0),
    'coin_one': ('mpds-coin-contact', .40),
    'coin_gain': ('mpds-coin-blue', .33),
    'coin_big': ('mpds-coin', .37),
    'coin_lose': ('sfx-coin-lose', .29),
    'star': ('sfx-bonus', .56),
    'roulette': ('mpds-roulette', .58),
    'turn_banner': ('mpds-turn-banner', .50),
    'item': ('mpds-item-confirm', .72),
    'start': ('mpds-native-start', .41),
    'finish': ('mpds-native-finish', .41),
    'whoosh': ('sfx-whoosh', .39),
    'throw': ('sfx-throw', .32),
    'power_shot': ('sfx-power-shot', .52),
    'hit': ('sfx-hit', .60),
    'wrong': ('sfx-wrong', .52),
    'jump': ('sfx-jump', .36),
    'bonus': ('sfx-bonus', .56),
    'tick': ('sfx-tick', .39),
}


def save(stem, rate, x):
    pcm = np.rint(x * 32768).astype('<i2')
    with wave.open(str(BANK / (stem + '.wav')), 'wb') as out:
        out.setparams((pcm.shape[1], 2, rate, len(pcm), 'NONE', 'not compressed'))
        out.writeframes(pcm.tobytes())


def rise(u):
    """Half cosine, flat at both ends."""
    return .5 - .5 * np.cos(np.pi * np.clip(u, 0., 1.))


def captures():
    releases = {'coin-contact': 48, 'roulette': 56, 'item-focus': 20, 'finish': 24, 'dice-spin': 60, 'start': 30}
    for name, ms in releases.items():
        stem = 'mpds-' + name
        data = subprocess.check_output(['git', 'show', f'{SEED}:assets/sfx/{stem}.wav'], cwd=ROOT)
        with wave.open(io.BytesIO(data)) as src:
            rate, channels = src.getframerate(), src.getnchannels()
            raw = src.readframes(src.getnframes())
        x = np.frombuffer(raw, '<i2').reshape(-1, channels) / 32768.
        release = round(rate * ms / 1000)
        if name == 'dice-spin':
            # Seven revolutions apart, these 35 ms windows correlate at > .999.
            # Blend in phase (not equal power) to avoid a +3 dB bump. Include
            # matching guard samples for resampling on either side of the wrap.
            start, end = 8200, 8200 + 56286
            overlap, guard = round(rate * .035), round(rate * .002)
            mix = rise(np.linspace(0, 1, overlap - guard))[:, None]
            x[end-overlap:end-guard] += mix * (x[start-overlap:start-guard] - x[end-overlap:end-guard])
            # Only non-looping playback reaches this continuation and fades out.
            x = np.concatenate((x[:end-guard], x[start-guard:start+guard+release]))
            loop = {'loopStart': start / rate, 'loopEnd': end / rate}
        attack = round(rate * .0025)
        x[:attack] *= rise(np.linspace(0, 1, attack))[:, None]
        x[-release:] *= rise(np.linspace(1, 0, release))[:, None]
        if name == 'start':  # Unused 40 ms legacy excerpt, cut at full volume in the seed.
            x[-release:] *= rise(np.linspace(1, 0, release))[:, None] ** 2
        save(stem, rate, x)
    return loop


# Dedicated game cues are edits of actual MPDS audio, not new oscillators. Keep
# runtime URLs, durations and the star/bonus alias stable for local and LAN play.
# Source basename, source cut [ms), output ms, fades ms, reverse, speed falloff.
# These are repurposed samples, not claims about the original in-game triggers.
EDITS = {
    'menu-back':  ('menu',         0,  56, 140,  3,  62, True,  0),
    'coin-lose':  ('coin-blue',    0, 149, 260,  4, 115, True,  .74),
    'whoosh':     ('x-whoosh',    43,  88, 280, 84, 128, False, .55),
    'throw':      ('item-focus',   0,  30, 130, 23,  60, False, .55),
    'power-shot': ('die-hit',    238, 406, 240,  2,  75, False, 0),
    'hit':        ('board-step',   0,  35, 150,  2,  48, False, 0),
    'wrong':      ('item-confirm', 0,  66, 220,  4,  75, False, 0),
    'jump':       ('die-hit',     72, 148, 130,  3,  51, False, 0),
    'bonus':      ('finish',       0, 355, 360,  2,  86, False, 0),
    'tick':       ('roulette',    99, 151,  60,  2,  26, False, 0),
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def sample_edits(files):
    for name, (source, start, end, duration, attack, release, reverse, drop) in EDITS.items():
        src = BANK / f'mpds-{source}.wav'
        with wave.open(str(src)) as wav:
            rate = wav.getframerate()
            first, last = (round(t * rate / 1000) for t in (start, end))
            wav.setpos(first)
            frames = wav.readframes(last - first)
            samples = np.frombuffer(frames, '<i2').reshape(last - first, wav.getnchannels()).mean(axis=1)
        operations = [f'mono cut {start}-{end} ms']
        if reverse:
            samples = samples[::-1]
            operations.append('reverse')
        if name == 'whoosh':
            # Keep only the airy high-frequency detail, not the turn-banner tune.
            samples = np.diff(samples, n=2)
            operations.append('second difference high-pass')
        # Read the recording at varying speed. Slowing the reversed single coin
        # produces one downward chime per debit (the board schedules the repeats).
        t = np.linspace(0, 1, round(SR * duration / 1000))
        positions = (len(samples) - 1) * t * (1 + drop * (1 - t))
        x = np.interp(positions, np.arange(len(samples)), samples)
        for ms, edge in ((attack, x), (release, x[::-1])):
            n = round(SR * ms / 1000)
            edge[:n] *= rise(np.linspace(0, 1, n))
        guard = round(SR * .022)
        x[-guard:] *= rise(np.linspace(1, 0, guard)) ** 2
        stem = 'sfx-' + name
        save(stem, SR, (.82 * x / np.max(np.abs(x)))[:, None])
        dst = BANK / (stem + '.wav')
        operations.extend([f'resample to {duration} ms, rate falloff {drop}',
                           f'fade {attack}/{release} ms + 22 ms end guard; peak .82, PCM16 {SR} Hz'])
        files[dst.relative_to(ROOT).as_posix()] = {
            'kind': 'sfx', 'slots': [slot for slot, (file, _) in SLOTS.items() if file == stem],
            'derived_from': src.relative_to(ROOT).as_posix(), 'derived_from_sha256': digest(src),
            'sha256': digest(dst), 'processing': operations,
        }


def board_edits(files, edits):
    """Use project audio, not the requested but unavailable soundtrack chapters."""
    import build_bgm as bg

    with tempfile.TemporaryDirectory(prefix='board-edits-') as tmp:
        for kind in ('bgm', 'jingles'):
            for slot, item in edits[kind].items():
                source = ROOT / item['source']
                name = slot if kind == 'bgm' else 'jingle_' + slot
                if kind == 'bgm':
                    # The chapter trimmer needs a silence marker on either side;
                    # the checked-in alternate board loop starts directly on audio.
                    x = bg.decode(str(source))
                    padded = str(Path(tmp) / 'padded.wav')
                    bg.sf.write(padded, np.pad(x, ((bg.SR, bg.SR), (0, 0))), bg.SR, subtype='FLOAT')
                    y, info = bg.build_bgm(padded, slot, dict(item, start=1, len=len(x) / bg.SR))
                    for key in ('track_start_s', 'track_end_s'):
                        info[key] = round(info[key] - 1, 4)
                    steps = ['trim silence, refine period by normalized xcorr; '
                             '0.4 s correlation-corrected equal-power crossfade, 1 s post-loop tail']
                else:
                    start, end = item['clip']
                    y = bg.decode(str(source))[round(start * bg.SR):round(end * bg.SR)]
                    head, tail = round(.005 * bg.SR), round(.04 * bg.SR)
                    y[:head] *= np.linspace(0, 1, head)[:, None]
                    y[-tail:] *= np.linspace(1, 0, tail)[:, None]
                    info = {'track_start_s': start, 'track_end_s': end}
                    steps = [f'cut {start}-{end} s; fade 5/40 ms']
                path, level = bg.finish(y, -18., name, steps)
                rel = Path(path).relative_to(ROOT).as_posix()
                files[rel] = {
                    'kind': kind, 'slot': slot, 'original_track': item['track'],
                    'alternative_for': item['requested']['track'],
                    'derived_from': item['source'], 'derived_from_sha256': digest(source),
                    'sha256': digest(Path(path)), 'processing': steps, **info, **level,
                }
                print(rel, item['track'], info, level)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--board-edits', action='store_true', help='also rebuild the local MPDS music alternatives')
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text())
    prov = json.loads(PROVENANCE.read_text())
    edits = json.loads(Path(__file__).with_name('tracks.json').read_text())['board_edits']
    if args.board_edits:
        board_edits(prov['files'], edits)
    # The legacy write_manifest.py only knows the first soundtrack release.
    for kind in ('bgm', 'jingles'):
        for slot in edits[kind]:
            name = slot if kind == 'bgm' else 'jingle_' + slot
            rel = f'assets/bgm/{name}.ogg'
            record = prov['files'][rel]
            entry = {'file': rel, 'gain': .8, 'track': record['original_track']}
            if kind == 'bgm':
                entry.update(loopStart=record['loopStart'], loopEnd=record['loopEnd'])
            manifest[kind][slot] = entry
    loop = captures()
    sample_edits(prov['files'])
    prov['local_edit_build'] = 'uv run --no-project --python 3.12 --with soundfile --with numpy python tools/audio/build_sfx.py --board-edits'
    manifest['sfx'] = {slot: f'assets/sfx/{stem}.wav' for slot, (stem, _) in SLOTS.items()}
    manifest['sfxGain'] = {slot: gain for slot, (_, gain) in SLOTS.items()}
    manifest['sfxLoops'] = {'dice_spin': loop}
    PROVENANCE.write_text(json.dumps(prov, indent=2, ensure_ascii=False) + '\n')
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    print(f'Built SFX: {len(SLOTS)} slots, {len(set(manifest["sfx"].values()))} files')


if __name__ == '__main__':
    main()
