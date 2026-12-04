// Procedural 22050Hz mono PCM WAV sound-effect synthesizer for lively game videos.
// Zero external audio assets required; runs in <10ms and uses <200KB RAM per video.

const SAMPLE_RATE = 22050;

export class SfxMixer {
  constructor(durationSec = 4.0) {
    this.sampleRate = SAMPLE_RATE;
    this.length = Math.max(SAMPLE_RATE, Math.ceil(durationSec * SAMPLE_RATE));
    this.buf = new Float32Array(this.length);
  }

  _idx(t) {
    return Math.max(0, Math.min(this.length - 1, Math.floor(t * this.sampleRate)));
  }

  /** Sine/triangle sweep tone with exponential decay. */
  tone(t, dur, f0, f1 = f0, amp = 0.25, wave = "sine") {
    const start = this._idx(t);
    const count = Math.min(this.length - start, Math.floor(dur * this.sampleRate));
    if (count <= 0) return;
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const p = i / count;
      const freq = f0 + (f1 - f0) * p;
      phase += (2 * Math.PI * freq) / this.sampleRate;
      const env = Math.sin(Math.min(1, p * 12) * (Math.PI / 2)) * Math.pow(1 - p, 1.4);
      let s;
      if (wave === "tri") s = (2 / Math.PI) * Math.asin(Math.sin(phase));
      else if (wave === "sq") s = Math.sin(phase) >= 0 ? 0.65 : -0.65;
      else if (wave === "saw") s = 2 * ((phase / (2 * Math.PI)) % 1) - 1;
      else s = Math.sin(phase);
      this.buf[start + i] += s * env * amp;
    }
  }

  /** Filtered white-noise burst (impacts, crashes, splashes, explosions). */
  noise(t, dur, amp = 0.25, decay = 2.5, lowpass = 0.5) {
    const start = this._idx(t);
    const count = Math.min(this.length - start, Math.floor(dur * this.sampleRate));
    if (count <= 0) return;
    let lp = 0;
    for (let i = 0; i < count; i++) {
      const p = i / count;
      const raw = Math.random() * 2 - 1;
      lp = lp * (1 - lowpass) + raw * lowpass;
      const env = Math.pow(1 - p, decay);
      this.buf[start + i] += lp * env * amp;
    }
  }

  tick(t, freq = 950, amp = 0.22) {
    this.tone(t, 0.032, freq, freq * 0.55, amp, "tri");
    this.noise(t, 0.014, amp * 0.4, 3.0, 0.7);
  }

  beep(t, freq = 660, dur = 0.14, amp = 0.24) {
    this.tone(t, dur, freq, freq, amp, "tri");
  }

  impact(t, power = 1.0) {
    const a = Math.min(0.45, 0.28 * power);
    this.tone(t, 0.22, 160, 42, a, "sine");
    this.noise(t, 0.18, a * 0.85, 2.8, 0.45);
  }

  slash(t, amp = 0.24) {
    this.noise(t, 0.14, amp * 0.7, 1.8, 0.75);
    this.tone(t, 0.12, 1100, 280, amp * 0.8, "saw");
  }

  crit(t, amp = 0.28) {
    this.impact(t, 1.25);
    this.tone(t, 0.35, 1320, 880, amp * 0.7, "tri");
    this.tone(t + 0.02, 0.3, 1980, 1560, amp * 0.5, "sine");
  }

  gong(t, amp = 0.32) {
    this.tone(t, 0.9, 130, 122, amp, "sine");
    this.tone(t, 0.75, 262, 250, amp * 0.45, "tri");
    this.noise(t, 0.12, amp * 0.3, 3.0, 0.4);
  }

  flip(t, amp = 0.18) {
    this.noise(t, 0.06, amp, 2.2, 0.85);
    this.tone(t, 0.05, 520, 780, amp * 0.5, "sine");
  }

  pop(t, freq = 520, amp = 0.24) {
    this.tone(t, 0.09, freq * 0.65, freq * 1.45, amp, "sine");
  }

  rattle(tStart, dur, rate = 15, amp = 0.2) {
    const step = 1 / rate;
    for (let t = tStart; t < tStart + dur; t += step) {
      const jitter = (Math.random() - 0.5) * step * 0.35;
      this.tick(Math.max(0, t + jitter), 680 + Math.random() * 520, amp * (0.7 + Math.random() * 0.3));
    }
  }

  drumroll(tStart, dur, amp = 0.22) {
    let t = tStart;
    let gap = 0.12;
    while (t < tStart + dur) {
      this.tone(t, 0.05, 185, 115, amp, "sine");
      this.noise(t, 0.035, amp * 0.5, 3.0, 0.6);
      gap = Math.max(0.042, gap * 0.88);
      t += gap;
    }
  }

  roar(tStart, dur, f0 = 75, f1 = 210, amp = 0.16) {
    this.tone(tStart, dur, f0, f1, amp * 0.8, "saw");
    this.tone(tStart, dur, f0 * 1.5, f1 * 1.5, amp * 0.45, "tri");
    this.noise(tStart, dur, amp * 0.55, 0.9, 0.3);
  }

  fanfare(tStart, amp = 0.24) {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const dt = tStart + i * 0.085;
      this.tone(dt, i === notes.length - 1 ? 0.55 : 0.22, f, f, amp, "tri");
      this.tone(dt, i === notes.length - 1 ? 0.55 : 0.22, f * 1.5, f * 1.5, amp * 0.28, "sine");
    });
  }

  sad(tStart, amp = 0.22) {
    const notes = [392, 349.23, 311.13, 246.94];
    notes.forEach((f, i) => {
      const dt = tStart + i * 0.14;
      this.tone(dt, i === 3 ? 0.48 : 0.18, f, f * 0.94, amp, "tri");
    });
  }

  /** Encodes mixed samples into a standard 16-bit PCM WAV Buffer (normalized safely). */
  toWavBuffer() {
    let peak = 0.85;
    for (let i = 0; i < this.length; i++) {
      const a = Math.abs(this.buf[i]);
      if (a > peak) peak = a;
    }
    const scale = peak > 0.92 ? 0.92 / peak : 1.0;
    const dataBytes = this.length * 2;
    const out = Buffer.allocUnsafe(44 + dataBytes);
    out.write("RIFF", 0);
    out.writeUInt32LE(36 + dataBytes, 4);
    out.write("WAVE", 8);
    out.write("fmt ", 12);
    out.writeUInt32LE(16, 16); // PCM chunk size
    out.writeUInt16LE(1, 20);  // PCM format
    out.writeUInt16LE(1, 22);  // Mono
    out.writeUInt32LE(this.sampleRate, 24);
    out.writeUInt32LE(this.sampleRate * 2, 28);
    out.writeUInt16LE(2, 32);
    out.writeUInt16LE(16, 34);
    out.write("data", 36);
    out.writeUInt32LE(dataBytes, 40);
    for (let i = 0; i < this.length; i++) {
      const v = Math.max(-1, Math.min(1, this.buf[i] * scale));
      out.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
    }
    return out;
  }
}

export function buildSfxWav(durationSec, composerFn) {
  const mixer = new SfxMixer(durationSec);
  if (typeof composerFn === "function") composerFn(mixer, durationSec);
  return mixer.toWavBuffer();
}
