/* Tiny synthesised sound kit — no audio files, no network. */

class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.ready = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
      this.ready = true;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (_) {
      this.ready = false;
    }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.22 : 0, this.ctx.currentTime, 0.02);
    }
  }

  tone(freq, when, dur, opts = {}) {
    if (!this.ready || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = opts.cutoff || 4200;
    filter.Q.value = 0.4;
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + dur);
    const peak = opts.gain == null ? 0.22 : opts.gain;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  noise(when, dur, gainValue = 0.06, highpass = 2400) {
    if (!this.ready || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    filter.type = 'highpass';
    filter.frequency.value = highpass;
    gain.gain.value = gainValue;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t);
  }

  click() {
    this.tone(620, 0, 0.045, { type: 'triangle', gain: 0.06, to: 480 });
  }

  pop(index = 0) {
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0];
    const f = notes[index % notes.length];
    this.tone(f, 0, 0.28, { type: 'sine', gain: 0.15, to: f * 1.01 });
    this.tone(f * 2, 0.01, 0.16, { type: 'triangle', gain: 0.035 });
    this.noise(0.0, 0.03, 0.012, 3400);
  }

  place() {
    this.tone(196, 0, 0.1, { type: 'sine', gain: 0.04, to: 170 });
    this.tone(1046, 0.02, 0.2, { type: 'sine', gain: 0.045 });
  }

  error() {
    this.tone(220, 0, 0.12, { type: 'sine', gain: 0.05, to: 170 });
    this.tone(164, 0.04, 0.16, { type: 'triangle', gain: 0.025, to: 140 });
  }

  sparkle() {
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
      this.tone(f, i * 0.045, 0.18, { type: 'sine', gain: 0.045 - i * 0.006 });
    });
  }

  // ---------------------------------------------------------------- 每件挂饰的专属音色
  // 13 件挂饰各自一段短动机：音高、音色、包络都不同，挂上去就能听出是哪件。
  ornament(id) {
    if (!this.ready || !this.enabled) return;
    switch (id) {
      case 'bell':                              // 铃铛：金属泛音，长衰减
        [1568, 2093, 2637].forEach((f, i) => this.tone(f, i * 0.005, 0.9 - i * 0.15, { type: 'sine', gain: 0.10 - i * 0.02, cutoff: 9000 }));
        break;
      case 'candy':                             // 拐杖糖：木琴双击
        this.tone(880, 0, 0.16, { type: 'triangle', gain: 0.11 });
        this.tone(1174, 0.07, 0.18, { type: 'triangle', gain: 0.08 });
        break;
      case 'wreath':                            // 花环：叶子摩擦 + 轻铃声
        this.noise(0, 0.08, 0.035, 5200);
        this.tone(1318, 0.02, 0.4, { type: 'sine', gain: 0.06 });
        break;
      case 'gift':                              // 礼盒：纸盒闷响
        this.tone(196, 0, 0.12, { type: 'triangle', gain: 0.13, to: 150 });
        this.noise(0, 0.04, 0.05, 1800);
        break;
      case 'kapibala':                          // 水豚：低而圆
        this.tone(320, 0, 0.35, { type: 'sine', gain: 0.12, to: 262 });
        break;
      case 'holly':                             // 冬青：细碎高音
        [1760, 2093, 2349, 2637].forEach((f, i) => this.tone(f, i * 0.03, 0.12, { type: 'sine', gain: 0.05 }));
        break;
      case 'hat':                               // 圣诞帽：布料扑
        this.noise(0, 0.1, 0.06, 1200);
        this.tone(392, 0.01, 0.14, { type: 'sine', gain: 0.05 });
        break;
      case 'mitten':                            // 手套：闷软
        this.tone(523, 0, 0.2, { type: 'sine', gain: 0.09, cutoff: 1400 });
        break;
      case 'poop':                              // 那坨：滑稽下滑
        this.tone(420, 0, 0.3, { type: 'triangle', gain: 0.12, to: 110 });
        break;
      case 'laowu':                             // 土豆老吴：木头敲击
        this.tone(660, 0, 0.08, { type: 'square', gain: 0.05, cutoff: 2200 });
        this.tone(440, 0.05, 0.14, { type: 'triangle', gain: 0.07 });
        break;
      case 'nailong':                           // 奶油龙：橡皮筋
      case 'nailong2':
        this.tone(740, 0, 0.09, { type: 'sawtooth', gain: 0.05, to: 980, cutoff: 2600 });
        break;
      case 'jikuai':                            // 积木：清脆咔
        this.tone(1046, 0, 0.06, { type: 'square', gain: 0.06, cutoff: 3600 });
        this.noise(0, 0.03, 0.03, 4200);
        break;
      default:
        this.pop(0);
    }
  }

  // ---------------------------------------------------------------- 背景音乐
  // 程序化的极简圣诞氛围：五声音阶琶音 + 低频铺底，不需要任何音频文件。
  // 若以后给了 bgm 音频文件，可在 init() 里换成 <audio> 播放，接口保持一致。
  startBgm() {
    if (!this.ready || !this.enabled) return;
    if (this._bgmTimer) return;
    this._bgmStep = 0;
    this._bgmNext = this.ctx.currentTime + 0.1;
    this._bgmTimer = setInterval(() => this._bgmTick(), 180);
  }

  stopBgm() {
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
  }

  _bgmTick() {
    if (!this.ready || !this.enabled || this.ctx.state !== 'running') return;
    const beat = 0.42;                     // ≈143 BPM 的八分音符
    // 五声音阶（F 大调五声），琶音起伏
    const arp = [349.23, 440.0, 523.25, 698.46, 523.25, 440.0, 392.0, 523.25];
    while (this._bgmNext < this.ctx.currentTime + 0.5) {
      const i = this._bgmStep % 16;
      const when = this._bgmNext - this.ctx.currentTime;
      const f = arp[i % arp.length];
      // 主琶音：极轻
      this.tone(f, when, beat * 1.5, { type: 'sine', gain: 0.030, cutoff: 2600 });
      if (i % 2 === 0) this.tone(f * 2, when + 0.01, beat * 0.9, { type: 'triangle', gain: 0.012 });
      // 每 4 拍一次低频铺底
      if (i % 4 === 0) this.tone(87.31, when, beat * 3.6, { type: 'sine', gain: 0.028, cutoff: 700 });
      // 每 8 拍一点铃铛点缀
      if (i === 6 || i === 14) this.tone(1568, when, 0.5, { type: 'sine', gain: 0.012, cutoff: 6000 });
      this._bgmNext += beat;
      this._bgmStep++;
    }
  }

  fanfare() {
    const seq = [392.0, 523.25, 659.25, 783.99, 1046.5];
    seq.forEach((f, i) => {
      this.tone(f, i * 0.09, 0.7, { type: 'sine', gain: 0.12 });
      this.tone(f * 2, i * 0.09 + 0.01, 0.35, { type: 'triangle', gain: 0.025 });
    });
    this.tone(1567.98, 0.48, 0.9, { type: 'sine', gain: 0.06 });
    this.noise(0.44, 0.35, 0.02, 4200);
  }

  card() {
    [261.63, 329.63, 392.0, 523.25].forEach((f, i) => {
      this.tone(f, i * 0.055, 0.9, { type: 'sine', gain: 0.07 });
    });
    this.tone(1046.5, 0.24, 0.7, { type: 'sine', gain: 0.035 });
    this.noise(0.1, 0.25, 0.012, 5000);
  }

  whoosh() {
    if (!this.ready || !this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(380, t + 0.22);
    filter.type = 'bandpass';
    filter.frequency.value = 700;
    filter.Q.value = 2;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.03, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.27);
  }
}
