class SayrBodyProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mode = 'none';
    this.remaining = 0;
    this.total = 1;
    this.pink = [0, 0, 0];
    this.pluckDelay = new Float32Array(256);
    this.pluckPtr = 0;
    this.pluckLen = 192;
    this.loopActive = false;
    this.loopTimer = 0;
    this.loopStep = 0;
    this.port.onmessage = (ev) => this.handleMessage(ev.data);
  }

  triggerPluck(freqHz) {
    this.mode = 'pluck';
    this.pluckLen = Math.min(250, Math.max(48, Math.floor(sampleRate / freqHz)));
    for (let i = 0; i < this.pluckLen; i++) this.pluckDelay[i] = Math.random() * 2 - 1;
    this.pluckPtr = 0;
    this.total = Math.floor(sampleRate * 0.55);
    this.remaining = this.total;
  }

  handleMessage(msg) {
    if (!msg) return;
    if (msg.type === 'ping') { this.port.postMessage({ type: 'pong', sampleRate }); return; }
    if (msg.type === 'setLoop') {
      this.loopActive = Boolean(msg.active);
      this.loopTimer = 0;
      return;
    }
    if (msg.type === 'trigger') {
      this.mode = msg.exciter || 'dirac';
      if (this.mode === 'dirac') this.total = 1;
      else if (this.mode === 'plectrum') this.total = Math.floor(sampleRate * 0.012);
      else if (this.mode === 'pink') this.total = Math.floor(sampleRate * 0.08);
      else { this.triggerPluck(220); return; }
      this.remaining = this.total;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const outL = output[0];
    const outR = output[1] || outL;
    const inL = input?.[0];
    const inR = input?.[1] || inL;
    const loopFreqs = [196, 246.94, 293.66, 220];
    const loopInterval = Math.floor(sampleRate * 0.65);

    for (let i = 0; i < outL.length; i++) {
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
        if (this.mode === 'dirac') exc = 0.95;
        else if (this.mode === 'plectrum') exc = Math.sin(progress * Math.PI * 6) * Math.exp(-progress * 5) * 0.85;
        else if (this.mode === 'pink') {
          const w = Math.random() * 2 - 1;
          this.pink[0] = 0.997 * this.pink[0] + w * 0.029;
          this.pink[1] = 0.985 * this.pink[1] + w * 0.032;
          this.pink[2] = 0.950 * this.pink[2] + w * 0.048;
          exc = (this.pink[0] + this.pink[1] + this.pink[2] + w * 0.18) * (1 - progress) * 0.6;
        } else {
          const nextPtr = (this.pluckPtr + 1) % this.pluckLen;
          const s = 0.496 * (this.pluckDelay[this.pluckPtr] + this.pluckDelay[nextPtr]);
          this.pluckDelay[this.pluckPtr] = s;
          this.pluckPtr = nextPtr;
          exc = s * 0.7;
        }
        this.remaining -= 1;
      }

      const dryL = inL ? inL[i] : 0;
      const dryR = inR ? inR[i] : dryL;
      outL[i] = exc + dryL;
      outR[i] = exc + dryR;
    }
    return true;
  }
}

registerProcessor('sayr-body-processor', SayrBodyProcessor);
