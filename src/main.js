import { encodeWavFromAudioBuffer, triggerBlobDownload } from './core/wav-encoder.js';
import { renderBodyIRBuffer } from './dsp/body-ir-engine.js';
import { BodyCanvasView } from './ui/body-canvas.js';

const APP_SLUG = 'sayr-body';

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
  normalize: true
};

let audioCtx = null;
let workletNode = null;
let convolverNode = null;
let micStream = null;
let micSource = null;
let currentIR = null;
let currentFreqs = [];
let regenTimer = null;

const canvasView = new BodyCanvasView(document.getElementById('primary-canvas'));
const elStatus = document.getElementById('status-pill');
const btnAudio = document.getElementById('btn-audio-toggle');
const btnExport = document.getElementById('btn-export');
const btnMic = document.getElementById('btn-mic');
const selGeometry = document.getElementById('sel-geometry');
const selMaterial = document.getElementById('sel-material');
const selBitDepth = document.getElementById('sel-bitdepth');

function setStatus(t) { if (elStatus) elStatus.textContent = t; }

async function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext({ latencyHint: 'interactive' });
    await audioCtx.audioWorklet.addModule('./src/dsp/sayr-body-processor.js');
    workletNode = new AudioWorkletNode(audioCtx, 'sayr-body-processor', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]
    });
    convolverNode = audioCtx.createConvolver();
    convolverNode.normalize = false;
    workletNode.connect(convolverNode);
    convolverNode.connect(audioCtx.destination);
    if (currentIR) convolverNode.buffer = currentIR;
  }
  if (audioCtx.state !== 'running') await audioCtx.resume();
  btnAudio.textContent = 'Pausar Áudio';
}

async function regenerateIR() {
  setStatus('Sintetizando IR...');
  const sr = audioCtx ? audioCtx.sampleRate : 48000;
  const { audioBuffer, freqs } = await renderBodyIRBuffer(params, sr);
  currentIR = audioBuffer;
  currentFreqs = freqs;
  if (convolverNode) convolverNode.buffer = currentIR;
  canvasView.draw(params, currentIR, currentFreqs);
  setStatus(`IR ${params.durationSec.toFixed(1)}s`);
}

function scheduleRegenerate() {
  canvasView.draw(params, currentIR, currentFreqs);
  clearTimeout(regenTimer);
  regenTimer = setTimeout(() => regenerateIR().catch((err) => console.error(err)), 90);
}

async function triggerExciter(exciter) {
  await ensureAudio();
  if (!currentIR) await regenerateIR();
  workletNode.port.postMessage({ type: 'trigger', exciter });
}

btnAudio.addEventListener('click', async () => {
  if (!audioCtx || audioCtx.state !== 'running') await ensureAudio();
  else { await audioCtx.suspend(); btnAudio.textContent = 'Retomar Áudio'; }
});

document.getElementById('btn-audition-dirac').addEventListener('click', () => triggerExciter('dirac'));
document.getElementById('btn-audition-plectrum').addEventListener('click', () => triggerExciter('plectrum'));
document.getElementById('btn-audition-pluck').addEventListener('click', () => triggerExciter('pluck'));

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
  if (!currentIR) await regenerateIR();
  const bitDepth = Number(selBitDepth.value) || 24;
  const blob = encodeWavFromAudioBuffer(currentIR, { bitDepth, normalize: true, removeDcOffset: true });
  triggerBlobDownload(blob, `sayr-body-${params.geometry}-${params.material}-${bitDepth}bit.wav`);
  setStatus(`WAV ${bitDepth}-bit salvo`);
});

selGeometry.addEventListener('change', () => { params.geometry = selGeometry.value; scheduleRegenerate(); });
selMaterial.addEventListener('change', () => { params.material = selMaterial.value; scheduleRegenerate(); });

const rangeBindings = [
  ['rng-x', 'val-x', 'dimX', (v) => v.toFixed(1)],
  ['rng-y', 'val-y', 'dimY', (v) => v.toFixed(1)],
  ['rng-z', 'val-z', 'dimZ', (v) => v.toFixed(1)],
  ['rng-damp', 'val-damp', 'damping', (v) => `${Math.round(v * 100)}%`],
  ['rng-bright', 'val-bright', 'brightness', (v) => `${Math.round(v * 100)}%`],
  ['rng-mix', 'val-mix', 'mix', (v) => `${Math.round(v * 100)}%`],
  ['rng-dur', 'val-dur', 'durationSec', (v) => `${v.toFixed(1)}s`]
];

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

window.addEventListener('resize', () => canvasView.draw(params, currentIR, currentFreqs));
regenerateIR();
console.info(`[${APP_SLUG}] standalone pronto.`);
