import { initSayrShell } from './ui/sayr-shell.js';
import { encodeWavArrayBufferFromChannels, triggerBlobDownload } from './core/wav-encoder.js';
import { synthesizeBodyIRChannels } from './dsp/body-ir-engine.js';
import { BODY_DEMO_PRESETS } from './dsp/body-demo-presets.js';
import { BodyCanvasView } from './ui/body-canvas.js';

const APP_SLUG = 'sayr-body';
const SESSION_KEY = 'sayr-body:session:v1';
let sessionSaveTimer = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[SW] Registro falhou:', err);
    });
  });
}

const params = {
  geometry: 'cavity',
  material: 'wood',
  dimX: 1.2,
  dimY: 0.8,
  dimZ: 0.5,
  damping: 0.35,
  brightness: 0.65,
  mix: 0.5,
  durationSec: 1.6,
  predelayMs: 0,
  stereoWidth: 0.85,
  tiltDb: 0,
  lowCutHz: 20,
  reverseIr: false,
  invertPhase: false,
  normalize: true,
  normMode: 'peak'
};

let audioCtx = null;
let workletNode = null;
let convolverNode = null;
let dryGain = null;
let wetGain = null;
let masterGain = null;
let trimDb = 0;
let micStream = null;
let micSource = null;
let userBufferSource = null;
let currentIR = null;
let currentIRData = null;
let currentFreqs = [];
let currentSpectral = null;
let regenTimer = null;
let wetAmount = 0.8;
let bypass = false;
let loopOn = false;

const canvasView = new BodyCanvasView(document.getElementById('primary-canvas'), {
  onStrike: () => { triggerExciter('pluck'); },
  onSculpt: (dx, dy) => {
    params.dimX = Number(Math.max(0.2, Math.min(4.0, params.dimX + dx)).toFixed(1));
    params.dimY = Number(Math.max(0.2, Math.min(4.0, params.dimY + dy)).toFixed(1));
    syncUIFromParams();
    scheduleRegenerate();
  }
});
const elStatus = document.getElementById('status-pill');
const btnAudio = document.getElementById('btn-audio-toggle');
const btnExport = document.getElementById('btn-export');
const btnMic = document.getElementById('btn-mic');
const btnLoop = document.getElementById('btn-loop');
const btnRandBody = document.getElementById('btn-rand-body');
const btnAbSlot = document.getElementById('btn-ab-slot');
const btnReverseIr = document.getElementById('btn-reverse-ir');
const btnInvertPhase = document.getElementById('btn-invert-phase');
const btnBypass = document.getElementById('btn-bypass');
const btnViewMode = document.getElementById('btn-view-mode');
const selDemoPreset = document.getElementById('sel-demo-preset');
const selDrySample = document.getElementById('sel-dry-sample');
const btnStopSample = document.getElementById('btn-stop-sample');
const selGeometry = document.getElementById('sel-geometry');
const selMaterial = document.getElementById('sel-material');
const selNorm = document.getElementById('sel-norm');
const selBitDepth = document.getElementById('sel-bitdepth');
const inpDryAudio = document.getElementById('inp-dry-audio');
const btnExportPack = document.getElementById('btn-export-pack');
const inpSayrPack = document.getElementById('inp-sayrpack');

function setStatus(t) { if (elStatus) elStatus.textContent = t; }

function saveSessionDebounced() {
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ params, wetAmount, trimDb }));
    } catch { /* ignore storage quota/privacy errors */ }
  }, 250);
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved?.params && typeof saved.params === 'object') {
      Object.assign(params, saved.params);
    }
    if (typeof saved?.wetAmount === 'number' && Number.isFinite(saved.wetAmount)) {
      wetAmount = Math.max(0, Math.min(1, saved.wetAmount));
      if (rngWet) rngWet.value = String(wetAmount);
      if (valWet) valWet.textContent = `${Math.round(wetAmount * 100)}%`;
    }
    if (typeof saved?.trimDb === 'number' && Number.isFinite(saved.trimDb)) {
      trimDb = Math.max(-12, Math.min(6, saved.trimDb));
      if (rngTrim) rngTrim.value = String(trimDb);
      if (valTrim) valTrim.textContent = `${trimDb >= 0 ? '+' : ''}${trimDb.toFixed(1)} dB`;
    }
    syncUIFromParams();
  } catch { /* ignore corrupted session */ }
}

function updateRoutingGains() {
  if (!dryGain || !wetGain) return;
  if (bypass) {
    dryGain.gain.value = 1.0;
    wetGain.gain.value = 0.0;
  } else {
    dryGain.gain.value = Math.cos(wetAmount * Math.PI * 0.5);
    wetGain.gain.value = Math.sin(wetAmount * Math.PI * 0.5) * 1.25;
  }
}

function syncIRToConvolver() {
  if (!audioCtx || !convolverNode) return;
  if (!currentIRData || currentIRData.sampleRate !== audioCtx.sampleRate) {
    regenerateIR();
    return;
  }
  const buf = audioCtx.createBuffer(2, currentIRData.left.length, audioCtx.sampleRate);
  buf.copyToChannel(currentIRData.left, 0);
  buf.copyToChannel(currentIRData.right, 1);
  currentIR = buf;
  convolverNode.buffer = currentIR;
}

async function ensureAudio() {
  try {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx({ latencyHint: 'interactive' });
      await audioCtx.audioWorklet.addModule('./src/dsp/sayr-body-processor.js');
      workletNode = new AudioWorkletNode(audioCtx, 'sayr-body-processor', {
        numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]
      });
      convolverNode = audioCtx.createConvolver();
      convolverNode.normalize = true;
      dryGain = audioCtx.createGain();
      wetGain = audioCtx.createGain();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = Math.pow(10, trimDb / 20);
      updateRoutingGains();

      workletNode.connect(dryGain);
      dryGain.connect(masterGain);
      workletNode.connect(convolverNode);
      convolverNode.connect(wetGain);
      wetGain.connect(masterGain);
      masterGain.connect(audioCtx.destination);
      syncIRToConvolver();
    }
    if (audioCtx.state !== 'running') await audioCtx.resume();
    btnAudio.textContent = 'Pausar Áudio';
  } catch (err) {
    console.error('[sayr-body] Erro ao inicializar áudio:', err);
    setStatus('Erro de áudio: ' + (err?.message || 'ver console'));
    throw err;
  }
}

async function regenerateIR() {
  setStatus('Sintetizando IR...');
  const sr = audioCtx ? audioCtx.sampleRate : 48000;
  const res = synthesizeBodyIRChannels(params, sr);
  currentIRData = { left: res.left, right: res.right, sampleRate: res.sampleRate };
  currentFreqs = res.freqs;
  currentSpectral = res.spectralDecay;
  if (audioCtx && convolverNode) {
    const buf = audioCtx.createBuffer(2, res.left.length, audioCtx.sampleRate);
    buf.copyToChannel(res.left, 0);
    buf.copyToChannel(res.right, 1);
    currentIR = buf;
    convolverNode.buffer = currentIR;
  } else {
    currentIR = currentIRData;
  }
  canvasView.draw(params, currentIRData, currentFreqs, currentSpectral);
  saveSessionDebounced();
  setStatus(`RT60 L${res.rt60Bands.low.toFixed(1)} M${res.rt60Bands.mid.toFixed(1)} H${res.rt60Bands.high.toFixed(1)}s`);
}

function scheduleRegenerate() {
  canvasView.draw(params, currentIR, currentFreqs, currentSpectral);
  clearTimeout(regenTimer);
  regenTimer = setTimeout(() => regenerateIR().catch((err) => console.error(err)), 90);
}

async function triggerExciter(exciter) {
  await ensureAudio();
  if (!currentIR) await regenerateIR();
  workletNode.port.postMessage({ type: 'trigger', exciter });
}

const rangeBindings = [
  ['rng-x', 'val-x', 'dimX', (v) => v.toFixed(1)],
  ['rng-y', 'val-y', 'dimY', (v) => v.toFixed(1)],
  ['rng-z', 'val-z', 'dimZ', (v) => v.toFixed(1)],
  ['rng-damp', 'val-damp', 'damping', (v) => `${Math.round(v * 100)}%`],
  ['rng-bright', 'val-bright', 'brightness', (v) => `${Math.round(v * 100)}%`],
  ['rng-mix', 'val-mix', 'mix', (v) => `${Math.round(v * 100)}%`],
  ['rng-dur', 'val-dur', 'durationSec', (v) => `${v.toFixed(1)}s`],
  ['rng-predelay', 'val-predelay', 'predelayMs', (v) => `${Math.round(v)} ms`],
  ['rng-width', 'val-width', 'stereoWidth', (v) => `${Math.round(v * 100)}%`],
  ['rng-tilt', 'val-tilt', 'tiltDb', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ['rng-lowcut', 'val-lowcut', 'lowCutHz', (v) => `${Math.round(v)} Hz`]
];

function syncUIFromParams() {
  selGeometry.value = params.geometry;
  selMaterial.value = params.material;
  selNorm.value = params.normMode;
  for (const [id, valId, key, fmt] of rangeBindings) {
    document.getElementById(id).value = String(params[key]);
    document.getElementById(valId).textContent = fmt(params[key]);
  }
  if (btnReverseIr) { btnReverseIr.classList.toggle('is-active', Boolean(params.reverseIr)); btnReverseIr.setAttribute('aria-pressed', String(Boolean(params.reverseIr))); }
  if (btnInvertPhase) { btnInvertPhase.classList.toggle('is-active', Boolean(params.invertPhase)); btnInvertPhase.setAttribute('aria-pressed', String(Boolean(params.invertPhase))); }
}

async function applyDemoPreset(presetId) {
  const preset = BODY_DEMO_PRESETS[presetId];
  if (!preset) return;
  Object.assign(params, {
    geometry: preset.geometry,
    material: preset.material,
    dimX: preset.dimX,
    dimY: preset.dimY,
    dimZ: preset.dimZ,
    damping: preset.damping,
    brightness: preset.brightness,
    mix: preset.mix,
    durationSec: preset.durationSec,
    predelayMs: preset.predelayMs,
    stereoWidth: preset.stereoWidth,
    tiltDb: preset.tiltDb,
    normMode: preset.normMode
  });
  syncUIFromParams();
  await ensureAudio();
  await regenerateIR();
  if (!loopOn) {
    loopOn = true;
    btnLoop.classList.add('is-active');
    btnLoop.setAttribute('aria-pressed', 'true');
    workletNode.port.postMessage({ type: 'setLoop', active: true });
  } else {
    workletNode.port.postMessage({ type: 'trigger', exciter: 'pluck' });
  }
}

selDemoPreset.addEventListener('change', () => {
  if (selDemoPreset.value) applyDemoPreset(selDemoPreset.value);
});

btnAudio.addEventListener('click', async () => {
  if (!audioCtx || audioCtx.state !== 'running') {
    await ensureAudio();
    workletNode?.port.postMessage({ type: 'trigger', exciter: 'pluck' });
  } else {
    await audioCtx.suspend();
    btnAudio.textContent = 'Retomar Áudio';
  }
});

document.getElementById('btn-audition-dirac').addEventListener('click', () => triggerExciter('dirac'));
document.getElementById('btn-audition-pluck').addEventListener('click', () => triggerExciter('pluck'));
document.getElementById('btn-audition-noise').addEventListener('click', () => triggerExciter('pink'));

btnExportPack.addEventListener('click', () => {
  const pack = { schema: 'sayrpack/v3', app: APP_SLUG, version: '0.9.0-rc1', params: { ...params } };
  triggerBlobDownload(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }), `sayr-body-${params.geometry}-${params.material}.sayrpack`);
  setStatus('.sayrpack salvo');
});

inpSayrPack.addEventListener('change', async () => {
  const file = inpSayrPack.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed?.app !== APP_SLUG || !parsed.params) throw new Error('inválido');
    Object.assign(params, parsed.params);
    syncUIFromParams();
    await regenerateIR();
    setStatus('.sayrpack carregado');
  } catch {
    setStatus('.sayrpack inválido');
  } finally {
    inpSayrPack.value = '';
  }
});

window.addEventListener('keydown', (ev) => {
  if (ev.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement?.tagName)) {
    ev.preventDefault();
    triggerExciter('pluck');
  }
});

btnLoop.addEventListener('click', async () => {
  await ensureAudio();
  if (!currentIR) await regenerateIR();
  loopOn = !loopOn;
  btnLoop.classList.toggle('is-active', loopOn);
  btnLoop.setAttribute('aria-pressed', String(loopOn));
  workletNode.port.postMessage({ type: 'setLoop', active: loopOn });
});

let activeSlot = 'A';
const abSnapshots = { A: { ...params }, B: { ...params, geometry: 'plate', material: 'glass', durationSec: 2.4, brightness: 0.88 } };
btnRandBody?.addEventListener('click', () => {
  const geoms = ['cavity', 'plate', 'membrane', 'tube'];
  const mats = ['wood', 'glass', 'brass', 'stone'];
  params.geometry = geoms[Math.floor(Math.random() * geoms.length)];
  params.material = mats[Math.floor(Math.random() * mats.length)];
  params.dimX = Number((0.4 + Math.random() * 3.0).toFixed(1));
  params.dimY = Number((0.4 + Math.random() * 2.6).toFixed(1));
  params.dimZ = Number((0.3 + Math.random() * 2.2).toFixed(1));
  params.damping = Number((0.12 + Math.random() * 0.65).toFixed(2));
  params.brightness = Number((0.25 + Math.random() * 0.72).toFixed(2));
  params.mix = Number((0.15 + Math.random() * 0.75).toFixed(2));
  params.durationSec = Number((0.6 + Math.random() * 3.2).toFixed(1));
  syncUIFromParams();
  regenerateIR();
});

btnAbSlot?.addEventListener('click', () => {
  abSnapshots[activeSlot] = { ...params };
  activeSlot = activeSlot === 'A' ? 'B' : 'A';
  Object.assign(params, abSnapshots[activeSlot]);
  btnAbSlot.textContent = `Corpo: ${activeSlot}`;
  syncUIFromParams();
  regenerateIR();
});

btnReverseIr?.addEventListener('click', () => {
  params.reverseIr = !params.reverseIr;
  syncUIFromParams();
  regenerateIR();
});

btnInvertPhase?.addEventListener('click', () => {
  params.invertPhase = !params.invertPhase;
  syncUIFromParams();
  regenerateIR();
});

btnBypass.addEventListener('click', () => {
  bypass = !bypass;
  btnBypass.classList.toggle('is-active', bypass);
  btnBypass.setAttribute('aria-pressed', String(bypass));
  updateRoutingGains();
  setStatus(bypass ? 'Bypass (Dry)' : 'Convolução Ativa');
});

btnViewMode.addEventListener('click', () => {
  canvasView.viewMode = canvasView.viewMode === 'waveform' ? 'spectrum' : 'waveform';
  btnViewMode.textContent = canvasView.viewMode === 'waveform' ? 'Vista: Onda' : 'Vista: Espectro';
  canvasView.draw(params, currentIR, currentFreqs, currentSpectral);
});

function stopUserSample() {
  if (userBufferSource) {
    try { userBufferSource.stop(); } catch { /* ignore */ }
    userBufferSource.disconnect();
    userBufferSource = null;
  }
}

btnStopSample?.addEventListener('click', () => {
  stopUserSample();
  if (selDrySample) selDrySample.value = '';
  setStatus('Amostra parada');
});

selDrySample?.addEventListener('change', async () => {
  const file = selDrySample.value;
  if (!file) { stopUserSample(); return; }
  try {
    await ensureAudio();
    if (!currentIR) await regenerateIR();
    const res = await fetch(`./assets/samples/${file}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const decoded = await audioCtx.decodeAudioData(await res.arrayBuffer());
    stopUserSample();
    userBufferSource = audioCtx.createBufferSource();
    userBufferSource.buffer = decoded;
    userBufferSource.loop = true;
    userBufferSource.connect(dryGain);
    userBufferSource.connect(convolverNode);
    userBufferSource.start(0);
    setStatus(`Convolvendo: ${file}`);
  } catch {
    setStatus('Erro ao carregar amostra .WAV');
  }
});

inpDryAudio.addEventListener('change', async () => {
  const file = inpDryAudio.files?.[0];
  if (!file) return;
  try {
    await ensureAudio();
    if (!currentIR) await regenerateIR();
    const decoded = await audioCtx.decodeAudioData(await file.arrayBuffer());
    if (userBufferSource) {
      try { userBufferSource.stop(); } catch { /* ignore */ }
      userBufferSource.disconnect();
    }
    userBufferSource = audioCtx.createBufferSource();
    userBufferSource.buffer = decoded;
    userBufferSource.loop = true;
    userBufferSource.connect(dryGain);
    userBufferSource.connect(convolverNode);
    userBufferSource.start(0);
    setStatus(`Convolvendo: ${file.name}`);
  } catch {
    setStatus('Áudio inválido');
  } finally {
    inpDryAudio.value = '';
  }
});

btnMic.addEventListener('click', async () => {
  await ensureAudio();
  if (micStream) {
    micSource?.disconnect();
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null; micSource = null;
    btnMic.classList.remove('is-active');
    setStatus('Mic desligado');
    return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false }
    });
    micSource = audioCtx.createMediaStreamSource(micStream);
    micSource.connect(workletNode);
    btnMic.classList.add('is-active');
    setStatus('Mic ao vivo');
  } catch {
    setStatus('Mic indisponível');
  }
});

btnExport.addEventListener('click', async () => {
  if (!currentIRData) await regenerateIR();
  const bitDepth = Number(selBitDepth.value) || 24;
  const ab = encodeWavArrayBufferFromChannels([currentIRData.left, currentIRData.right], currentIRData.sampleRate, { bitDepth, normalize: false, removeDcOffset: true });
  triggerBlobDownload(new Blob([ab], { type: 'audio/wav' }), `sayr-body-${params.geometry}-${params.material}-${params.normMode}-${bitDepth}bit.wav`);
  setStatus(`WAV ${bitDepth}-bit salvo`);
});

selGeometry.addEventListener('change', () => { params.geometry = selGeometry.value; scheduleRegenerate(); });
selMaterial.addEventListener('change', () => { params.material = selMaterial.value; scheduleRegenerate(); });
selNorm.addEventListener('change', () => { params.normMode = selNorm.value; scheduleRegenerate(); });

const rngTrim = document.getElementById('rng-trim');
const valTrim = document.getElementById('val-trim');
rngTrim?.addEventListener('input', () => {
  trimDb = Number(rngTrim.value) || 0;
  if (valTrim) valTrim.textContent = `${trimDb >= 0 ? '+' : ''}${trimDb.toFixed(1)} dB`;
  if (masterGain) masterGain.gain.value = Math.pow(10, trimDb / 20);
  saveSessionDebounced();
});

const rngWet = document.getElementById('rng-wet');
const valWet = document.getElementById('val-wet');
rngWet.addEventListener('input', () => {
  wetAmount = Number(rngWet.value);
  valWet.textContent = `${Math.round(wetAmount * 100)}%`;
  updateRoutingGains();
  saveSessionDebounced();
});

for (const [id, valId, key, fmt] of rangeBindings) {
  const input = document.getElementById(id);
  const label = document.getElementById(valId);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    params[key] = v;
    label.textContent = fmt(v);
    scheduleRegenerate();
  });
}

window.addEventListener('resize', () => canvasView.draw(params, currentIR, currentFreqs, currentSpectral));
restoreSession();
regenerateIR();
console.info(`[${APP_SLUG}] v0.9.0-rc1 standalone pronto.`);

initSayrShell();
