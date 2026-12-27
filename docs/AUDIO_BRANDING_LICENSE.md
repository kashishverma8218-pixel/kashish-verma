# VIO Streaming — Original Audio Identity & Asset Licensing

## Overview
All 8 audio assets in `public/assets/audio/` were created exclusively for **VIO Streaming (`com.viostreaming.app`)** using deterministic programmatic sound synthesis (`scripts/generate-vio-audio.py`). No external samples, loops, presets, AI-cloned vocals, or copyrighted melodies were used.

## Sonic Brand Identity
- **Home Key:** D Major (`Dmaj9` / bright Lydian color tones)
- **Tempo (Signature & Ringtone):** 120 BPM
- **Three-Note Signature Motif ("V–I–O"):** `A4 (440.00 Hz) → D5 (587.33 Hz) → F#5 (739.99 Hz)`
  - Ascending perfect fourth followed by major third, voiced with layered FM glass bell, detuned PolyBLEP analog synth core, rich sub-bass, and decorrelated stereo Schroeder reverb.
- **Mastering Standard:** 44.1 kHz, 16-bit stereo WAV masters with soft analog saturation, DC blocking, cosine fade-in/fade-out tails, and `-1.0` to `-2.8 dBFS` peak headroom (**0 clipped samples**).

## Generated Audio Assets

| Slug | Title | Duration | Peak / RMS (dBFS) | Formats & Sizes |
| :--- | :--- | :---: | :---: | :--- |
| `vio-signature-logo` | VIO Signature Audio Logo | `5.00 s` | `-1.0 / -13.26` | WAV `861 KB`, MP3 `79 KB`, OGG `93 KB` |
| `vio-app-opening` | VIO App Opening Sound | `2.20 s` | `-1.8 / -14.12` | WAV `379 KB`, MP3 `35 KB`, OGG `47 KB` |
| `vio-new-message` | New Message Notification | `0.85 s` | `-2.8 / -17.13` | WAV `146 KB`, MP3 `14 KB`, OGG `12 KB` |
| `vio-incoming-call` | Incoming Video Call Ringtone (loopable) | `4.00 s` | `-1.6 / -13.79` | WAV `689 KB`, MP3 `63 KB`, OGG `63 KB` |
| `vio-call-connected` | Call Connected Sound | `0.95 s` | `-2.5 / -16.70` | WAV `163 KB`, MP3 `15 KB`, OGG `15 KB` |
| `vio-call-ended` | Call Ended Sound | `1.05 s` | `-2.8 / -15.94` | WAV `180 KB`, MP3 `17 KB`, OGG `16 KB` |
| `vio-new-subscriber` | New Subscriber Notification | `1.55 s` | `-2.2 / -15.95` | WAV `267 KB`, MP3 `25 KB`, OGG `28 KB` |
| `vio-new-video` | New Video Notification | `1.35 s` | `-2.4 / -15.50` | WAV `232 KB`, MP3 `22 KB`, OGG `29 KB` |

## Formats Provided
- **WAV (`*.wav`)**: 44.1 kHz, 16-bit stereo PCM master archive files.
- **MP3 (`*.mp3`)**: 44.1 kHz, 128 kbps stereo (`libmp3lame`) — universal fallback for WebView and desktop browsers.
- **OGG (`*.ogg`)**: 44.1 kHz, Vorbis quality 5 stereo (`libvorbis`) — compact native playback on Android Chrome / Capacitor WebView.

Total optimized MP3 set: **~270 KB**. Total optimized OGG set: **~304 KB**.

## Creation Process & Reproducibility
1. Every waveform (oscillators, state-variable filters, FM modulators, stereo ping-pong delay, Schroeder hall reverb, saturation, limiting) is generated deterministically in Python 3 using standard library math/DSP inside `scripts/generate-vio-audio.py`.
2. Optimized MP3 and OGG variants are encoded from the WAV masters using `ffmpeg`.
3. Regenerate at any time with:
   ```bash
   python3 scripts/generate-vio-audio.py
   ```

## Originality & Commercial-Use Licensing Note
- All melodies, harmonies, rhythms, and sound patches were composed from scratch for VIO Streaming without copying or imitating YouTube, Instagram, TikTok, Netflix, or other third-party sonic trademarks.
- The audio assets contain **zero third-party copyrighted samples or recordings** and are intended for commercial integration within VIO Streaming (`com.viostreaming.app`).
- **Important Legal Notice:** This project documentation records technical provenance and originality of the synthesis code. It does **not** constitute legal advice or a guarantee of exclusive copyright/trademark ownership. Before registering an audio trademark or asserting exclusive global rights, obtain an independent IP clearance and legal review in your target jurisdictions.
