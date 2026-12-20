/**
 * body-ir-engine.js (v0.3) — Sintetizador híbrido de Impulse Response (IR):
 *   1. Banco Modal (16 ressonadores biquad bandpass em paralelo por geometria e material)
 *   2. Difusor Allpass de 4 estágios em série na entrada da FDN de 8 canais (Householder)
 *   3. Predelay (0–80 ms), Stereo Width (M/S), Tilt EQ (-6..+6 dB), Peak/RMS e estimativa RT60
 */

const SPEED_OF_SOUND = 343;
const PRIMES = [
  149, 191, 239, 293, 353, 419, 487, 563,
  641, 727, 821, 919, 1021, 1129, 1249, 1373,
  1511, 1657, 1811, 1979, 2153, 2339, 2539, 2749,
  2971, 3203, 3449, 3709, 3989, 4283, 4591, 4919
];

const ALLPASS_DELAYS = [89, 137, 211, 307];

const BESSEL_RATIOS = [
  1.0, 1.593, 2.136, 2.296, 2.653, 2.917, 3.155, 3.500,
  3.600, 3.652, 4.059, 4.154, 4.479, 4.601, 4.903, 5.131
];

export const MATERIAL_PROFILES = {
  wood: { label: 'Madeira', qScale: 28, hfAbsorb: 0.42, baseDecay: 0.65, brightness: 0.55 },
  glass: { label: 'Vidro', qScale: 78, hfAbsorb: 0.14, baseDecay: 0.92, brightness: 0.88 },
  brass: { label: 'Latão', qScale: 64, hfAbsorb: 0.22, baseDecay: 0.88, brightness: 0.82 },
  stone: { label: 'Pedra', qScale: 42, hfAbsorb: 0.28, baseDecay: 0.84, brightness: 0.68 }
};

function nearestPrime(target) {
  let best = PRIMES[0];
  let bestErr = Infinity;
  for (const p of PRIMES) {
    const err = Math.abs(p - target);
    if (err < bestErr) { bestErr = err; best = p; }
  }
  return best;
}

export function computeModalFrequencies(params) {
  const { geometry = 'cavity', dimX = 1.2, dimY = 0.8, dimZ = 0.5 } = params;
  const x = Math.max(0.15, dimX);
  const y = Math.max(0.15, dimY);
  const z = Math.max(0.15, dimZ);
  const modes = [];

  if (geometry === 'membrane') {
    const f0 = Math.max(55, Math.min(420, 180 / Math.max(x, y)));
    for (let i = 0; i < 16; i++) modes.push(f0 * BESSEL_RATIOS[i]);
  } else if (geometry === 'plate') {
    const f0 = Math.max(65, Math.min(480, 140 / (x * y)));
    for (let m = 1; m <= 4; m++) {
      for (let n = 1; n <= 4; n++) modes.push(f0 * ((m / x) ** 2 + (n / y) ** 2) * 0.45);
    }
  } else if (geometry === 'tube') {
    const f0 = Math.max(55, Math.min(360, SPEED_OF_SOUND / (2 * x)));
    for (let k = 1; k <= 16; k++) modes.push(f0 * k * (1 + 0.004 * k * k));
  } else {
    const raw = [];
    for (let l = 0; l <= 3; l++) {
      for (let m = 0; m <= 3; m++) {
        for (let n = 0; n <= 2; n++) {
          if (l === 0 && m === 0 && n === 0) continue;
          raw.push((SPEED_OF_SOUND / 2) * Math.sqrt((l / x) ** 2 + (m / y) ** 2 + (n / z) ** 2));
        }
      }
    }
    raw.sort((a, b) => a - b);
    for (let i = 0; i < 16; i++) modes.push(raw[i] || 220 * (i + 1));
  }

  return modes.map((f) => Math.max(45, Math.min(14000, f)));
}

export function computeSpectralDecayBands(monoData, sampleRate = 48000, slices = 24) {
  const n = monoData.length;
  const low = new Float32Array(slices);
  const mid = new Float32Array(slices);
  const high = new Float32Array(slices);
  if (n === 0) return { low, mid, high };

  const lpLowA = 1 - Math.exp((-2 * Math.PI * 350) / sampleRate);
  const lpMidA = 1 - Math.exp((-2 * Math.PI * 2400) / sampleRate);
  let sLow = 0;
  let sMid = 0;
  const sliceLen = Math.max(1, Math.floor(n / slices));

  for (let i = 0; i < n; i++) {
    const x = monoData[i];
    sLow += lpLowA * (x - sLow);
    sMid += lpMidA * (x - sMid);
    const bLow = sLow;
    const bMid = sMid - sLow;
    const bHigh = x - sMid;
    const idx = Math.min(slices - 1, Math.floor(i / sliceLen));
    low[idx] += bLow * bLow;
    mid[idx] += bMid * bMid;
    high[idx] += bHigh * bHigh;
  }

  let maxE = 1e-9;
  for (let s = 0; s < slices; s++) {
    low[s] = Math.sqrt(low[s] / sliceLen);
    mid[s] = Math.sqrt(mid[s] / sliceLen);
    high[s] = Math.sqrt(high[s] / sliceLen);
    maxE = Math.max(maxE, low[s], mid[s], high[s]);
  }
  for (let s = 0; s < slices; s++) {
    low[s] /= maxE;
    mid[s] /= maxE;
    high[s] /= maxE;
  }
  return { low, mid, high };
}

export function estimateBandRT60(spectralDecay, durationSec) {
  const estimate = (arr) => {
    const startVal = Math.max(1e-5, arr[0] || arr[1] || 1);
    const target = startVal * 0.1; // -20 dB point (T20 -> RT60 = 3 * T20)
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] <= target) {
        const t20 = (i / arr.length) * durationSec;
        return Math.min(durationSec * 1.5, Math.max(0.08, t20 * 3));
      }
    }
    return durationSec;
  };
  return {
    low: estimate(spectralDecay.low),
    mid: estimate(spectralDecay.mid),
    high: estimate(spectralDecay.high)
  };
}

export function synthesizeBodyIRChannels(params = {}, sampleRate = 48000) {
  const {
    geometry = 'cavity',
    material = 'wood',
    dimX = 1.2,
    dimY = 0.8,
    dimZ = 0.5,
    damping = 0.35,
    brightness = 0.65,
    mix = 0.5,
    durationSec = 1.6,
    predelayMs = 0,
    stereoWidth = 0.85,
    tiltDb = 0,
    lowCutHz = 20,
    reverseIr = false,
    invertPhase = false,
    normalize = true,
    normMode = 'peak'
  } = params;

  const mat = MATERIAL_PROFILES[material] || MATERIAL_PROFILES.wood;
  const dur = Math.max(0.2, Math.min(6.0, durationSec));
  const predelayFrames = Math.max(0, Math.min(Math.floor(sampleRate * 0.08), Math.floor((predelayMs / 1000) * sampleRate)));
  const numFrames = Math.floor(dur * sampleRate);
  const outL = new Float32Array(numFrames);
  const outR = new Float32Array(numFrames);

  const freqs = computeModalFrequencies({ geometry, dimX, dimY, dimZ });
  const modalGain = 1 - mix;
  const fdnGain = mix;

  if (modalGain > 0.001) {
    const twoPi = 2 * Math.PI;
    for (let m = 0; m < freqs.length; m++) {
      const f = freqs[m];
      if (f >= sampleRate * 0.45) continue;
      const w0 = (twoPi * f) / sampleRate;
      const q = Math.max(8, mat.qScale * (1.25 - damping * 0.85) / (1 + m * 0.08));
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      const a1 = (-2 * Math.cos(w0)) / a0;
      const a2 = (1 - alpha) / a0;
      const nb0 = alpha / a0;
      const modeAmp = (1 / (1 + m * 0.16)) * (0.45 + brightness * 0.85) * (modalGain * 1.85);
      const panL = m % 2 === 0 ? 0.82 : 0.55;
      const panR = m % 2 === 0 ? 0.55 : 0.82;

      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < numFrames; i++) {
        const x0 = i === 0 ? 1.0 : 0.0;
        const y0 = nb0 * (x0 - x2) - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x0;
        y2 = y1; y1 = y0;
        outL[i] += y0 * modeAmp * panL;
        outR[i] += y0 * modeAmp * panR;
      }
    }
  }

  if (fdnGain > 0.001) {
    const apBufs = ALLPASS_DELAYS.map((d) => new Float32Array(d));
    const apPtrs = new Int32Array(ALLPASS_DELAYS.length);
    const apG = 0.62;

    const N = 8;
    const baseDelayMs = Math.max(4, Math.min(45, ((dimX + dimY + dimZ) / 3) * 14));
    const delays = [];
    const lines = [];
    const ptrs = new Int32Array(N);
    const lpStates = new Float32Array(N);

    for (let c = 0; c < N; c++) {
      const pLen = nearestPrime(Math.floor(((baseDelayMs * (1 + c * 0.27)) / 1000) * sampleRate));
      delays.push(pLen);
      lines.push(new Float32Array(pLen));
    }

    const rt60 = Math.max(0.18, dur * (1.05 - damping * 0.55) * mat.baseDecay);
    const avgDelaySec = (delays.reduce((a, b) => a + b, 0) / N) / sampleRate;
    const fbGain = Math.min(0.975, Math.pow(10, (-3 * avgDelaySec) / rt60));
    const lpCoeff = Math.max(0.08, Math.min(0.95, brightness * (1 - mat.hfAbsorb * 0.55)));
    const readBuf = new Float32Array(N);

    for (let i = 0; i < numFrames; i++) {
      const excLen = Math.max(16, Math.floor(sampleRate * 0.002));
      let diffused = i < excLen ? Math.sin((Math.PI * i) / excLen) * 0.42 : 0;
      for (let st = 0; st < ALLPASS_DELAYS.length; st++) {
        const b = apBufs[st];
        const p = apPtrs[st];
        const delayed = b[p];
        const v = diffused + delayed * apG;
        b[p] = v;
        diffused = delayed - v * apG;
        apPtrs[st] = (p + 1) % b.length;
      }

      let sum = 0;
      for (let c = 0; c < N; c++) {
        const raw = lines[c][ptrs[c]];
        lpStates[c] += lpCoeff * (raw - lpStates[c]);
        readBuf[c] = lpStates[c];
        sum += readBuf[c];
      }

      const scale = (2 / N) * sum;
      let lSum = 0, rSum = 0;
      for (let c = 0; c < N; c++) {
        lines[c][ptrs[c]] = (readBuf[c] - scale) * fbGain + (c % 2 === 0 ? diffused : -diffused * 0.72);
        ptrs[c] = (ptrs[c] + 1) % delays[c];
        if (c % 2 === 0) lSum += readBuf[c];
        else rSum += readBuf[c];
      }

      outL[i] += (lSum / 4) * fdnGain;
      outR[i] += (rSum / 4) * fdnGain;
    }
  }

  // Pós-processamento: Low-Cut (High-Pass 1ª ordem) + Tilt EQ (pivot 1 kHz) + Stereo Width (M/S)
  if (lowCutHz > 22) {
    const fc = Math.max(20, Math.min(400, lowCutHz));
    const rc = 1 / (2 * Math.PI * fc);
    const dt = 1 / sampleRate;
    const hpAlpha = rc / (rc + dt);
    let pxL = 0, pyL = 0, pxR = 0, pyR = 0;
    for (let i = 0; i < numFrames; i++) {
      const xL = outL[i], xR = outR[i];
      pyL = hpAlpha * (pyL + xL - pxL);
      pyR = hpAlpha * (pyR + xR - pxR);
      pxL = xL; pxR = xR;
      outL[i] = pyL; outR[i] = pyR;
    }
  }
  if (Math.abs(tiltDb) > 0.05) {
    const clampedTilt = Math.max(-6, Math.min(6, tiltDb));
    const hiGain = Math.pow(10, clampedTilt / 40);
    const loGain = Math.pow(10, -clampedTilt / 40);
    const lpA = 1 - Math.exp((-2 * Math.PI * 1000) / sampleRate);
    let sL = 0, sR = 0;
    for (let i = 0; i < numFrames; i++) {
      sL += lpA * (outL[i] - sL);
      sR += lpA * (outR[i] - sR);
      outL[i] = sL * loGain + (outL[i] - sL) * hiGain;
      outR[i] = sR * loGain + (outR[i] - sR) * hiGain;
    }
  }

  const width = Math.max(0, Math.min(1.5, stereoWidth));
  for (let i = 0; i < numFrames; i++) {
    const mid = 0.5 * (outL[i] + outR[i]);
    const side = 0.5 * (outL[i] - outR[i]) * width;
    outL[i] = mid + side;
    outR[i] = mid - side;
  }

  if (reverseIr) {
    outL.reverse();
    outR.reverse();
  }
  if (invertPhase) {
    for (let i = 0; i < numFrames; i++) { outL[i] = -outL[i]; outR[i] = -outR[i]; }
  }

  // Aplicar Predelay preservando comprimento total
  if (predelayFrames > 0 && predelayFrames < numFrames) {
    for (let i = numFrames - 1; i >= predelayFrames; i--) {
      outL[i] = outL[i - predelayFrames];
      outR[i] = outR[i - predelayFrames];
    }
    outL.fill(0, 0, predelayFrames);
    outR.fill(0, 0, predelayFrames);
  }

  const smoothAttack = Math.min(numFrames, Math.floor(sampleRate * 0.0015));
  for (let i = 0; i < smoothAttack; i++) {
    const w = 0.25 + 0.75 * (i / Math.max(1, smoothAttack));
    outL[i] *= w;
    outR[i] *= w;
  }

  let peak = 0;
  let sqSum = 0;
  for (const ch of [outL, outR]) {
    let sum = 0;
    for (let i = 0; i < numFrames; i++) {
      if (!Number.isFinite(ch[i])) ch[i] = 0;
      sum += ch[i];
    }
    const mean = numFrames > 0 ? sum / numFrames : 0;
    for (let i = 0; i < numFrames; i++) {
      ch[i] -= mean;
      const a = Math.abs(ch[i]);
      if (a > peak) peak = a;
      sqSum += ch[i] * ch[i];
    }
  }

  if (normalize && peak > 1e-9) {
    let g = 0.92 / peak;
    if (normMode === 'rms') {
      const rms = Math.sqrt(sqSum / Math.max(1, numFrames * 2));
      g = Math.min(0.95 / peak, 0.16 / Math.max(1e-6, rms));
    }
    for (let i = 0; i < numFrames; i++) {
      outL[i] *= g;
      outR[i] *= g;
    }
  }

  const spectralDecay = computeSpectralDecayBands(outL, sampleRate, 24);
  const rt60Bands = estimateBandRT60(spectralDecay, dur);
  return { left: outL, right: outR, sampleRate, freqs, spectralDecay, rt60Bands };
}

export async function renderBodyIRBuffer(params, sampleRate = 48000) {
  const res = synthesizeBodyIRChannels(params, sampleRate);
  const offline = new OfflineAudioContext(2, res.left.length, sampleRate);
  const buf = offline.createBuffer(2, res.left.length, sampleRate);
  buf.copyToChannel(res.left, 0);
  buf.copyToChannel(res.right, 1);

  const src = offline.createBufferSource();
  src.buffer = buf;
  src.connect(offline.destination);
  src.start(0);

  return {
    audioBuffer: await offline.startRendering(),
    freqs: res.freqs,
    spectralDecay: res.spectralDecay,
    rt60Bands: res.rt60Bands
  };
}
