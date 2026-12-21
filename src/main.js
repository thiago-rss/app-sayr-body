import { initSayrShell } from './ui/sayr-shell.js';
import { encodeWavArrayBufferFromChannels, triggerBlobDownload } from './core/wav-encoder.js';
import { MasterWavRecorder, SayrSyncBridge, mountStudioPerformanceBar } from './core/sayr-studio-bridge.js';
import { Binaural3DStage, LiveAudioInput, exportSfzBundle, mountWave4SuiteBridge, quantizeFreqToScalaTable } from './core/sayr-wave4-engine.js';
import { synthesizeBodyIRChannels, computeModalFrequencies, MATERIAL_PROFILES } from './dsp/body-ir-engine.js';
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

const syncBridge = new SayrSyncBridge(APP_SLUG);
const syncChannel = syncBridge.channel;
const masterRecorder = new MasterWavRecorder(APP_SLUG);
const binauralStage = new Binaural3DStage();
const liveInput = new LiveAudioInput();

const params = {
  geometry: 'cavity',
  blendGeometry: 'none',
  morph: 0,
  abstraction: 0,
  material: 'wood',
  dimX: 1.2,
  dimY: 0.8,
  dimZ: 0.5,
  damping: 0.35,
  brightness: 0.65,
  mix: 0.45,
  resonance: 1.0,
  durationSec: 1.6,
  predelayMs: 0,
  stereoWidth: 0.85,
  tiltDb: 0,
  lowCutHz: 20,
  reverseIr: false,
  invertPhase: false,
  shimmer: 0,
  combDepth: 0,
  dispersion: 0,
  drive: 0,
  modulation: 0,
  swell: 0,
  srcX: 0,
  lisX: 0,
  bowAmount: 0,
  chimeraLfo: 0,
  freeze: false,
  normalize: true,
  normMode: 'rms',
  tuningTableHz: null,
  tuningRefHz: 440,
  tuningName: null
};

let audioCtx = null;
let workletNode = null;
let convA = null;
let convB = null;
let convGainA = null;
let convGainB = null;
let activeConv = 'A';
let modalGainNode = null;
let convBusGain = null;
let dryGain = null;
let wetGain = null;
let masterGain = null;
let dryAnalyser = null;
let wetAnalyser = null;
let dryBins = null;
let wetBins = null;
let trimDb = 0;
let micStream = null;
let micSource = null;
let userBufferSource = null;
let currentIR = null;
let currentIRData = null;
let currentFreqs = [];
let currentSpectral = null;
let regenTimer = null;
let wetAmount = 0.85;
let bypass = false;
let loopOn = false;
let animActive = false;

const canvasView = new BodyCanvasView(document.getElementById('primary-canvas'), {
  onStrike: () => { triggerExciter('pluck'); },
  onSculpt: (dx, dy) => {
    params.dimX = Number(Math.max(0.2, Math.min(4.0, params.dimX + dx)).toFixed(1));
    params.dimY = Number(Math.max(0.2, Math.min(4.0, params.dimY + dy)).toFixed(1));
    syncUIFromParams();
    pushLiveModalParams();
    scheduleRegenerate();
  }
});

const elStatus = document.getElementById('status-pill');
const elVuIn = document.getElementById('vu-in');
const elVuOut = document.getElementById('vu-out');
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
const selBlendGeom = document.getElementById('sel-blend-geom');
const selNorm = document.getElementById('sel-norm');
const selBitDepth = document.getElementById('sel-bitdepth');
const inpDryAudio = document.getElementById('inp-dry-audio');
const btnExportPack = document.getElementById('btn-export-pack');
const inpSayrPack = document.getElementById('inp-sayrpack');
const geomButtons = Array.from(document.querySelectorAll('#geom-pills button[data-geom]'));
const matButtons = Array.from(document.querySelectorAll('#mat-pills button[data-mat]'));

function setStatus(t) { if (elStatus) elStatus.textContent = t; }

function saveSessionDebounced() {
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ params, wetAmount, trimDb }));
    } catch { /* ignore */ }
  }, 250);
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved?.params && typeof saved.params === 'object') Object.assign(params, saved.params);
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
  } catch { /* ignore */ }
}

function pushLiveModalParams() {
  if (!workletNode) return;
  let freqs = computeModalFrequencies(params);
  if (Array.isArray(params.tuningTableHz) && params.tuningTableHz.length === 128) {
    const scaleRatio = (params.tuningRefHz || 440) / 440;
    freqs = freqs.map((f) => quantizeFreqToScalaTable(f * scaleRatio, params.tuningTableHz));
  }
  const mat = MATERIAL_PROFILES[params.material] || MATERIAL_PROFILES.wood;
  workletNode.port.postMessage({
    type: 'setBody',
    freqs,
    qScale: mat.qScale,
    damping: params.damping,
    brightness: params.brightness,
    resonance: params.resonance
  });
  updateRoutingGains();
}

function updateRoutingGains() {
  if (!dryGain || !wetGain || !audioCtx) return;
  const now = audioCtx.currentTime;
  if (bypass) {
    dryGain.gain.setTargetAtTime(1.0, now, 0.015);
    wetGain.gain.setTargetAtTime(0.0, now, 0.015);
  } else {
    const dG = Math.cos(wetAmount * Math.PI * 0.5);
    const wG = Math.sin(wetAmount * Math.PI * 0.5);
    dryGain.gain.setTargetAtTime(dG, now, 0.015);
    wetGain.gain.setTargetAtTime(wG, now, 0.015);
  }
  if (modalGainNode && convBusGain) {
    // Modal bank provides immediate live body sculpting; Convolver provides spatial/FDN body tail
    const modalShare = (1 - params.mix * 0.55) * 0.92;
    const convShare = (0.45 + params.mix * 0.85);
    modalGainNode.gain.setTargetAtTime(modalShare, now, 0.02);
    convBusGain.gain.setTargetAtTime(convShare, now, 0.02);
  }
}

function swapConvolverBuffer(audioBuffer) {
  if (!audioCtx || !convA || !convB || !convGainA || !convGainB) return;
  const now = audioCtx.currentTime;
  const fade = 0.035;
  if (activeConv === 'A') {
    convB.buffer = audioBuffer;
    convGainA.gain.cancelScheduledValues(now);
    convGainB.gain.cancelScheduledValues(now);
    convGainA.gain.setValueAtTime(convGainA.gain.value, now);
    convGainB.gain.setValueAtTime(convGainB.gain.value, now);
    convGainA.gain.linearRampToValueAtTime(0, now + fade);
    convGainB.gain.linearRampToValueAtTime(1, now + fade);
    activeConv = 'B';
  } else {
    convA.buffer = audioBuffer;
    convGainA.gain.cancelScheduledValues(now);
    convGainB.gain.cancelScheduledValues(now);
    convGainA.gain.setValueAtTime(convGainA.gain.value, now);
    convGainB.gain.setValueAtTime(convGainB.gain.value, now);
    convGainB.gain.linearRampToValueAtTime(0, now + fade);
    convGainA.gain.linearRampToValueAtTime(1, now + fade);
    activeConv = 'A';
  }
}

function startLiveSpectrumLoop() {
  if (animActive) return;
  animActive = true;
  const tick = () => {
    if (!animActive) return;
    if (dryAnalyser && wetAnalyser && canvasView.viewMode === 'live') {
      dryAnalyser.getByteFrequencyData(dryBins);
      wetAnalyser.getByteFrequencyData(wetBins);
      canvasView.setLiveSpectrum(dryBins, wetBins);
      canvasView.draw(params, currentIRData, currentFreqs, currentSpectral);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

async function ensureAudio() {
  try {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx({ latencyHint: 'interactive' });
      await audioCtx.audioWorklet.addModule('./src/dsp/sayr-body-processor.js');
      workletNode = new AudioWorkletNode(audioCtx, 'sayr-body-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 2,
        outputChannelCount: [2, 2]
      });

      workletNode.port.onmessage = (ev) => {
        if (ev.data?.type === 'meters') {
          if (elVuIn) elVuIn.style.width = `${Math.min(100, Math.round(ev.data.inPeak * 125))}%`;
          if (elVuOut) elVuOut.style.width = `${Math.min(100, Math.round(ev.data.outPeak * 125))}%`;
        }
      };

      convA = audioCtx.createConvolver();
      convB = audioCtx.createConvolver();
      convA.normalize = false;
      convB.normalize = false;
      convGainA = audioCtx.createGain();
      convGainB = audioCtx.createGain();
      convGainA.gain.value = 1;
      convGainB.gain.value = 0;

      convBusGain = audioCtx.createGain();
      modalGainNode = audioCtx.createGain();
      dryGain = audioCtx.createGain();
      wetGain = audioCtx.createGain();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = Math.pow(10, trimDb / 20);

      dryAnalyser = audioCtx.createAnalyser();
      wetAnalyser = audioCtx.createAnalyser();
      dryAnalyser.fftSize = 512;
      wetAnalyser.fftSize = 512;
      dryAnalyser.smoothingTimeConstant = 0.78;
      wetAnalyser.smoothingTimeConstant = 0.78;
      dryBins = new Uint8Array(dryAnalyser.frequencyBinCount);
      wetBins = new Uint8Array(wetAnalyser.frequencyBinCount);

      // Output 0 (Dry + Exciter + External WAV/Mic) -> Dry path + Dual Convolver + Dry Analyser
      workletNode.connect(dryAnalyser, 0);
      workletNode.connect(dryGain, 0);
      dryGain.connect(masterGain);

      workletNode.connect(convA, 0);
      workletNode.connect(convB, 0);
      convA.connect(convGainA);
      convB.connect(convGainB);
      convGainA.connect(convBusGain);
      convGainB.connect(convBusGain);
      convBusGain.connect(wetGain);

      // Output 1 (Live 12-Mode Resonator) -> Wet path
      workletNode.connect(modalGainNode, 1);
      modalGainNode.connect(wetGain);

      wetGain.connect(masterGain);
      masterGain.connect(wetAnalyser);
      const stageOut = binauralStage.attach(audioCtx, masterGain, audioCtx.destination);
      await masterRecorder.attach(audioCtx, stageOut);

      pushLiveModalParams();
      if (currentIRData && currentIRData.sampleRate === audioCtx.sampleRate) {
        const buf = audioCtx.createBuffer(2, currentIRData.left.length, audioCtx.sampleRate);
        buf.copyToChannel(currentIRData.left, 0);
        buf.copyToChannel(currentIRData.right, 1);
        currentIR = buf;
        convA.buffer = buf;
      } else {
        await regenerateIR();
      }
      startLiveSpectrumLoop();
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
  const sr = audioCtx ? audioCtx.sampleRate : 48000;
  const res = synthesizeBodyIRChannels(params, sr);
  currentIRData = { left: res.left, right: res.right, sampleRate: res.sampleRate };
  currentFreqs = res.freqs;
  currentSpectral = res.spectralDecay;
  if (audioCtx && convA && convB) {
    const buf = audioCtx.createBuffer(2, res.left.length, audioCtx.sampleRate);
    buf.copyToChannel(res.left, 0);
    buf.copyToChannel(res.right, 1);
    currentIR = buf;
    swapConvolverBuffer(buf);
  } else {
    currentIR = currentIRData;
  }
  pushLiveModalParams();
  canvasView.draw(params, currentIRData, currentFreqs, currentSpectral);
  saveSessionDebounced();
  setStatus(`RT60 L${res.rt60Bands.low.toFixed(1)} M${res.rt60Bands.mid.toFixed(1)} H${res.rt60Bands.high.toFixed(1)}s`);
  syncChannel?.postMessage({ source: APP_SLUG, type: 'bodyState', geometry: params.geometry, material: params.material });
}

function scheduleRegenerate() {
  pushLiveModalParams();
  canvasView.draw(params, currentIRData, currentFreqs, currentSpectral);
  clearTimeout(regenTimer);
  regenTimer = setTimeout(() => regenerateIR().catch((err) => console.error(err)), 80);
}

async function triggerExciter(exciter) {
  await ensureAudio();
  if (!currentIR) await regenerateIR();
  workletNode.port.postMessage({ type: 'trigger', exciter });
}

const rangeBindings = [
  ['rng-res', 'val-res', 'resonance', (v) => `${Math.round(v * 100)}%`],
  ['rng-x', 'val-x', 'dimX', (v) => v.toFixed(1)],
  ['rng-y', 'val-y', 'dimY', (v) => v.toFixed(1)],
  ['rng-z', 'val-z', 'dimZ', (v) => v.toFixed(1)],
  ['rng-morph', 'val-morph', 'morph', (v) => `${Math.round(v * 100)}%`],
  ['rng-abstract', 'val-abstract', 'abstraction', (v) => `${Math.round(v * 100)}%`],
  ['rng-damp', 'val-damp', 'damping', (v) => `${Math.round(v * 100)}%`],
  ['rng-bright', 'val-bright', 'brightness', (v) => `${Math.round(v * 100)}%`],
  ['rng-mix', 'val-mix', 'mix', (v) => `${Math.round(v * 100)}%`],
  ['rng-dur', 'val-dur', 'durationSec', (v) => `${v.toFixed(1)}s`],
  ['rng-predelay', 'val-predelay', 'predelayMs', (v) => `${Math.round(v)} ms`],
  ['rng-width', 'val-width', 'stereoWidth', (v) => `${Math.round(v * 100)}%`],
  ['rng-tilt', 'val-tilt', 'tiltDb', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} dB`],
  ['rng-lowcut', 'val-lowcut', 'lowCutHz', (v) => `${Math.round(v)} Hz`],
  ['rng-shimmer', 'val-shimmer', 'shimmer', (v) => `${Math.round(v * 100)}%`],
  ['rng-comb', 'val-comb', 'combDepth', (v) => `${Math.round(v * 100)}%`],
  ['rng-dispersion', 'val-dispersion', 'dispersion', (v) => `${Math.round(v * 100)}%`],
  ['rng-drive', 'val-drive', 'drive', (v) => `${Math.round(v * 100)}%`],
  ['rng-modulation', 'val-modulation', 'modulation', (v) => `${Math.round(v * 100)}%`],
  ['rng-swell', 'val-swell', 'swell', (v) => `${Math.round(v * 100)}%`],
  ['rng-srcx', 'val-srcx', 'srcX', (v) => v === 0 ? 'C' : (v > 0 ? `R${Math.round(v * 100)}` : `L${Math.round(-v * 100)}`)]
];

function syncUIFromParams() {
  for (const b of geomButtons) {
    const active = b.dataset.geom === params.geometry;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  }
  for (const b of matButtons) {
    const active = b.dataset.mat === params.material;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  }
  if (selBlendGeom) selBlendGeom.value = params.blendGeometry || 'none';
  if (selNorm) selNorm.value = params.normMode;
  for (const [id, valId, key, fmt] of rangeBindings) {
    const inp = document.getElementById(id);
    const lbl = document.getElementById(valId);
    if (inp) inp.value = String(params[key]);
    if (lbl) lbl.textContent = fmt(params[key]);
  }
  if (btnReverseIr) { btnReverseIr.classList.toggle('is-active', Boolean(params.reverseIr)); btnReverseIr.setAttribute('aria-pressed', String(Boolean(params.reverseIr))); }
  if (btnInvertPhase) { btnInvertPhase.classList.toggle('is-active', Boolean(params.invertPhase)); btnInvertPhase.setAttribute('aria-pressed', String(Boolean(params.invertPhase))); }
}

for (const b of geomButtons) {
  b.addEventListener('click', () => {
    params.geometry = b.dataset.geom;
    syncUIFromParams();
    scheduleRegenerate();
  });
}

for (const b of matButtons) {
  b.addEventListener('click', () => {
    params.material = b.dataset.mat;
    syncUIFromParams();
    scheduleRegenerate();
  });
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
    shimmer: preset.shimmer ?? 0,
    combDepth: preset.combDepth ?? 0,
    dispersion: preset.dispersion ?? 0,
    drive: preset.drive ?? 0,
    modulation: preset.modulation ?? 0,
    swell: preset.swell ?? 0,
    blendGeometry: preset.blendGeometry ?? 'none',
    morph: preset.morph ?? 0,
    abstraction: preset.abstraction ?? 0,
    reverseIr: Boolean(preset.reverseIr),
    bowAmount: preset.bowAmount ?? 0,
    chimeraLfo: preset.chimeraLfo ?? 0,
    normMode: 'rms'
  });
  syncBodyV2Controls();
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
  const pack = { schema: 'sayrpack/v3', app: APP_SLUG, version: '1.0.0', params: { ...params } };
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
const abSnapshots = { A: { ...params }, B: { ...params, geometry: 'plate', material: 'glass', durationSec: 2.4, brightness: 0.9, resonance: 1.3 } };
selBlendGeom?.addEventListener('change', () => {
  params.blendGeometry = selBlendGeom.value;
  if (params.blendGeometry !== 'none' && params.morph < 0.05) {
    params.morph = 0.5;
    syncUIFromParams();
  }
  scheduleRegenerate();
});

btnRandBody?.addEventListener('click', () => {
  const geoms = ['cavity', 'plate', 'membrane', 'tube'];
  const mats = ['wood', 'glass', 'brass', 'stone', 'ceramic'];
  params.geometry = geoms[Math.floor(Math.random() * geoms.length)];
  const otherGeoms = geoms.filter((g) => g !== params.geometry);
  params.blendGeometry = otherGeoms[Math.floor(Math.random() * otherGeoms.length)];
  params.morph = Number((0.2 + Math.random() * 0.65).toFixed(2));
  params.abstraction = Number((0.25 + Math.random() * 0.75).toFixed(2));
  params.material = mats[Math.floor(Math.random() * mats.length)];
  params.dimX = Number((0.4 + Math.random() * 3.0).toFixed(1));
  params.dimY = Number((0.4 + Math.random() * 2.6).toFixed(1));
  params.dimZ = Number((0.3 + Math.random() * 2.2).toFixed(1));
  params.damping = Number((0.12 + Math.random() * 0.65).toFixed(2));
  params.brightness = Number((0.25 + Math.random() * 0.72).toFixed(2));
  params.mix = Number((0.15 + Math.random() * 0.75).toFixed(2));
  params.durationSec = Number((0.6 + Math.random() * 3.2).toFixed(1));
  params.shimmer = Number((Math.random() < 0.65 ? Math.random() * 0.85 : 0).toFixed(2));
  params.combDepth = Number((Math.random() < 0.55 ? Math.random() * 0.75 : 0).toFixed(2));
  params.dispersion = Number((Math.random() < 0.6 ? Math.random() * 0.8 : 0).toFixed(2));
  params.drive = Number((Math.random() < 0.5 ? Math.random() * 0.65 : 0).toFixed(2));
  params.modulation = Number((Math.random() < 0.6 ? Math.random() * 0.7 : 0).toFixed(2));
  params.swell = Number((Math.random() < 0.35 ? Math.random() * 0.55 : 0).toFixed(2));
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
  btnBypass.textContent = bypass ? 'Bypass (Dry)' : 'Dry / Wet';
  updateRoutingGains();
  setStatus(bypass ? 'Bypass (Dry puro)' : 'Corpo + Convolução Ativos');
});

const VIEW_MODES = [
  { id: 'live', label: 'Vista: Ao Vivo' },
  { id: 'waveform', label: 'Vista: Onda IR' },
  { id: 'spectrum', label: 'Vista: RT60' }
];
btnViewMode.addEventListener('click', () => {
  const idx = (VIEW_MODES.findIndex((m) => m.id === canvasView.viewMode) + 1) % VIEW_MODES.length;
  canvasView.viewMode = VIEW_MODES[idx].id;
  btnViewMode.textContent = VIEW_MODES[idx].label;
  canvasView.draw(params, currentIRData, currentFreqs, currentSpectral);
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

async function playExternalAudioBuffer(decoded, label) {
  stopUserSample();
  userBufferSource = audioCtx.createBufferSource();
  userBufferSource.buffer = decoded;
  userBufferSource.loop = true;
  // Route through workletNode input so BOTH live Modal Resonator AND Dual-Convolver sculpt the sample!
  userBufferSource.connect(workletNode);
  userBufferSource.start(0);
  setStatus(`Esculpindo: ${label}`);
}

selDrySample?.addEventListener('change', async () => {
  const file = selDrySample.value;
  if (!file) { stopUserSample(); return; }
  try {
    await ensureAudio();
    if (!currentIR) await regenerateIR();
    const res = await fetch(`./assets/samples/${file}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const decoded = await audioCtx.decodeAudioData(await res.arrayBuffer());
    await playExternalAudioBuffer(decoded, file);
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
    await playExternalAudioBuffer(decoded, file.name);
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

selNorm?.addEventListener('change', () => { params.normMode = selNorm.value; scheduleRegenerate(); });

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
    if (key === 'resonance') {
      pushLiveModalParams();
      saveSessionDebounced();
    } else {
      scheduleRegenerate();
    }
  });
}

window.addEventListener('resize', () => canvasView.draw(params, currentIRData, currentFreqs, currentSpectral));
restoreSession();
regenerateIR();
console.info(`[${APP_SLUG}] v1.0.0 standalone pronto.`);

initSayrShell();

// v2.0.0 Bow Exciter, Spectral Freeze, Chimera LFO + Studio Performance Bar & Cross-App Audio Bridge
const rngBow = document.getElementById('rng-bow');
const valBow = document.getElementById('val-bow');
const rngChimeraLfo = document.getElementById('rng-chimera-lfo');
const valChimeraLfo = document.getElementById('val-chimera-lfo');
const btnBodyFreeze = document.getElementById('btn-body-freeze');

function syncBodyV2Controls() {
  if (rngBow && valBow) { rngBow.value = String(params.bowAmount); valBow.textContent = `${Math.round(params.bowAmount * 100)}%`; }
  if (rngChimeraLfo && valChimeraLfo) { rngChimeraLfo.value = String(params.chimeraLfo); valChimeraLfo.textContent = `${Math.round(params.chimeraLfo * 100)}%`; }
  if (btnBodyFreeze) btnBodyFreeze.classList.toggle('is-active', Boolean(params.freeze));
  workletNode?.port.postMessage({ type: 'setContinuous', bowAmount: params.bowAmount, freeze: Boolean(params.freeze) });
}

rngBow?.addEventListener('input', async () => {
  await ensureAudio();
  params.bowAmount = Number(rngBow.value);
  if (valBow) valBow.textContent = `${Math.round(params.bowAmount * 100)}%`;
  workletNode?.port.postMessage({ type: 'setContinuous', bowAmount: params.bowAmount });
});

rngChimeraLfo?.addEventListener('input', () => {
  params.chimeraLfo = Number(rngChimeraLfo.value);
  if (valChimeraLfo) valChimeraLfo.textContent = `${Math.round(params.chimeraLfo * 100)}%`;
});

btnBodyFreeze?.addEventListener('click', async () => {
  await ensureAudio();
  params.freeze = !params.freeze;
  btnBodyFreeze.classList.toggle('is-active', params.freeze);
  workletNode?.port.postMessage({ type: 'setContinuous', freeze: params.freeze });
  setStatus(params.freeze ? '❄ Ressonância Congelada' : 'Freeze liberado');
});

// Chimera LFO animation loop (breathes abstraction & live modal frequencies smoothly)
let chimeraPhase = 0;
setInterval(() => {
  if (params.chimeraLfo > 0.02 && workletNode) {
    chimeraPhase += 0.08 * (0.4 + params.chimeraLfo * 1.8);
    const modAbs = Math.max(0, Math.min(1, params.abstraction + Math.sin(chimeraPhase) * params.chimeraLfo * 0.25));
    const freqs = computeModalFrequencies({ ...params, abstraction: modAbs });
    const mat = MATERIAL_PROFILES[params.material] || MATERIAL_PROFILES.wood;
    workletNode.port.postMessage({
      type: 'setBody',
      freqs,
      qScale: mat.qScale,
      damping: params.damping,
      brightness: params.brightness,
      resonance: params.resonance
    });
  }
}, 90);

syncBridge.onCV((cv) => {
  if (typeof cv.x === 'number') {
    params.brightness = Math.max(0.1, Math.min(1.0, 0.2 + cv.x * 0.75));
    pushLiveModalParams();
  }
  if (typeof cv.energy === 'number') {
    params.resonance = Math.max(0.4, Math.min(2.0, 0.7 + cv.energy * 1.2));
    pushLiveModalParams();
  }
});

syncBridge.onAudioTransfer(async (msg) => {
  await ensureAudio();
  if (!currentIR) await regenerateIR();
  const samples = new Float32Array(msg.samples);
  const buf = audioCtx.createBuffer(1, samples.length, msg.sampleRate || audioCtx.sampleRate);
  buf.copyToChannel(samples, 0);
  await playExternalAudioBuffer(buf, msg.label || msg.source);
});

mountStudioPerformanceBar({
  appSlug: APP_SLUG,
  onStatus: setStatus,
  captureSnapshot: () => ({ ...params, wetAmount, trimDb }),
  applySnapshot: (snap) => {
    Object.assign(params, snap);
    if (typeof snap.wetAmount === 'number') { wetAmount = snap.wetAmount; if (rngWet) rngWet.value = String(wetAmount); if (valWet) valWet.textContent = `${Math.round(wetAmount * 100)}%`; }
    if (typeof snap.trimDb === 'number') { trimDb = snap.trimDb; if (masterGain) masterGain.gain.value = Math.pow(10, trimDb / 20); }
    syncUIFromParams();
    syncBodyV2Controls();
    scheduleRegenerate();
  },
  onToggleRecordWav: async () => {
    await ensureAudio();
    if (!masterRecorder.recording) {
      masterRecorder.start();
      setStatus('● Gravando WAV 24-bit…');
      return true;
    }
    await masterRecorder.stop(true);
    setStatus('WAV 24-bit exportado');
    return false;
  },
  onToggleCvLink: (on) => {
    syncBridge.setCvEnabled(on);
    setStatus(on ? 'Link CV ativo (escutando Kinetix/Studio)' : 'Link CV desligado');
  }
});


// ── Onda 4: Live In (Mic/Oud → Relíquia Modal + Convolver), Binaural 3D HRTF, SFZ/.sayrinst e Sync ──
mountWave4SuiteBridge({
  appSlug: APP_SLUG,
  liveInLabel: '🎙 Mic→Relíquia',
  sfzLabel: '📦 IR+SFZ',
  onToggleLiveIn: async (btn) => {
    try {
      await ensureAudio();
      if (!liveInput.active) {
        await liveInput.start(audioCtx, { gain: 0.9 });
        liveInput.connectTo(workletNode);
        btn.textContent = '■ Parar Mic';
        setStatus('Mic/Oud atravessando a Relíquia ao vivo (use fones!)');
        return true;
      }
      liveInput.stop();
      btn.textContent = '🎙 Mic→Relíquia';
      setStatus('Entrada ao vivo encerrada');
      return false;
    } catch (err) {
      liveInput.stop();
      setStatus(err?.message || 'Permissão de microfone recusada');
      return false;
    }
  },
  onToggleBinaural: async (enabled) => {
    await ensureAudio();
    binauralStage.setEnabled(enabled);
    setStatus(enabled ? 'Binaural 3D HRTF ativo' : 'Binaural 3D desativado');
    return enabled;
  },
  onExportSfzStems: () => {
    const ir = currentIRData || synthesizeBodyIRChannels(params, 48000);
    exportSfzBundle({
      appSlug: APP_SLUG,
      presetName: selDemoPreset?.value || params.material || 'body-relic',
      channels: [ir.left, ir.right],
      sampleRate: ir.sampleRate || 48000,
      rootNote: 60,
      loopMode: 'no_loop',
      metadata: { material: params.material, shape: params.shape, rt60: params.rt60 }
    });
    setStatus('IR WAV 24-bit + SFZ + .sayrinst exportados');
  },
  onClockTick: (tick) => {
    if (tick.playing && tick.isQuarter && typeof tick.bpm === 'number' && params.predelayMs > 0) {
      const sixteenthMs = Math.round(Math.max(5, Math.min(180, (60000 / tick.bpm) / 4)));
      if (Math.abs(params.predelayMs - sixteenthMs) > 2) {
        params.predelayMs = sixteenthMs;
        syncUIFromParams();
        scheduleRegenerate();
      }
    }
  },
  onMacroXY: (msg) => {
    if (typeof msg.x === 'number') {
      params.abstraction = Math.max(0, Math.min(1, msg.x));
    }
    if (typeof msg.y === 'number') {
      params.bowAmount = Math.max(0, Math.min(1, msg.y));
    }
    pushLiveModalParams();
  },
  onBinauralUpdate: (msg) => {
    if (typeof msg.enabled === 'boolean') binauralStage.setEnabled(msg.enabled);
    binauralStage.setSpatial(msg);
  },
  onSetlistRecall: (cue) => {
    if (cue?.presetId && typeof applyDemoPreset === 'function') applyDemoPreset(cue.presetId);
  },
  onThemeSync: (themeId) => {
    document.documentElement.dataset.theme = themeId;
  },
  onTuningSync: (msg) => {
    if (Array.isArray(msg.tableHz) && msg.tableHz.length === 128) {
      params.tuningTableHz = msg.tableHz;
      params.tuningRefHz = msg.refHz || 440;
      params.tuningName = msg.name || 'Scala';
      pushLiveModalParams();
      setStatus(`Relíquia afinada: ${params.tuningName}`);
    }
  },
  onBleMidi: async (events) => {
    await ensureAudio();
    for (const ev of events) {
      if (ev.kind === 'noteon') {
        const freq = Array.isArray(params.tuningTableHz)
          ? params.tuningTableHz[Math.max(0, Math.min(127, ev.note))]
          : 440 * Math.pow(2, (ev.note - 69) / 12);
        params.dimX = Number(Math.max(0.25, Math.min(3.8, 340 / Math.max(80, freq))).toFixed(2));
        syncUIFromParams();
        pushLiveModalParams();
        workletNode?.port.postMessage({ type: 'trigger', exciter: 'pluck' });
      } else if (ev.kind === 'cc' && (ev.cc === 1 || ev.cc === 74)) {
        params.bowAmount = Math.max(0, Math.min(1, ev.value || 0));
        syncBodyV2Controls();
        workletNode?.port.postMessage({ type: 'setContinuous', bowAmount: params.bowAmount });
      }
    }
  }
});
