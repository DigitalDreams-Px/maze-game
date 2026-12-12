// All sound is synthesised with WebAudio oscillators: no audio files, no
// network, and a mute toggle. The context only starts after a user gesture.

export class LanternAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  ensureStarted() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  tone(freq, seconds, type, volume, slideTo, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + seconds);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume || 0.12, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.05);
  }

  step() { this.tone(190 + Math.random() * 40, 0.07, "triangle", 0.035, 120); }
  bump() { this.tone(95, 0.12, "square", 0.05, 60); }
  shard() { this.tone(880, 0.16, "sine", 0.11); this.tone(1318, 0.22, "sine", 0.09, null, 0.07); }
  oil() { this.tone(392, 0.18, "triangle", 0.1, 587); }
  key() { this.tone(659, 0.14, "triangle", 0.11); this.tone(988, 0.2, "triangle", 0.1, null, 0.09); }
  chalk() { this.tone(1400, 0.05, "sawtooth", 0.02, 900); }
  compass() { this.tone(523, 0.3, "sine", 0.08, 784); }
  wraith() { this.tone(220, 0.5, "sawtooth", 0.09, 110); this.tone(233, 0.5, "sawtooth", 0.07, 116, 0.03); }
  locked() { this.tone(164, 0.16, "square", 0.07); this.tone(164, 0.16, "square", 0.07, null, 0.18); }
  win() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.34, "triangle", 0.11, null, i * 0.12));
    this.tone(1318, 0.6, "sine", 0.09, null, 0.5);
  }
  lose() { this.tone(330, 0.7, "triangle", 0.1, 110); }
  click() { this.tone(660, 0.06, "triangle", 0.05, 520); }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }
}
