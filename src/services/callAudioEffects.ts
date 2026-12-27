import { AudioEffectModeId } from '../types/callEffects';

/**
 * Local on-device Web Audio processor for live call audio shaping
 * (Voice Clarity default, Studio Warmth, and optional fun voice modes)
 * plus real-time RMS volume metering for active-speaker edge pulses.
 */
export class CallAudioEffectsEngine {
  private ctx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private destination: MediaStreamAudioDestinationNode | null = null;
  private highPass: BiquadFilterNode | null = null;
  private lowShelf: BiquadFilterNode | null = null;
  private midPeak: BiquadFilterNode | null = null;
  private highShelf: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayWet: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private outputGain: GainNode | null = null;
  private volumeRaf: number | null = null;
  private meterData: Uint8Array<ArrayBuffer> | null = null;
  private currentMode: AudioEffectModeId = 'voice_clarity';
  private disposed = false;

  attach(
    stream: MediaStream,
    initialMode: AudioEffectModeId,
    onVolume?: (level: number) => void
  ): MediaStreamTrack | null {
    this.dispose();
    this.disposed = false;
    this.currentMode = initialMode;

    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx || !stream.getAudioTracks().length) return null;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const source = ctx.createMediaStreamSource(stream);
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 85;

      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.value = 180;

      const midPeak = ctx.createBiquadFilter();
      midPeak.type = 'peaking';
      midPeak.frequency.value = 2400;
      midPeak.Q.value = 1.1;

      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.value = 4800;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value = 18;
      compressor.ratio.value = 3.5;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.14;

      const dryGain = ctx.createGain();
      const delayNode = ctx.createDelay(0.5);
      delayNode.delayTime.value = 0.18;
      const delayFeedback = ctx.createGain();
      delayFeedback.gain.value = 0;
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0;

      const outputGain = ctx.createGain();
      outputGain.gain.value = 1;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;

      const destination = ctx.createMediaStreamDestination();

      // Core vocal chain
      source.connect(highPass);
      highPass.connect(lowShelf);
      lowShelf.connect(midPeak);
      midPeak.connect(highShelf);
      highShelf.connect(compressor);

      // Dry path
      compressor.connect(dryGain);
      dryGain.connect(outputGain);

      // Optional Echo Hall feedback loop
      compressor.connect(delayNode);
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(delayWet);
      delayWet.connect(outputGain);

      outputGain.connect(analyser);
      outputGain.connect(destination);

      this.sourceNode = source;
      this.highPass = highPass;
      this.lowShelf = lowShelf;
      this.midPeak = midPeak;
      this.highShelf = highShelf;
      this.compressor = compressor;
      this.dryGain = dryGain;
      this.delayNode = delayNode;
      this.delayFeedback = delayFeedback;
      this.delayWet = delayWet;
      this.outputGain = outputGain;
      this.analyser = analyser;
      this.destination = destination;
      this.meterData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      this.setMode(initialMode);

      if (onVolume) {
        const tick = () => {
          if (this.disposed || !this.analyser || !this.meterData) return;
          this.analyser.getByteFrequencyData(this.meterData);
          let sum = 0;
          for (let i = 0; i < this.meterData.length; i += 1) {
            sum += this.meterData[i];
          }
          const avg = sum / (this.meterData.length * 255);
          onVolume(Math.min(1, avg * 2.6));
          this.volumeRaf = window.requestAnimationFrame(tick);
        };
        this.volumeRaf = window.requestAnimationFrame(tick);
      }

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      return destination.stream.getAudioTracks()[0] || null;
    } catch {
      this.dispose();
      return null;
    }
  }

  setMode(mode: AudioEffectModeId): void {
    this.currentMode = mode;
    if (
      !this.ctx ||
      !this.highPass ||
      !this.lowShelf ||
      !this.midPeak ||
      !this.highShelf ||
      !this.compressor ||
      !this.delayWet ||
      !this.delayFeedback ||
      !this.dryGain ||
      !this.outputGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.04);

    // Defaults
    set(this.dryGain.gain, 1);
    set(this.delayWet.gain, 0);
    set(this.delayFeedback.gain, 0);
    set(this.outputGain.gain, 1);
    set(this.highPass.frequency, 20);
    set(this.lowShelf.gain, 0);
    set(this.midPeak.frequency, 2400);
    set(this.midPeak.Q, 1.1);
    set(this.midPeak.gain, 0);
    set(this.highShelf.gain, 0);
    set(this.compressor.ratio, 1.2);
    set(this.compressor.threshold, -12);

    switch (mode) {
      case 'voice_clarity':
        set(this.highPass.frequency, 95);
        set(this.lowShelf.gain, -2);
        set(this.midPeak.frequency, 2800);
        set(this.midPeak.gain, 3.5);
        set(this.highShelf.gain, 1.5);
        set(this.compressor.threshold, -24);
        set(this.compressor.ratio, 3.8);
        break;
      case 'studio_warmth':
        set(this.highPass.frequency, 65);
        set(this.lowShelf.gain, 5);
        set(this.midPeak.frequency, 1800);
        set(this.midPeak.gain, 2);
        set(this.highShelf.gain, 3);
        set(this.compressor.threshold, -22);
        set(this.compressor.ratio, 4.2);
        break;
      case 'echo_hall':
        set(this.highPass.frequency, 90);
        set(this.dryGain.gain, 0.85);
        set(this.delayNode!.delayTime, 0.22);
        set(this.delayFeedback.gain, 0.34);
        set(this.delayWet.gain, 0.38);
        break;
      case 'radio_vintage':
        set(this.highPass.frequency, 420);
        set(this.lowShelf.gain, -12);
        set(this.midPeak.frequency, 1600);
        set(this.midPeak.Q, 1.8);
        set(this.midPeak.gain, 8);
        set(this.highShelf.gain, -14);
        set(this.compressor.threshold, -28);
        set(this.compressor.ratio, 6);
        break;
      case 'deep_bass':
        set(this.highPass.frequency, 40);
        set(this.lowShelf.gain, 12);
        set(this.midPeak.frequency, 900);
        set(this.midPeak.gain, -3);
        set(this.highShelf.gain, -6);
        set(this.outputGain.gain, 0.92);
        break;
      case 'helium':
        // EQ-based bright/airy vocal timbre (real-time pitch shifting without WASM introduces heavy latency)
        set(this.highPass.frequency, 320);
        set(this.lowShelf.gain, -14);
        set(this.midPeak.frequency, 3200);
        set(this.midPeak.gain, 7);
        set(this.highShelf.gain, 9);
        set(this.outputGain.gain, 0.95);
        break;
      case 'raw':
      default:
        break;
    }
  }

  getMode(): AudioEffectModeId {
    return this.currentMode;
  }

  dispose(): void {
    this.disposed = true;
    if (this.volumeRaf !== null) {
      window.cancelAnimationFrame(this.volumeRaf);
      this.volumeRaf = null;
    }
    try {
      this.sourceNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.destination?.stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.sourceNode = null;
    this.analyser = null;
    this.destination = null;
    this.highPass = null;
    this.lowShelf = null;
    this.midPeak = null;
    this.highShelf = null;
    this.compressor = null;
    this.delayNode = null;
    this.delayFeedback = null;
    this.delayWet = null;
    this.dryGain = null;
    this.outputGain = null;
    this.meterData = null;
  }
}
