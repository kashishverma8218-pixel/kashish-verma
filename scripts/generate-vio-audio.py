#!/usr/bin/env python3
"""
VIO Streaming — Original Signature Music & Sound Identity Generator
Pure Python 3 standard-library DSP synthesizer (zero external samples).

Renders 8 original 44.1 kHz, 16-bit stereo WAV master files into
public/assets/audio/ and encodes optimized MP3 and OGG Vorbis versions
using ffmpeg.

Brand Sonic Motif:
  Home Key: D Major / Dmaj9 with subtle Lydian brightness
  3-Note VIO Signature Motif: A4 (440.00 Hz) -> D5 (587.33 Hz) -> F#5 (739.99 Hz)
"""

import json
import math
import os
import random
import struct
import subprocess
import sys
import wave

SR = 44100
TWO_PI = 2.0 * math.pi
OUT_DIR = os.path.join("public", "assets", "audio")


def note_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


# Named MIDI pitches
D2, E2, Fs2, G2, A2, B2, Cs3 = 38, 40, 42, 43, 45, 47, 49
D3, E3, Fs3, G3, A3, B3, Cs4 = 50, 52, 54, 55, 57, 59, 61
D4, E4, Fs4, G4, Gs4, A4, B4, Cs5 = 62, 64, 66, 67, 68, 69, 71, 73
D5, E5, Fs5, G5, Gs5, A5, B5, Cs6 = 74, 76, 78, 79, 80, 81, 83, 85
D6, E6, Fs6, A6 = 86, 88, 90, 93


class StereoBuffer:
    def __init__(self, duration: float, sr: int = SR):
        self.sr = sr
        self.n = int(round(duration * sr))
        self.l = [0.0] * self.n
        self.r = [0.0] * self.n

    def add(self, idx: int, vl: float, vr: float):
        if 0 <= idx < self.n:
            self.l[idx] += vl
            self.r[idx] += vr

    def mix_into(self, other: "StereoBuffer", gain: float = 1.0):
        m = min(self.n, other.n)
        for i in range(m):
            self.l[i] += other.l[i] * gain
            self.r[i] += other.r[i] * gain


def poly_blep(t: float, dt: float) -> float:
    if t < dt:
        t /= dt
        return t + t - t * t - 1.0
    if t > 1.0 - dt:
        t = (t - 1.0) / dt
        return t * t + t + t + 1.0
    return 0.0


def blep_saw(phase: float, dt: float) -> float:
    t = phase % 1.0
    return (2.0 * t - 1.0) - poly_blep(t, dt)


def clamp(x: float, lo: float, hi: float) -> float:
    return lo if x < lo else (hi if x > hi else x)


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def adsr(t: float, dur: float, a: float, d: float, s: float, r: float) -> float:
    if t < 0.0 or t > dur + r:
        return 0.0
    if t < a:
        return t / max(a, 1e-6)
    if t < a + d:
        return 1.0 - (1.0 - s) * ((t - a) / max(d, 1e-6))
    if t < dur:
        return s
    rel_t = (t - dur) / max(r, 1e-6)
    return s * max(0.0, 1.0 - rel_t) ** 1.6


def exp_env(t: float, a: float, tau: float) -> float:
    if t < 0.0:
        return 0.0
    if t < a:
        return (t / max(a, 1e-6)) ** 0.75
    return math.exp(-(t - a) / max(tau, 1e-6))


class SVFilter:
    """Smooth Chamberlin state-variable filter (lowpass + bandpass)."""

    def __init__(self, sr: int = SR):
        self.sr = sr
        self.lp = 0.0
        self.bp = 0.0

    def process(self, x: float, cutoff: float, q: float = 0.85) -> tuple:
        fc = clamp(cutoff, 30.0, self.sr * 0.36)
        f = 2.0 * math.sin(math.pi * fc / self.sr)
        damp = clamp(1.0 / max(q, 0.5), 0.15, 2.0)
        hp = x - self.lp - damp * self.bp
        self.bp = clamp(self.bp + f * hp, -10.0, 10.0)
        self.lp = clamp(self.lp + f * self.bp, -10.0, 10.0)
        return self.lp, self.bp


class CombDelay:
    def __init__(self, delay_samples: int, feedback: float, damp: float):
        self.buf = [0.0] * max(1, delay_samples)
        self.idx = 0
        self.fb = feedback
        self.damp = damp
        self.store = 0.0

    def process(self, x: float) -> float:
        out = self.buf[self.idx]
        self.store = out * (1.0 - self.damp) + self.store * self.damp
        self.buf[self.idx] = x + self.store * self.fb
        self.idx = (self.idx + 1) % len(self.buf)
        return out


class Allpass:
    def __init__(self, delay_samples: int, gain: float = 0.5):
        self.buf = [0.0] * max(1, delay_samples)
        self.idx = 0
        self.g = gain

    def process(self, x: float) -> float:
        d = self.buf[self.idx]
        y = -x * self.g + d
        self.buf[self.idx] = x + d * self.g
        self.idx = (self.idx + 1) % len(self.buf)
        return y


def apply_reverb(buf: StereoBuffer, wet: float = 0.28, decay: float = 0.78, damp: float = 0.34, predelay_ms: float = 18.0):
    """Lush decorrelated stereo Schroeder/Freeverb-style hall reverb."""
    comb_lens_l = [1557, 1617, 1491, 1422, 1277]
    comb_lens_r = [1580, 1640, 1514, 1445, 1300]
    ap_lens_l = [556, 441]
    ap_lens_r = [579, 464]

    combs_l = [CombDelay(d, decay, damp) for d in comb_lens_l]
    combs_r = [CombDelay(d, decay, damp) for d in comb_lens_r]
    aps_l = [Allpass(d, 0.52) for d in ap_lens_l]
    aps_r = [Allpass(d, 0.52) for d in ap_lens_r]

    predelay = max(1, int(SR * predelay_ms / 1000.0))
    pd_l = [0.0] * predelay
    pd_r = [0.0] * predelay
    pi = 0

    for i in range(buf.n):
        dry_l = buf.l[i]
        dry_r = buf.r[i]

        mono_l = 0.75 * dry_l + 0.25 * dry_r
        mono_r = 0.75 * dry_r + 0.25 * dry_l

        in_l = pd_l[pi]
        in_r = pd_r[pi]
        pd_l[pi] = mono_l
        pd_r[pi] = mono_r
        pi = (pi + 1) % predelay

        sl = sum(c.process(in_l) for c in combs_l) * 0.22
        sr = sum(c.process(in_r) for c in combs_r) * 0.22

        for ap in aps_l:
            sl = ap.process(sl)
        for ap in aps_r:
            sr = ap.process(sr)

        buf.l[i] = dry_l * (1.0 - wet * 0.32) + sl * wet
        buf.r[i] = dry_r * (1.0 - wet * 0.32) + sr * wet


def apply_ping_pong_delay(buf: StereoBuffer, delay_s: float = 0.125, fb: float = 0.34, wet: float = 0.22, lp_cut: float = 4200.0):
    d = max(1, int(SR * delay_s))
    bl = [0.0] * d
    br = [0.0] * d
    idx = 0
    fl = SVFilter()
    fr = SVFilter()
    for i in range(buf.n):
        dl = bl[idx]
        dr = br[idx]
        dl_f, _ = fl.process(dl, lp_cut, 0.7)
        dr_f, _ = fr.process(dr, lp_cut, 0.7)
        bl[idx] = buf.l[i] * 0.65 + dr_f * fb
        br[idx] = buf.r[i] * 0.65 + dl_f * fb
        buf.l[i] += dl_f * wet
        buf.r[i] += dr_f * wet
        idx = (idx + 1) % d


def dc_block(samples: list, coeff: float = 0.996):
    x1 = 0.0
    y1 = 0.0
    for i, x in enumerate(samples):
        y = x - x1 + coeff * y1
        x1 = x
        y1 = y
        samples[i] = y


def finalize_master(buf: StereoBuffer, target_peak_db: float = -1.2, fade_in_s: float = 0.008, fade_out_s: float = 0.08):
    dc_block(buf.l)
    dc_block(buf.r)

    # Gentle high-cut shimmer taming (avoid ultra-harsh digital hiss)
    # Soft analog glue saturation
    for i in range(buf.n):
        buf.l[i] = math.tanh(buf.l[i] * 1.12) / 1.12
        buf.r[i] = math.tanh(buf.r[i] * 1.12) / 1.12

    peak = 1e-9
    for i in range(buf.n):
        al = abs(buf.l[i])
        ar = abs(buf.r[i])
        if al > peak:
            peak = al
        if ar > peak:
            peak = ar

    target_lin = 10.0 ** (target_peak_db / 20.0)
    gain = target_lin / peak

    fi = max(1, int(fade_in_s * SR))
    fo = max(1, int(fade_out_s * SR))
    for i in range(buf.n):
        env = 1.0
        if i < fi:
            env *= 0.5 - 0.5 * math.cos(math.pi * i / fi)
        if i >= buf.n - fo:
            rem = max(0, buf.n - 1 - i)
            env *= 0.5 - 0.5 * math.cos(math.pi * rem / fo)
        buf.l[i] = clamp(buf.l[i] * gain * env, -0.999, 0.999)
        buf.r[i] = clamp(buf.r[i] * gain * env, -0.999, 0.999)


def write_wav(buf: StereoBuffer, path: str):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    # Pre-allocate bytearray for crisp speed
    pcm = bytearray(buf.n * 4)
    pack = struct.pack_into
    for i in range(buf.n):
        sl = int(round(clamp(buf.l[i], -1.0, 1.0) * 32767.0))
        sr = int(round(clamp(buf.r[i], -1.0, 1.0) * 32767.0))
        pack("<hh", pcm, i * 4, sl, sr)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(pcm))


def encode_variants(wav_path: str):
    base = os.path.splitext(wav_path)[0]
    mp3_path = base + ".mp3"
    ogg_path = base + ".ogg"
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", wav_path,
            "-ar", str(SR), "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k",
            mp3_path,
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", wav_path,
            "-ar", str(SR), "-ac", "2", "-c:a", "libvorbis", "-q:a", "5",
            ogg_path,
        ],
        check=True,
    )
    return wav_path, mp3_path, ogg_path


# ---------------------------------------------------------------------------
# Instrument Voice Builders (100% Original DSP Synthesis)
# ---------------------------------------------------------------------------

def add_warm_pad_chord(buf: StereoBuffer, start_s: float, dur_s: float, midis: list, amp: float, cut_start: float, cut_peak: float, cut_end: float, a: float = 0.6, r: float = 1.2):
    """Lush detuned stereo analog supersaw pad with resonant filter sweep."""
    s0 = int(start_s * SR)
    total = int((dur_s + r) * SR)
    detunes = [(-0.011, -0.78), (-0.004, -0.30), (0.0, 0.0), (0.0045, 0.32), (0.0115, 0.78)]
    rng = random.Random(100 + len(midis) * 17)
    voices = []
    for m in midis:
        f = note_freq(m)
        for d, pan in detunes:
            voices.append((f * (1.0 + d), rng.random(), pan))
    fl = SVFilter()
    fr = SVFilter()
    norm = amp / math.sqrt(len(voices))
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        e = adsr(t, dur_s, a, 0.25, 0.88, r)
        if e <= 1e-5:
            continue
        prog = clamp(t / max(dur_s, 0.01), 0.0, 1.0)
        if prog < 0.72:
            c = cut_start + (cut_peak - cut_start) * smoothstep(0.0, 0.72, prog)
        else:
            c = cut_peak + (cut_end - cut_peak) * smoothstep(0.72, 1.0, prog)
        acc_l = 0.0
        acc_r = 0.0
        for f, ph0, pan in voices:
            dt = f / SR
            ph = (ph0 + f * t) % 1.0
            s = blep_saw(ph, dt) * 0.78 + math.sin(TWO_PI * ph) * 0.22
            gl = math.cos((pan + 1.0) * math.pi * 0.25)
            gr = math.sin((pan + 1.0) * math.pi * 0.25)
            acc_l += s * gl
            acc_r += s * gr
        yl, _ = fl.process(acc_l * norm * e, c, 0.95)
        yr, _ = fr.process(acc_r * norm * e, c, 0.95)
        buf.l[idx] += yl
        buf.r[idx] += yr


def add_sub_bass(buf: StereoBuffer, start_s: float, dur_s: float, midi_start: float, midi_end: float, amp: float, a: float = 0.04, r: float = 0.4):
    """Rich analog sub-bass with gentle second-harmonic warmth and pitch glide."""
    s0 = int(start_s * SR)
    total = int((dur_s + r) * SR)
    ph = 0.0
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        e = adsr(t, dur_s, a, 0.08, 0.9, r)
        glide = smoothstep(0.0, min(0.35, dur_s * 0.4), t)
        f = note_freq(midi_start + (midi_end - midi_start) * glide)
        ph = (ph + f / SR) % 1.0
        val = (math.sin(TWO_PI * ph) * 0.78 + math.sin(4.0 * math.pi * ph) * 0.18 + math.sin(6.0 * math.pi * ph) * 0.04) * amp * e
        buf.l[idx] += val
        buf.r[idx] += val


def add_kick_pulse(buf: StereoBuffer, start_s: float, amp: float = 0.34, f_start: float = 132.0, f_end: float = 44.0):
    """Tight, classy modern electronic kick (subtle punch, never muddy)."""
    s0 = int(start_s * SR)
    total = int(0.32 * SR)
    ph = 0.0
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        f = f_end + (f_start - f_end) * math.exp(-t / 0.036)
        ph = (ph + f / SR) % 1.0
        body = math.sin(TWO_PI * ph) * exp_env(t, 0.002, 0.105)
        click = math.sin(TWO_PI * 1950.0 * t) * math.exp(-t / 0.0035) * 0.14
        v = (body + click) * amp
        buf.l[idx] += v
        buf.r[idx] += v


def add_glass_pluck(buf: StereoBuffer, start_s: float, midi: float, amp: float, decay: float = 0.28, pan: float = 0.0, brightness: float = 1.0):
    """Crystal-clear futuristic FM-glass pluck with warm fundamental."""
    s0 = int(start_s * SR)
    total = int((decay * 4.5 + 0.08) * SR)
    f = note_freq(midi)
    gl = math.cos((pan + 1.0) * math.pi * 0.25)
    gr = math.sin((pan + 1.0) * math.pi * 0.25)
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        e_body = exp_env(t, 0.0035, decay)
        e_mod = exp_env(t, 0.0018, decay * 0.34)
        mod = math.sin(TWO_PI * f * 2.0 * t) * (1.25 * brightness * e_mod)
        mod2 = math.sin(TWO_PI * f * 3.0 * t) * (0.45 * brightness * math.exp(-t / (decay * 0.2)))
        carrier = math.sin(TWO_PI * f * t + mod + mod2)
        shimmer = math.sin(TWO_PI * f * 4.0 * t) * 0.07 * brightness * math.exp(-t / (decay * 0.25))
        v = (carrier + shimmer) * amp * e_body
        buf.l[idx] += v * gl
        buf.r[idx] += v * gr


def add_signature_lead(buf: StereoBuffer, start_s: float, dur_s: float, midi: float, amp: float, pan: float = 0.0, shimmer_gain: float = 0.22):
    """Hero VIO lead voice: glassy FM bell + silky analog chorused core + airy overtone."""
    s0 = int(start_s * SR)
    r = 0.85
    total = int((dur_s + r) * SR)
    f = note_freq(midi)
    fl = SVFilter()
    fr = SVFilter()
    gl = math.cos((pan + 1.0) * math.pi * 0.25)
    gr = math.sin((pan + 1.0) * math.pi * 0.25)
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        vib = 1.0 + 0.0028 * math.sin(TWO_PI * 5.2 * t) * smoothstep(0.18, 0.55, t)
        ft = f * vib
        e = adsr(t, dur_s, 0.012, 0.16, 0.62, r)
        e_bell = exp_env(t, 0.003, 0.32)
        # FM bell transient for iconic crisp recognition
        fm_idx = 1.45 * e_bell + 0.22
        fm_tone = math.sin(TWO_PI * ft * t + fm_idx * math.sin(TWO_PI * ft * 2.0 * t))
        # Wide dual-detuned analog triangle/saw blend
        p_l = (ft * 0.9965 * t) % 1.0
        p_r = (ft * 1.0035 * t) % 1.0
        saw_l = blep_saw(p_l, (ft * 0.9965) / SR)
        saw_r = blep_saw(p_r, (ft * 1.0035) / SR)
        cut = 1600.0 + 4600.0 * e_bell
        sl, _ = fl.process(saw_l, cut, 0.8)
        sr, _ = fr.process(saw_r, cut, 0.8)
        sparkle = math.sin(TWO_PI * ft * 4.0 * t) * shimmer_gain * exp_env(t, 0.008, 0.42)
        core_l = (fm_tone * 0.62 + sl * 0.38 + sparkle) * amp * e
        core_r = (fm_tone * 0.62 + sr * 0.38 + sparkle) * amp * e
        buf.l[idx] += core_l * (0.7 + 0.3 * gl)
        buf.r[idx] += core_r * (0.7 + 0.3 * gr)


def add_marimba_chime(buf: StereoBuffer, start_s: float, midi: float, amp: float, decay: float = 0.22, pan: float = 0.0):
    """Warm, tactile notification chime combining soft marimba wood + bell crystal."""
    s0 = int(start_s * SR)
    total = int((decay * 4.2 + 0.06) * SR)
    f = note_freq(midi)
    gl = math.cos((pan + 1.0) * math.pi * 0.25)
    gr = math.sin((pan + 1.0) * math.pi * 0.25)
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        e1 = exp_env(t, 0.003, decay)
        e2 = exp_env(t, 0.0015, decay * 0.28)
        e3 = exp_env(t, 0.001, decay * 0.14)
        tone = (
            math.sin(TWO_PI * f * t) * e1 * 0.80
            + math.sin(TWO_PI * f * 2.0 * t) * e2 * 0.20
            + math.sin(TWO_PI * f * 3.98 * t) * e3 * 0.11
        )
        v = tone * amp
        buf.l[idx] += v * gl
        buf.r[idx] += v * gr


def add_airy_riser(buf: StereoBuffer, start_s: float, dur_s: float, amp: float, seed: int = 42, f_start: float = 320.0, f_end: float = 5200.0):
    """Silky filtered stereo shimmer noise sweep for cinematic lift."""
    s0 = int(start_s * SR)
    total = int(dur_s * SR)
    rng_l = random.Random(seed)
    rng_r = random.Random(seed + 99)
    fl = SVFilter()
    fr = SVFilter()
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        p = k / max(1, total - 1)
        env = (p ** 2.1) * (1.0 - smoothstep(0.92, 1.0, p))
        cut = f_start * ((f_end / f_start) ** p)
        nl = rng_l.uniform(-1.0, 1.0)
        nr = rng_r.uniform(-1.0, 1.0)
        _, bpl = fl.process(nl, cut, 1.9)
        _, bpr = fr.process(nr, cut * 1.06, 1.9)
        buf.l[idx] += bpl * amp * env
        buf.r[idx] += bpr * amp * env


def add_shimmer_tail(buf: StereoBuffer, start_s: float, dur_s: float, midis: list, amp: float):
    """Delicate glassy upper-octave twinkle chord for polished endings."""
    s0 = int(start_s * SR)
    total = int(dur_s * SR)
    for k in range(total):
        idx = s0 + k
        if idx >= buf.n:
            break
        t = k / SR
        e = exp_env(t, 0.04, dur_s * 0.36)
        sl = 0.0
        sr = 0.0
        for i, m in enumerate(midis):
            f = note_freq(m)
            trem = 0.85 + 0.15 * math.sin(TWO_PI * (4.1 + i * 0.7) * t + i)
            v = math.sin(TWO_PI * f * t) * trem
            if i % 2 == 0:
                sl += v
                sr += v * 0.4
            else:
                sr += v
                sl += v * 0.4
        scale = amp * e / max(1, len(midis))
        buf.l[idx] += sl * scale
        buf.r[idx] += sr * scale


# ---------------------------------------------------------------------------
# 8 Original VIO Streaming Audio Assets
# ---------------------------------------------------------------------------

def build_vio_signature_logo() -> StereoBuffer:
    """5.00 s Main VIO Signature Audio Logo (D Major / Dmaj9, 120 BPM)."""
    buf = StereoBuffer(5.00)

    # 1. Smooth Cinematic Opening (0.00 - 1.45 s)
    add_sub_bass(buf, 0.00, 1.45, D2, D2, 0.30, a=0.42, r=0.35)
    add_warm_pad_chord(buf, 0.00, 1.55, [D3, A3, E4, Fs4, Cs5], amp=0.28, cut_start=260, cut_peak=1450, cut_end=1950, a=0.55, r=0.55)
    add_airy_riser(buf, 0.18, 1.28, amp=0.11, seed=11, f_start=280, f_end=3400)
    # Subtle glass awakening sparkle
    add_glass_pluck(buf, 0.65, A4, 0.10, decay=0.32, pan=-0.35, brightness=0.8)
    add_glass_pluck(buf, 1.02, E5, 0.11, decay=0.30, pan=0.35, brightness=0.9)

    # 2. Energetic Rhythmic Middle (1.40 - 3.25 s, 120 BPM = 0.50 s/beat, 0.125 s/16th)
    beat_times = [1.40, 1.90, 2.40, 2.90]
    for bt in beat_times:
        add_kick_pulse(buf, bt, amp=0.28, f_start=128, f_end=43)
    # Bass progression: D2 -> B2 -> G2 -> A2 leading directly into D major signature resolution
    add_sub_bass(buf, 1.40, 0.48, D2, D2, 0.34, a=0.015, r=0.12)
    add_sub_bass(buf, 1.90, 0.48, B2 - 12, B2 - 12, 0.32, a=0.015, r=0.12)
    add_sub_bass(buf, 2.40, 0.48, G2, G2, 0.34, a=0.015, r=0.12)
    add_sub_bass(buf, 2.90, 0.35, A2, A2, 0.36, a=0.015, r=0.12)

    add_warm_pad_chord(buf, 1.40, 1.85, [D3, Fs3, A3, Cs4, E4], amp=0.26, cut_start=1400, cut_peak=3200, cut_end=3800, a=0.18, r=0.45)

    # Futuristic ascending stereo arpeggio (16th notes)
    arp_notes = [D4, Fs4, A4, D5, E4, A4, Cs5, E5, G4, B4, D5, Fs5, A4, Cs5, E5, A5]
    arp_buf = StereoBuffer(5.00)
    for idx, midi in enumerate(arp_notes):
        t = 1.40 + idx * 0.115
        if t >= 3.22:
            break
        pan = -0.62 if idx % 2 == 0 else 0.62
        energy = 0.15 + 0.11 * (idx / len(arp_notes))
        add_glass_pluck(arp_buf, t, midi, amp=energy, decay=0.19, pan=pan, brightness=0.85 + 0.45 * (idx / len(arp_notes)))
    apply_ping_pong_delay(arp_buf, delay_s=0.1725, fb=0.34, wet=0.26, lp_cut=4600)
    buf.mix_into(arp_buf, 1.0)

    # Emotional riser peaking cleanly into the 3-note VIO signature drop
    add_airy_riser(buf, 2.25, 1.02, amp=0.18, seed=29, f_start=450, f_end=6400)

    # 3. Memorable Three-Note VIO Signature Ending (3.25 - 5.00 s): A4 -> D5 -> F#5
    add_kick_pulse(buf, 3.25, amp=0.34, f_start=136, f_end=41)
    add_sub_bass(buf, 3.25, 1.25, D2, D2, 0.36, a=0.015, r=0.50)
    add_warm_pad_chord(buf, 3.25, 1.05, [D3, A3, D4, Fs4, A4], amp=0.30, cut_start=3400, cut_peak=2600, cut_end=880, a=0.04, r=0.70)

    # Iconic 3-note motif ("V - I - O")
    add_signature_lead(buf, 3.25, 0.25, A4, amp=0.34, pan=-0.12, shimmer_gain=0.16)
    add_signature_lead(buf, 3.51, 0.26, D5, amp=0.38, pan=0.10, shimmer_gain=0.20)
    add_signature_lead(buf, 3.79, 0.62, Fs5, amp=0.44, pan=0.0, shimmer_gain=0.28)
    add_glass_pluck(buf, 3.79, Fs6, amp=0.10, decay=0.42, pan=0.22, brightness=1.1)
    add_shimmer_tail(buf, 3.82, 1.15, [A5, D6, Fs6], amp=0.18)

    apply_reverb(buf, wet=0.30, decay=0.77, damp=0.35, predelay_ms=20.0)
    finalize_master(buf, target_peak_db=-1.0, fade_in_s=0.010, fade_out_s=0.18)
    return buf


def build_vio_app_opening() -> StereoBuffer:
    """2.20 s Sleek VIO App Opening Sound (snappy mobile launch version)."""
    buf = StereoBuffer(2.20)
    add_sub_bass(buf, 0.00, 1.10, D2, D2, 0.26, a=0.14, r=0.65)
    add_warm_pad_chord(buf, 0.00, 1.15, [D3, A3, E4, Fs4], amp=0.24, cut_start=480, cut_peak=2400, cut_end=950, a=0.22, r=0.80)
    add_airy_riser(buf, 0.02, 0.56, amp=0.12, seed=7, f_start=380, f_end=4800)

    # Quick sparkle up-sweep into signature motif
    add_glass_pluck(buf, 0.14, Fs4, 0.13, decay=0.18, pan=-0.42, brightness=0.85)
    add_glass_pluck(buf, 0.24, A4, 0.15, decay=0.18, pan=0.42, brightness=0.95)
    add_glass_pluck(buf, 0.34, D5, 0.16, decay=0.19, pan=-0.25, brightness=1.05)

    # Compact VIO 3-note cadence: A4 -> D5 -> F#5
    add_signature_lead(buf, 0.54, 0.22, A4, amp=0.30, pan=-0.10, shimmer_gain=0.14)
    add_signature_lead(buf, 0.76, 0.24, D5, amp=0.34, pan=0.10, shimmer_gain=0.18)
    add_signature_lead(buf, 1.00, 0.48, Fs5, amp=0.40, pan=0.0, shimmer_gain=0.24)
    add_shimmer_tail(buf, 1.02, 1.12, [A5, D6], amp=0.16)

    apply_reverb(buf, wet=0.28, decay=0.73, damp=0.38, predelay_ms=16.0)
    finalize_master(buf, target_peak_db=-1.8, fade_in_s=0.008, fade_out_s=0.14)
    return buf


def build_vio_new_message() -> StereoBuffer:
    """0.85 s Warm Tactile New Message Notification."""
    buf = StereoBuffer(0.85)
    add_marimba_chime(buf, 0.015, D5, amp=0.34, decay=0.13, pan=-0.16)
    add_marimba_chime(buf, 0.125, A5, amp=0.40, decay=0.20, pan=0.14)
    add_glass_pluck(buf, 0.125, Fs5, amp=0.11, decay=0.18, pan=-0.05, brightness=0.75)

    apply_reverb(buf, wet=0.20, decay=0.60, damp=0.42, predelay_ms=10.0)
    finalize_master(buf, target_peak_db=-2.8, fade_in_s=0.005, fade_out_s=0.09)
    return buf


def build_vio_incoming_call() -> StereoBuffer:
    """4.00 s Seamlessly Loopable Incoming Video Call Ringtone (120 BPM)."""
    buf = StereoBuffer(4.00)

    # Active melodic phrase (0.00 - 2.15 s), dreamy decaying ring space (2.15 - 4.00 s)
    add_warm_pad_chord(buf, 0.04, 1.90, [D3, A3, Cs4, Fs4], amp=0.20, cut_start=720, cut_peak=2100, cut_end=680, a=0.20, r=1.05)
    add_sub_bass(buf, 0.04, 0.90, D3 - 12, D3 - 12, 0.22, a=0.05, r=0.25)
    add_sub_bass(buf, 1.00, 0.95, B2 - 12, B2 - 12, 0.20, a=0.05, r=0.40)

    # Memorable melodic call motif echoing A4-D5-F#5 + warm answer phrase
    melody = [
        (0.04, A4, 0.34, 0.24, -0.25),
        (0.28, D5, 0.38, 0.26, 0.18),
        (0.52, Fs5, 0.42, 0.34, 0.0),
        (0.88, E5, 0.34, 0.22, 0.22),
        (1.12, D5, 0.38, 0.26, -0.18),
        (1.36, A4, 0.32, 0.24, 0.16),
        (1.62, Fs5, 0.36, 0.38, -0.08),
        (1.62, A5, 0.16, 0.42, 0.28),
    ]
    for t, midi, amp, dec, pan in melody:
        add_glass_pluck(buf, t, midi, amp=amp, decay=dec, pan=pan, brightness=0.95)
        add_marimba_chime(buf, t, midi - 12 if midi >= Fs5 else midi, amp=amp * 0.45, decay=dec * 0.9, pan=-pan * 0.6)

    # Subtle pulsing harmonic sparkle on beat
    for bt, m, p in [(0.04, D6, -0.4), (1.00, Fs6, 0.4), (1.96, D6, -0.25)]:
        add_glass_pluck(buf, bt, m, amp=0.075, decay=0.28, pan=p, brightness=0.8)

    apply_reverb(buf, wet=0.27, decay=0.72, damp=0.38, predelay_ms=14.0)
    finalize_master(buf, target_peak_db=-1.6, fade_in_s=0.015, fade_out_s=0.22)
    return buf


def build_vio_call_connected() -> StereoBuffer:
    """0.95 s Crisp Reassuring Call Connected Cue."""
    buf = StereoBuffer(0.95)
    add_marimba_chime(buf, 0.015, A4, amp=0.32, decay=0.14, pan=-0.15)
    add_marimba_chime(buf, 0.125, D5, amp=0.38, decay=0.20, pan=0.08)
    add_glass_pluck(buf, 0.135, Fs5, amp=0.20, decay=0.25, pan=0.20, brightness=0.9)
    add_shimmer_tail(buf, 0.16, 0.72, [A5, D6], amp=0.09)

    apply_reverb(buf, wet=0.22, decay=0.62, damp=0.40, predelay_ms=10.0)
    finalize_master(buf, target_peak_db=-2.5, fade_in_s=0.005, fade_out_s=0.09)
    return buf


def build_vio_call_ended() -> StereoBuffer:
    """1.05 s Calm Polite Descending Call Ended Cue (reversed VIO motif)."""
    buf = StereoBuffer(1.05)
    add_marimba_chime(buf, 0.015, Fs5, amp=0.30, decay=0.16, pan=0.18)
    add_marimba_chime(buf, 0.145, D5, amp=0.28, decay=0.17, pan=0.0)
    add_marimba_chime(buf, 0.285, A4, amp=0.30, decay=0.26, pan=-0.18)
    add_warm_pad_chord(buf, 0.26, 0.30, [D3, A3], amp=0.11, cut_start=650, cut_peak=520, cut_end=260, a=0.04, r=0.42)

    apply_reverb(buf, wet=0.22, decay=0.64, damp=0.46, predelay_ms=12.0)
    finalize_master(buf, target_peak_db=-2.8, fade_in_s=0.006, fade_out_s=0.12)
    return buf


def build_vio_new_subscriber() -> StereoBuffer:
    """1.55 s Celebratory Rising Arpeggio for New Subscriber."""
    buf = StereoBuffer(1.55)
    add_warm_pad_chord(buf, 0.02, 0.90, [D3, Fs3, A3, D4], amp=0.16, cut_start=700, cut_peak=2600, cut_end=1100, a=0.14, r=0.58)
    notes = [
        (0.02, D4, 0.20, 0.22, -0.45),
        (0.11, Fs4, 0.22, 0.22, -0.28),
        (0.20, A4, 0.25, 0.24, -0.10),
        (0.29, D5, 0.28, 0.25, 0.12),
        (0.39, E5, 0.26, 0.24, 0.30),
        (0.49, Fs5, 0.36, 0.38, 0.0),
    ]
    for t, midi, amp, dec, pan in notes:
        add_glass_pluck(buf, t, midi, amp=amp, decay=dec, pan=pan, brightness=0.95)
    add_marimba_chime(buf, 0.49, A5, amp=0.24, decay=0.34, pan=0.22)
    add_shimmer_tail(buf, 0.52, 0.98, [D6, Fs6], amp=0.15)

    apply_reverb(buf, wet=0.28, decay=0.72, damp=0.36, predelay_ms=14.0)
    finalize_master(buf, target_peak_db=-2.2, fade_in_s=0.006, fade_out_s=0.12)
    return buf


def build_vio_new_video() -> StereoBuffer:
    """1.35 s Energetic Premiere-Ready New Video Notification."""
    buf = StereoBuffer(1.35)
    add_kick_pulse(buf, 0.02, amp=0.20, f_start=118, f_end=48)
    add_sub_bass(buf, 0.02, 0.55, D3 - 12, D3 - 12, 0.20, a=0.012, r=0.45)
    add_airy_riser(buf, 0.02, 0.34, amp=0.09, seed=33, f_start=500, f_end=4600)

    cues = [
        (0.06, E4, 0.20, 0.16, -0.32),
        (0.16, A4, 0.26, 0.18, 0.28),
        (0.27, D5, 0.32, 0.22, -0.14),
        (0.39, Fs5, 0.38, 0.34, 0.06),
    ]
    for t, midi, amp, dec, pan in cues:
        add_glass_pluck(buf, t, midi, amp=amp, decay=dec, pan=pan, brightness=1.0)
    add_signature_lead(buf, 0.39, 0.24, Fs5, amp=0.18, pan=0.0, shimmer_gain=0.18)
    add_shimmer_tail(buf, 0.42, 0.85, [A5, D6], amp=0.12)

    apply_reverb(buf, wet=0.25, decay=0.68, damp=0.38, predelay_ms=12.0)
    finalize_master(buf, target_peak_db=-2.4, fade_in_s=0.005, fade_out_s=0.11)
    return buf


ASSETS = [
    ("vio-signature-logo", "VIO Signature Audio Logo", build_vio_signature_logo),
    ("vio-app-opening", "VIO App Opening Sound", build_vio_app_opening),
    ("vio-new-message", "New Message Notification", build_vio_new_message),
    ("vio-incoming-call", "Incoming Video Call Ringtone", build_vio_incoming_call),
    ("vio-call-connected", "Call Connected Sound", build_vio_call_connected),
    ("vio-call-ended", "Call Ended Sound", build_vio_call_ended),
    ("vio-new-subscriber", "New Subscriber Notification", build_vio_new_subscriber),
    ("vio-new-video", "New Video Notification", build_vio_new_video),
]


def measure_stats(path: str) -> dict:
    with wave.open(path, "rb") as wf:
        frames = wf.getnframes()
        sr = wf.getframerate()
        ch = wf.getnchannels()
        raw = wf.readframes(frames)
    samples = struct.unpack(f"<{frames * ch}h", raw)
    peak = max(abs(x) for x in samples) / 32768.0
    rms = math.sqrt(sum((x / 32768.0) ** 2 for x in samples) / len(samples))
    clipped = sum(1 for x in samples if abs(x) >= 32767)
    return {
        "duration_s": round(frames / sr, 3),
        "sample_rate": sr,
        "channels": ch,
        "peak_dbfs": round(20.0 * math.log10(max(peak, 1e-9)), 2),
        "rms_dbfs": round(20.0 * math.log10(max(rms, 1e-9)), 2),
        "clipped_samples": clipped,
    }


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    report = []
    for slug, label, builder in ASSETS:
        print(f"Synthesizing {slug} ({label})...", flush=True)
        buf = builder()
        wav_path = os.path.join(OUT_DIR, f"{slug}.wav")
        write_wav(buf, wav_path)
        w, m, o = encode_variants(wav_path)
        stats = measure_stats(wav_path)
        stats.update({
            "slug": slug,
            "label": label,
            "wav_bytes": os.path.getsize(w),
            "mp3_bytes": os.path.getsize(m),
            "ogg_bytes": os.path.getsize(o),
        })
        report.append(stats)
        print(
            f"  -> {stats['duration_s']}s | peak {stats['peak_dbfs']} dBFS | "
            f"rms {stats['rms_dbfs']} dBFS | clips {stats['clipped_samples']} | "
            f"WAV {stats['wav_bytes']//1024}KB / MP3 {stats['mp3_bytes']//1024}KB / OGG {stats['ogg_bytes']//1024}KB",
            flush=True,
        )

    print(json.dumps(report, indent=2))
    if any(r["clipped_samples"] > 0 for r in report):
        sys.exit(2)


if __name__ == "__main__":
    main()
