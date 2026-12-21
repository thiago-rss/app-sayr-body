/**
 * sayr-body-processor.js (v1.0.0)
 * Real-time 12-mode physical acoustic body resonator + musical exciter in AudioWorklet.
 * Output 0: Dry + Exciter (stereo) -> feeds Dry path and Dual-Convolver
 * Output 1: Live Modal Resonator (stereo) -> immediate click-free timbre sculpting
 */

const NUM_MODES = 12;

class SayrBodyProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mode = 'none';
    this.remaining = 0;
    this.total = 1;
    this.pink = [0, 0, 0];
    this.pluckDelay = new Float32Array(512);
    this.pluckPtr = 0;
    this.pluckLen = 220;
    this.loopActive = false;
    this.loopTimer = 0;
    this.loopStep = 0;

    // 12-mode live biquad bandpass resonator bank (stereo L/R)
    this.b0 = new Float32Array(NUM_MODES);
    this.a1 = new Float32Array(NUM_MODES);
    this.a2 = new Float32Array(NUM_MODES);
    this.amp = new Float32Array(NUM_MODES);
    this.panL = new Float32Array(NUM_MODES);
    this.panR = new Float32Array(NUM_MODES);
    this.x1L = new Float32Array(NUM_MODES);
    this.x2L = new Float32Array(NUM_MODES);
    this.y1L = new Float32Array(NUM_MODES);
    this.y2L = new Float32Array(NUM_MODES);
    this.x1R = new Float32Array(NUM_MODES);
    this.x2R = new Float32Array(NUM_MODES);
    this.y1R = new Float32Array(NUM_MODES);
    this.y2R = new Float32Array(NUM_MODES);

    this.resonanceGain = 1.0;
    this.brightness = 0.65;
    this.bowAmount = 0;
    this.bowPink = [0, 0, 0];
    this.freeze = false;
    this.lastCfg = null;
    this.lpStateL = 0;
    this.lpStateR = 0;
    this.meterCounter = 0;
    this.inPeak = 0;
    this.outPeak = 0;

    this.updateModes({
      freqs: [110, 195, 290, 415, 560, 740, 980, 1280, 1690, 2240, 2980, 3950],
      qScale: 24,
      damping: 0.35,
      brightness: 0.65,
      resonance: 1.0
    });

    this.port.onmessage = (ev) => this.handleMessage(ev.data);
  }

  updateModes(cfg) {
    this.lastCfg = { ...cfg };
    const freqs = Array.isArray(cfg.freqs) ? cfg.freqs : [];
    const qBase = Math.max(6, Math.min(90, Number(cfg.qScale) || 26));
    const damping = Math.max(0.05, Math.min(0.95, Number(cfg.damping) || 0.35));
    const bright = Math.max(0.1, Math.min(1.0, Number(cfg.brightness) || 0.65));
    this.brightness = bright;
    this.resonanceGain = Math.max(0, Math.min(2.2, Number(cfg.resonance ?? 1.0)));

    const twoPi = 2 * Math.PI;
    for (let m = 0; m < NUM_MODES; m++) {
      const f = Math.max(55, Math.min(sampleRate * 0.42, Number(freqs[m]) || (120 * (m + 1))));
      const w0 = (twoPi * f) / sampleRate;
      const freezeBoost = this.freeze ? 4.8 : 1.0;
      const q = Math.max(5, qBase * freezeBoost * (1.35 - damping * 0.9) / (1 + m * 0.06));
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      // Constant-0-dB-peak bandpass gives unmistakable resonant peaks
      this.b0[m] = (q * alpha) / a0;
      this.a1[m] = (-2 * Math.cos(w0)) / a0;
      this.a2[m] = (1 - alpha) / a0;
      const tilt = Math.pow((m + 1) / NUM_MODES, 1.3 - bright * 1.45);
      this.amp[m] = (0.34 / Math.sqrt(m + 1)) * tilt;
      this.panL[m] = m % 2 === 0 ? 0.86 : 0.48;
      this.panR[m] = m % 2 === 0 ? 0.48 : 0.86;
    }
  }

  triggerPluck(freqHz) {
    this.mode = 'pluck';
    this.pluckLen = Math.min(500, Math.max(48, Math.floor(sampleRate / freqHz)));
    let prev = 0;
    for (let i = 0; i < this.pluckLen; i++) {
      const w = Math.random() * 2 - 1;
      prev = prev * 0.35 + w * 0.65;
      this.pluckDelay[i] = prev;
    }
    this.pluckPtr = 0;
    this.total = Math.floor(sampleRate * 0.72);
    this.remaining = this.total;
  }

  handleMessage(msg) {
    if (!msg) return;
    if (msg.type === 'ping') { this.port.postMessage({ type: 'pong', sampleRate }); return; }
    if (msg.type === 'setBody') {
      this.updateModes(msg);
      return;
    }
    if (msg.type === 'setLoop') {
      this.loopActive = Boolean(msg.active);
      this.loopTimer = 0;
      return;
    }
    if (msg.type === 'setContinuous') {
      if (typeof msg.bowAmount === 'number') this.bowAmount = Math.max(0, Math.min(1, msg.bowAmount));
      if (typeof msg.freeze === 'boolean') {
        this.freeze = msg.freeze;
        if (this.lastCfg) this.updateModes(this.lastCfg);
      }
      return;
    }
    if (msg.type === 'trigger') {
      this.mode = msg.exciter || 'pluck';
      if (this.mode === 'dirac') this.total = 4;
      else if (this.mode === 'plectrum') this.total = Math.floor(sampleRate * 0.018);
      else if (this.mode === 'pink') this.total = Math.floor(sampleRate * 0.14);
      else { this.triggerPluck(Number(msg.freq) || 196); return; }
      this.remaining = this.total;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const dryOut = outputs[0];
    const modalOut = outputs[1];
    if (!dryOut || dryOut.length === 0) return true;

    const dL = dryOut[0];
    const dR = dryOut[1] || dL;
    const mL = modalOut?.[0];
    const mR = modalOut?.[1] || mL;
    const inL = input?.[0];
    const inR = input?.[1] || inL;

    // Modal Oud-like phrase in D (D3, E3-quarter-flat, F3, G3, A3, G3, F3, D3)
    const loopFreqs = [146.83, 160.2, 174.61, 196.0, 220.0, 196.0, 174.61, 146.83];
    const loopInterval = Math.floor(sampleRate * 0.56);
    const lpCoeff = 0.06 + this.brightness * 0.72;

    for (let i = 0; i < dL.length; i++) {
      if (this.loopActive) {
        if (this.loopTimer <= 0) {
          this.triggerPluck(loopFreqs[this.loopStep % loopFreqs.length]);
          this.loopStep += 1;
          this.loopTimer = loopInterval;
        }
        this.loopTimer -= 1;
      }

      let exc = 0;
      if (this.remaining > 0) {
        const progress = 1 - this.remaining / this.total;
        if (this.mode === 'dirac') exc = this.remaining === this.total ? 0.95 : 0;
        else if (this.mode === 'plectrum') exc = Math.sin(progress * Math.PI * 6) * Math.exp(-progress * 5) * 0.85;
        else if (this.mode === 'pink') {
          const w = Math.random() * 2 - 1;
          this.pink[0] = 0.997 * this.pink[0] + w * 0.029;
          this.pink[1] = 0.985 * this.pink[1] + w * 0.032;
          this.pink[2] = 0.950 * this.pink[2] + w * 0.048;
          exc = (this.pink[0] + this.pink[1] + this.pink[2] + w * 0.18) * (1 - progress) * 0.65;
        } else {
          const nextPtr = (this.pluckPtr + 1) % this.pluckLen;
          const s = 0.4975 * (this.pluckDelay[this.pluckPtr] + this.pluckDelay[nextPtr]);
          this.pluckDelay[this.pluckPtr] = s;
          this.pluckPtr = nextPtr;
          exc = s * 0.78;
        }
        this.remaining -= 1;
      }

      let bowSig = 0;
      if (this.bowAmount > 0.005) {
        const w = Math.random() * 2 - 1;
        this.bowPink[0] = 0.996 * this.bowPink[0] + w * 0.032;
        this.bowPink[1] = 0.982 * this.bowPink[1] + w * 0.038;
        this.bowPink[2] = 0.940 * this.bowPink[2] + w * 0.052;
        bowSig = (this.bowPink[0] + this.bowPink[1] + this.bowPink[2]) * this.bowAmount * 0.28;
      }
      const srcL = (inL ? inL[i] : 0) + exc + bowSig;
      const srcR = (inR ? inR[i] : (inL ? inL[i] : 0)) + exc + bowSig;
      dL[i] = srcL;
      if (dR !== dL) dR[i] = srcR;

      const absIn = Math.max(Math.abs(srcL), Math.abs(srcR));
      if (absIn > this.inPeak) this.inPeak = absIn;

      if (mL) {
        let sumL = 0;
        let sumR = 0;
        for (let m = 0; m < NUM_MODES; m++) {
          const b0 = this.b0[m];
          const a1 = this.a1[m];
          const a2 = this.a2[m];
          const yL = b0 * (srcL - this.x2L[m]) - a1 * this.y1L[m] - a2 * this.y2L[m];
          this.x2L[m] = this.x1L[m]; this.x1L[m] = srcL;
          this.y2L[m] = this.y1L[m]; this.y1L[m] = yL;

          const yR = b0 * (srcR - this.x2R[m]) - a1 * this.y1R[m] - a2 * this.y2R[m];
          this.x2R[m] = this.x1R[m]; this.x1R[m] = srcR;
          this.y2R[m] = this.y1R[m]; this.y1R[m] = yR;

          const a = this.amp[m];
          sumL += (yL * this.panL[m] + yR * (1 - this.panL[m])) * a;
          sumR += (yR * this.panR[m] + yL * (1 - this.panR[m])) * a;
        }

        this.lpStateL += lpCoeff * (sumL - this.lpStateL);
        this.lpStateR += lpCoeff * (sumR - this.lpStateR);
        const outL = Math.tanh(this.lpStateL * this.resonanceGain);
        const outR = Math.tanh(this.lpStateR * this.resonanceGain);
        mL[i] = outL;
        if (mR !== mL) mR[i] = outR;

        const absOut = Math.max(Math.abs(outL), Math.abs(outR));
        if (absOut > this.outPeak) this.outPeak = absOut;
      }
    }

    this.meterCounter += dL.length;
    if (this.meterCounter >= 2048) {
      this.port.postMessage({ type: 'meters', inPeak: this.inPeak, outPeak: this.outPeak });
      this.meterCounter = 0;
      this.inPeak = 0;
      this.outPeak = 0;
    }

    return true;
  }
}

registerProcessor('sayr-body-processor', SayrBodyProcessor);
