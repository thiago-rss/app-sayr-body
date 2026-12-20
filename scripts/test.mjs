import test from 'node:test';
import assert from 'node:assert/strict';
import { synthesizeBodyIRChannels } from '../src/dsp/body-ir-engine.js';
import { encodeWavArrayBufferFromChannels } from '../src/core/wav-encoder.js';

test('body-ir-engine: Allpass+FDN, Peak vs RMS, decaimento espectral 3 bandas e WAV 24-bit', () => {
  for (const normMode of ['peak', 'rms']) {
    const { left, right, sampleRate, freqs, spectralDecay } = synthesizeBodyIRChannels({
      geometry: 'cavity',
      material: 'wood',
      dimX: 1.4,
      dimY: 0.9,
      dimZ: 0.6,
      durationSec: 0.5,
      mix: 0.6,
      normalize: true,
      normMode
    }, 48000);

    assert.equal(sampleRate, 48000);
    assert.equal(left.length, 24000);
    assert.equal(freqs.length, 16);
    assert.equal(spectralDecay.low.length, 24);
    assert.equal(spectralDecay.mid.length, 24);
    assert.equal(spectralDecay.high.length, 24);

    let sum = 0;
    let peak = 0;
    for (let i = 0; i < left.length; i++) {
      assert.ok(Number.isFinite(left[i]) && Number.isFinite(right[i]));
      sum += left[i];
      peak = Math.max(peak, Math.abs(left[i]));
    }
    assert.ok(Math.abs(sum / left.length) < 1e-4);
    assert.ok(peak > 0.05 && peak <= 1.0);

    const ab = encodeWavArrayBufferFromChannels([left, right], sampleRate, { bitDepth: 24 });
    assert.equal(ab.byteLength, 44 + left.length * 2 * 3);
  }
});
