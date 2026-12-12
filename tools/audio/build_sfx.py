"""Rebuild the game-ready SFX bank and manifest (Python 3 + NumPy).

Run `python3 tools/audio/build_sfx.py` after any legacy write_manifest.py run.
The seed commit is the lossless backup for the capture hashes in assets/sfx/*json.
Read it, never our processed outputs: rebuilding must not apply a second envelope.
Music, jingles and their provenance are independent of this build.
"""
import io
import json
from pathlib import Path
import subprocess
import wave

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BANK = ROOT / 'assets/sfx'
MANIFEST = ROOT / 'assets/audio-manifest.json'
SEED = 'e2ebd0584f0decbce44924fb8981a094a18b75b3'
SR = 32000

# A level for each role, not just each file. Leave room for simultaneous players.
# Reference: loudest 100 ms at -16 dB, with a little more space for frequent cues.
SLOTS = {
    'menu_move': ('mpds-item-focus', .88),
    'menu_ok': ('mpds-item-confirm', .72),
    'menu_back': ('sfx-menu-back', .74),
    'dialog_ok': ('mpds-menu', .57),
    'dice_spin': ('mpds-dice-spin', .35),
    'dice_hit': ('mpds-die-hit', .39),
    'step': ('mpds-board-step', 1.0),
    'coin_one': ('mpds-coin-contact', .40),
    'coin_gain': ('mpds-coin-blue', .33),
    'coin_big': ('mpds-coin', .37),
    'coin_lose': ('sfx-coin-lose', .65),
    'star': ('sfx-bonus', .66),
    'roulette': ('mpds-roulette', .58),
    'turn_banner': ('mpds-turn-banner', .50),
    'item': ('mpds-item-confirm', .72),
    'start': ('mpds-native-start', .41),
    'finish': ('mpds-native-finish', .41),
    'whoosh': ('sfx-whoosh', .28),
    'throw': ('sfx-throw', .56),
    'power_shot': ('sfx-power-shot', .61),
    'hit': ('sfx-hit', .70),
    'wrong': ('sfx-wrong', .58),
    'jump': ('sfx-jump', .62),
    'bonus': ('sfx-bonus', .66),
    'tick': ('sfx-tick', .85),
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
    releases = {'coin-contact': 48, 'roulette': 56, 'item-focus': 20, 'finish': 24, 'dice-spin': 60}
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
        save(stem, rate, x)
    return loop


def clock(seconds):
    return np.arange(round(SR * seconds)) / SR


def env(t, duration, decay, attack=.002, release=.022):
    return rise(t / attack) * np.exp(-np.maximum(t, 0) / decay) * rise((duration - t) / release)


def voice(t, hz, partials=(1., .18, .09)):
    """Small harmonic wavetable with continuous phase through pitch bends."""
    phase = 2 * np.pi * np.cumsum(np.broadcast_to(hz, t.shape)) / SR
    return sum(amp * np.sin(n * phase) for n, amp in enumerate(partials, 1))


def air(t, center, width, seed):
    # Noise through a soft band-pass, for wind and transients rather than static.
    white = np.random.default_rng(seed).standard_normal(len(t))
    freq = np.fft.rfftfreq(len(t), 1 / SR)
    band = np.exp(-.5 * ((freq - center) / width) ** 2)
    noise = np.fft.irfft(np.fft.rfft(white) * band, len(t))
    return noise / noise.std()


def synthesize():
    # Rounded mallet pair falling a fifth, with a softer second strike.
    t = clock(.14)
    back = voice(t, 988, (1, .30, .08, .07)) * env(t, .062, .011)
    u = t - .052
    back += .86 * voice(u, 659) * env(u, .088, .012, release=.032)
    yield 'menu-back', back

    # Losing a coin: two muted falling knocks, not the bright pickup bell.
    t = clock(.26)
    drop = voice(t, 155 + 350 * np.exp(-t / .041), (1, .33, .14)) * env(t, .138, .030)
    u = t - .109
    drop += .94 * voice(u, 90 + 138 * np.exp(-np.maximum(u, 0) / .022)) * env(u, .151, .025)
    drop += .19 * air(t, 1350, 650, 1) * env(u, .078, .019)
    yield 'coin-lose', drop

    # Toss: a rising air rush, then a fast downward whistle.
    t = clock(.13)
    pitch = np.interp(t, [0, .036, .10, .13], [440, 1220, 310, 230])
    wind = .61 * air(t, 1850, 940, 2) + .24 * air(t, 3800, 1100, 3)
    yield 'throw', (wind + voice(t, pitch)) * env(t, .13, .024, .021, .040)

    t = clock(.24)
    shot = voice(t, 88 + 340 * np.exp(-t / .026), (1, .48, .25, .11)) * env(t, .24, .026, release=.050)
    shot += .37 * air(t, 1240, 610, 4) * env(t, .145, .024, .004)
    shot += .43 * voice(t, 630 + 1430 * rise((t - .02) / .18)) * env(t, .24, .065, .05, .058)
    yield 'power-shot', np.tanh(shot)

    # Comic thwack: dry crack over a short, resonant hollow body.
    t = clock(.15)
    body = voice(t, 122 + 370 * np.exp(-t / .013), (1, .26, .17))
    body += .50 * voice(t, 384 + 164 * np.exp(-t / .024))
    crack = air(t, 2760, 1400, 5) * env(t, .046, .010, .001)
    yield 'hit', np.tanh(body * env(t, .15, .019, .0015) + .80 * crack)

    # Low, gently beating reeds with a downward pitch step. No raw square wave.
    t = clock(.22)
    hz = 207 - 54 * rise((t - .058) / .040) - 38 * rise(t / .21)
    reed = voice(t, hz, (1, .18, .39, .12, .21, .04, .10)) + .38 * voice(t, hz * 1.047)
    yield 'wrong', reed * env(t, .22, .062, .004, .055)

    t = clock(.13)
    spring = 326 + 817 * rise(t / .048) - 68 * rise((t - .084) / .043)
    yield 'jump', voice(t, spring, (1, .21, .15, .05)) * env(t, .13, .019, .003, .036)

    # Three plucked bells. A slightly inharmonic upper partial decays first.
    t = clock(.36)
    bonus = np.zeros_like(t)
    for start, hz in [(0, 784), (.066, 988), (.132, 1318.51)]:
        u = t - start
        bell = voice(u, hz, (1, .24, .05)) + .24 * np.sin(2 * np.pi * 3.018 * hz * u) * np.exp(-np.maximum(u, 0) / .03)
        bonus += bell * env(u, .36 - start, .026, .002, .048)
    yield 'bonus', bonus

    t = clock(.06)
    tick = voice(t, 1360 + 860 * np.exp(-t / .004)) + .32 * air(t, 3400, 900, 6)
    yield 'tick', tick * env(t, .06, .006, .001, .019)

    # Soft iris/wipe air sweep for scene transitions: zero chime/melody so it never clashes or sounds cut off.
    t = clock(.28)
    sweep_a = air(t, 650, 320, 7) * rise(t / .09) * rise((.28 - t) / .13)
    sweep_b = air(t, 1400, 520, 8) * rise((t - .03) / .08) * rise((.28 - t) / .11)
    yield 'whoosh', (.68 * sweep_a + .36 * sweep_b) * env(t, .28, .12, .025, .090)


def main():
    # These cues are shorter than an EBU block. Envelope decays target ~-16
    # LUFS measured back-to-back over ~2 s, before per-slot gain.
    loop = captures()
    for name, x in synthesize():
        save('sfx-' + name, SR, (.82 * x / np.max(np.abs(x)))[:, None])
    manifest = json.loads(MANIFEST.read_text())
    manifest['sfx'] = {slot: f'assets/sfx/{stem}.wav' for slot, (stem, _) in SLOTS.items()}
    manifest['sfxGain'] = {slot: gain for slot, (_, gain) in SLOTS.items()}
    manifest['sfxLoops'] = {'dice_spin': loop}
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    print(f'Built SFX: {len(SLOTS)} slots, {len(set(manifest["sfx"].values()))} files')


if __name__ == '__main__':
    main()
