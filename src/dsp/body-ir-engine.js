/**
 * body-ir-engine.js (v1.0.0) — Sintetizador híbrido de Impulse Response (IR):
 *   1. Banco Modal (16 ressonadores biquad bandpass em paralelo por geometria e material)
 *   2. Difusor Allpass de 4 estágios em série na entrada da FDN de 8 canais (Householder)
 *   3. Predelay (0–80 ms), Stereo Width (M/S), Tilt EQ (-6..+6 dB), RMS calibrado e RT60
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
  wood: { label: 'Madeira (Cedro)', qScale: 24, hfAbsorb: 0.56, baseDecay: 0.58, brightness: 0.45, modeTilt: -0.35 },
  glass: { label: 'Vidro Cristal', qScale: 84, hfAbsorb: 0.08, baseDecay: 0.94, brightness: 0.94, modeTilt: 0.55 },
  brass: { label: 'Latão Metálico', qScale: 68, hfAbsorb: 0.16, baseDecay: 0.89, brightness: 0.86, modeTilt: 0.35 },
  stone: { label: 'Pedra (Câmara)', qScale: 34, hfAbsorb: 0.32, baseDecay: 0.88, brightness: 0.62, modeTilt: -0.15 },
  ceramic: { label: 'Cerâmica (Vaso)', qScale: 52, hfAbsorb: 0.38, baseDecay: 0.68, brightness: 0.58, modeTilt: 0.12 }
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

function computeRawModesForGeometry(geometry, x, y, z, matShift) {
  const modes = [];
  if (geometry === 'membrane') {
    const f0 = Math.max(55, Math.min(420, (175 / Math.max(x, y)) * matShift));
    for (let i = 0; i < 16; i++) modes.push(f0 * BESSEL_RATIOS[i]);
  } else if (geometry === 'plate') {
    const f0 = Math.max(65, Math.min(520, (145 / (x * y)) * matShift));
    for (let m = 1; m <= 4; m++) {
      for (let n = 1; n <= 4; n++) modes.push(f0 * ((m / x) ** 2 + (n / y) ** 2) * 0.45);
    }
  } else if (geometry === 'tube') {
    const f0 = Math.max(55, Math.min(380, (SPEED_OF_SOUND / (2 * x)) * matShift));
    for (let k = 1; k <= 16; k++) modes.push(f0 * k * (1 + 0.0045 * k * k));
  } else {
    const raw = [];
    for (let l = 0; l <= 3; l++) {
      for (let m = 0; m <= 3; m++) {
        for (let n = 0; n <= 2; n++) {
          if (l === 0 && m === 0 && n === 0) continue;
          raw.push((SPEED_OF_SOUND / 2) * Math.sqrt((l / x) ** 2 + (m / y) ** 2 + (n / z) ** 2) * matShift);
        }
      }
    }
    raw.sort((a, b) => a - b);
    for (let i = 0; i < 16; i++) modes.push(raw[i] || 220 * (i + 1));
  }
  return modes;
}

export function computeModalFrequencies(params) {
  const {
    geometry = 'cavity',
    blendGeometry = 'none',
    morph = 0,
    abstraction = 0,
    dimX = 1.2,
    dimY = 0.8,
    dimZ = 0.5,
    material = 'wood'
  } = params;
  const x = Math.max(0.15, dimX);
  const y = Math.max(0.15, dimY);
  const z = Math.max(0.15, dimZ);
  const matShift = material === 'glass' ? 1.65 : material === 'brass' ? 1.38 : material === 'ceramic' ? 1.18 : material === 'stone' ? 0.84 : 1.0;

  const modesA = computeRawModesForGeometry(geometry, x, y, z, matShift);
  const mAmt = Math.max(0, Math.min(1, Number(morph) || 0));
  const absAmt = Math.max(0, Math.min(1, Number(abstraction) || 0));

  let modes = modesA;
  if (mAmt > 0.001 && blendGeometry && blendGeometry !== 'none' && blendGeometry !== geometry) {
    const modesB = computeRawModesForGeometry(blendGeometry, x, y, z, matShift);
    modes = modesA.map((fa, i) => {
      const fb = modesB[i] || fa;
      return Math.pow(fa, 1 - mAmt) * Math.pow(fb, mAmt);
    });
  }

  if (absAmt > 0.001) {
    const phi = 2.399963229728653;
    modes = modes.map((f, i) => {
      const warp = 1 + absAmt * 0.34 * Math.sin((i + 1) * phi + absAmt * Math.PI);
      const lift = 1 + absAmt * 0.12 * Math.cos((i + 0.5) * 1.6180339);
      return f * warp * lift;
    });
  }

  return modes.map((f) => Math.max(48, Math.min(13500, f)));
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
    const target = startVal * 0.1;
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
    blendGeometry = 'none',
    morph = 0,
    abstraction = 0,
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
    shimmer = 0,
    combDepth = 0,
    dispersion = 0,
    drive = 0,
    modulation = 0,
    swell = 0,
    srcX = 0,
    lisX = 0,
    normalize = true,
    normMode = 'rms'
  } = params;

  const mat = MATERIAL_PROFILES[material] || MATERIAL_PROFILES.wood;
  const dur = Math.max(0.2, Math.min(6.0, durationSec));
  const predelayFrames = Math.max(0, Math.min(Math.floor(sampleRate * 0.08), Math.floor((predelayMs / 1000) * sampleRate)));
  const numFrames = Math.floor(dur * sampleRate);
  const outL = new Float32Array(numFrames);
  const outR = new Float32Array(numFrames);

  const freqs = computeModalFrequencies({ geometry, blendGeometry, morph, abstraction, dimX, dimY, dimZ, material });
  const modalGain = 1 - mix * 0.78;
  const fdnGain = mix;

  if (modalGain > 0.001) {
    const twoPi = 2 * Math.PI;
    const absAmt = Math.max(0, Math.min(1, Number(abstraction) || 0));
    for (let m = 0; m < freqs.length; m++) {
      const f = freqs[m];
      if (f >= sampleRate * 0.44) continue;
      const w0 = (twoPi * f) / sampleRate;
      const q = Math.max(8, mat.qScale * (1.3 - damping * 0.85) / (1 + m * 0.06));
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      const a1 = (-2 * Math.cos(w0)) / a0;
      const a2 = (1 - alpha) / a0;
      const nb0 = (q * alpha) / a0;
      const spectralSlope = Math.pow((m + 1) / freqs.length, -(mat.modeTilt || 0));
      const modeAmp = (1 / (1 + m * 0.14)) * (0.4 + brightness * 0.9) * spectralSlope * modalGain * 0.45;
      const panL = m % 2 === 0 ? 0.85 : 0.48;
      const panR = m % 2 === 0 ? 0.48 : 0.85;
      const shimmerRate = (twoPi * (1.8 + m * 0.73)) / sampleRate;

      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < numFrames; i++) {
        const x0 = i === 0 ? 1.0 : 0.0;
        const y0 = nb0 * (x0 - x2) - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x0;
        y2 = y1; y1 = y0;
        if (absAmt > 0.001) {
          const ph = i * shimmerRate + m * 1.13;
          const modL = 1 + absAmt * 0.28 * Math.sin(ph);
          const modR = 1 + absAmt * 0.28 * Math.cos(ph * 1.17);
          outL[i] += y0 * modeAmp * panL * modL;
          outR[i] += y0 * modeAmp * panR * modR;
        } else {
          outL[i] += y0 * modeAmp * panL;
          outR[i] += y0 * modeAmp * panR;
        }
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
    const lpCoeff = Math.max(0.06, Math.min(0.96, brightness * (1 - mat.hfAbsorb * 0.72)));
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

  // Material spectral signature shaping (ensures unmistakable acoustic contrast)
  const matTiltDb = (mat.modeTilt || 0) * 7.5 + tiltDb;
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
  if (Math.abs(matTiltDb) > 0.05) {
    const clampedTilt = Math.max(-10, Math.min(10, matTiltDb));
    const hiGain = Math.pow(10, clampedTilt / 28);
    const loGain = Math.pow(10, -clampedTilt / 28);
    const lpA = 1 - Math.exp((-2 * Math.PI * 1100) / sampleRate);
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

  // v1.5.0 Spectral Alchemy FX Chain (all bypassed cleanly when 0)
  const shimAmt = Math.max(0, Math.min(1, Number(shimmer) || 0));
  if (shimAmt > 0.001) {
    const twoPi = 2 * Math.PI;
    const octCount = Math.min(8, freqs.length);
    for (let m = 0; m < octCount; m++) {
      for (const ratio of [2.0, 1.5]) {
        const sf = freqs[m] * ratio;
        if (sf >= sampleRate * 0.44) continue;
        const w = (twoPi * sf) / sampleRate;
        const decay = Math.exp(-3.2 / Math.max(0.25, dur * sampleRate * (ratio === 2.0 ? 0.92 : 0.72)));
        const amp = shimAmt * (ratio === 2.0 ? 0.14 : 0.08) / (1 + m * 0.22);
        const pL = (m + (ratio === 2.0 ? 0 : 1)) % 2 === 0 ? 0.9 : 0.42;
        const pR = (m + (ratio === 2.0 ? 0 : 1)) % 2 === 0 ? 0.42 : 0.9;
        let env = 1.0;
        const swellFrames = Math.max(64, Math.floor(sampleRate * 0.09));
        for (let i = 0; i < numFrames; i++) {
          const att = i < swellFrames ? i / swellFrames : 1.0;
          const s = Math.sin(w * i + m * 0.9) * env * att * amp;
          outL[i] += s * pL;
          outR[i] += s * pR;
          env *= decay;
        }
      }
    }
  }

  const combAmt = Math.max(0, Math.min(1, Number(combDepth) || 0));
  if (combAmt > 0.001) {
    const delayL = Math.max(48, Math.min(1800, Math.floor((0.003 + (dimX / 4.0) * 0.024) * sampleRate)));
    const delayR = Math.max(48, Math.min(1800, Math.floor(delayL * (1.03 + (dimY / 4.0) * 0.08))));
    const fb = 0.25 + combAmt * 0.62;
    for (let i = delayL; i < numFrames; i++) outL[i] += outL[i - delayL] * fb;
    for (let i = delayR; i < numFrames; i++) outR[i] += outR[i - delayR] * fb;
  }

  const dispAmt = Math.max(0, Math.min(1, Number(dispersion) || 0));
  if (dispAmt > 0.001) {
    const dispDelays = [53, 97, 163, 251];
    const g = 0.42 + dispAmt * 0.44;
    for (const ch of [outL, outR]) {
      for (let st = 0; st < dispDelays.length; st++) {
        const d = dispDelays[st] + (ch === outR ? 7 : 0);
        const buf = new Float32Array(d);
        let ptr = 0;
        for (let i = 0; i < numFrames; i++) {
          const x = ch[i];
          const y = buf[ptr];
          const v = x + y * g;
          buf[ptr] = v;
          ch[i] = y - v * g;
          ptr = (ptr + 1) % d;
        }
      }
    }
  }

  const drvAmt = Math.max(0, Math.min(1, Number(drive) || 0));
  if (drvAmt > 0.001) {
    const pre = 1 + drvAmt * 8.5;
    const invNorm = 1 / Math.tanh(pre);
    for (let i = 0; i < numFrames; i++) {
      outL[i] = Math.tanh(outL[i] * pre + drvAmt * 0.08) * invNorm;
      outR[i] = Math.tanh(outR[i] * pre - drvAmt * 0.08) * invNorm;
    }
  }

  const modAmt = Math.max(0, Math.min(1, Number(modulation) || 0));
  if (modAmt > 0.001) {
    const rate = (2 * Math.PI * (1.2 + modAmt * 5.8)) / sampleRate;
    for (let i = 0; i < numFrames; i++) {
      const ph = i * rate;
      const mL = 1 - modAmt * 0.36 + modAmt * 0.36 * Math.sin(ph);
      const mR = 1 - modAmt * 0.36 + modAmt * 0.36 * Math.cos(ph * 1.13);
      outL[i] *= mL;
      outR[i] *= mR;
    }
  }

  const swlAmt = Math.max(0, Math.min(1, Number(swell) || 0));
  if (swlAmt > 0.001) {
    const swFrames = Math.max(32, Math.floor(numFrames * swlAmt * 0.45));
    for (let i = 0; i < swFrames; i++) {
      const u = i / swFrames;
      const env = u * u * (3 - 2 * u);
      outL[i] *= env;
      outR[i] *= env;
    }
  }

  // v2.0 Spatial Emitter/Listener ITD & ILD (neutral when srcX === lisX)
  const spatialDelta = Math.max(-1, Math.min(1, (Number(srcX) || 0) - (Number(lisX) || 0)));
  if (Math.abs(spatialDelta) > 0.01) {
    const itdFrames = Math.min(Math.floor(sampleRate * 0.0022), Math.floor(Math.abs(spatialDelta) * sampleRate * 0.0018));
    const ildL = spatialDelta < 0 ? 1.0 : Math.max(0.55, 1.0 - spatialDelta * 0.38);
    const ildR = spatialDelta > 0 ? 1.0 : Math.max(0.55, 1.0 + spatialDelta * 0.38);
    if (spatialDelta > 0 && itdFrames > 0) {
      for (let i = numFrames - 1; i >= itdFrames; i--) outL[i] = outL[i - itdFrames] * ildL;
      outL.fill(0, 0, itdFrames);
      for (let i = 0; i < numFrames; i++) outR[i] *= ildR;
    } else if (spatialDelta < 0 && itdFrames > 0) {
      for (let i = numFrames - 1; i >= itdFrames; i--) outR[i] = outR[i - itdFrames] * ildR;
      outR.fill(0, 0, itdFrames);
      for (let i = 0; i < numFrames; i++) outL[i] *= ildL;
    }
  }

  if (reverseIr) {
    outL.reverse();
    outR.reverse();
  }
  if (invertPhase) {
    for (let i = 0; i < numFrames; i++) { outL[i] = -outL[i]; outR[i] = -outR[i]; }
  }

  if (predelayFrames > 0 && predelayFrames < numFrames) {
    for (let i = numFrames - 1; i >= predelayFrames; i--) {
      outL[i] = outL[i - predelayFrames];
      outR[i] = outR[i - predelayFrames];
    }
    outL.fill(0, 0, predelayFrames);
    outR.fill(0, 0, predelayFrames);
  }

  const smoothAttack = Math.min(numFrames, Math.floor(sampleRate * 0.0012));
  for (let i = 0; i < smoothAttack; i++) {
    const w = 0.25 + 0.75 * (i / Math.max(1, smoothAttack));
    outL[i] *= w;
    outR[i] *= w;
  }

  // Remove DC offset and measure peak & energy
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

  // Calibrated unity-energy normalization (so ConvolverNode.normalize = false sounds loud & rich!)
  if (normalize && peak > 1e-9) {
    const totalEnergy = Math.sqrt(Math.max(1e-9, sqSum * 0.5));
    let g = 0.88 / peak;
    if (normMode === 'rms') {
      // Target unity convolution gain (~1.15) capped safely below clipping
      g = Math.min(0.92 / peak, 1.15 / Math.max(1e-4, totalEnergy));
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

/**
 * Computes 3-band energy (dB) of a mono signal for deterministic DSP regression testing.
 */
export function measureBandEnergyDb(signal, sampleRate = 48000) {
  const lpLow = 1 - Math.exp((-2 * Math.PI * 350) / sampleRate);
  const lpMid = 1 - Math.exp((-2 * Math.PI * 2400) / sampleRate);
  let sL = 0, sM = 0;
  let eLow = 0, eMid = 0, eHigh = 0;
  for (let i = 0; i < signal.length; i++) {
    const x = signal[i];
    sL += lpLow * (x - sL);
    sM += lpMid * (x - sM);
    const bL = sL;
    const bM = sM - sL;
    const bH = x - sM;
    eLow += bL * bL;
    eMid += bM * bM;
    eHigh += bH * bH;
  }
  const n = Math.max(1, signal.length);
  const toDb = (e) => 10 * Math.log10(Math.max(1e-12, e / n));
  return { lowDb: toDb(eLow), midDb: toDb(eMid), highDb: toDb(eHigh) };
}
