/**
 * body-demo-presets.js — Presets acústicos de demonstração para conferência auditiva imediata.
 */

export const BODY_DEMO_PRESETS = {
  'wood-box': {
    id: 'wood-box',
    label: 'Demo: Caixa de Madeira (Corpo Acústico)',
    geometry: 'cavity',
    material: 'wood',
    dimX: 0.6,
    dimY: 0.4,
    dimZ: 0.2,
    damping: 0.42,
    brightness: 0.58,
    mix: 0.28,
    durationSec: 0.7,
    predelayMs: 0,
    stereoWidth: 0.65,
    tiltDb: -1.5,
    normMode: 'peak'
  },
  'glass-halo': {
    id: 'glass-halo',
    label: 'Demo: Câmara de Vidro & Halo',
    geometry: 'plate',
    material: 'glass',
    dimX: 2.6,
    dimY: 2.2,
    dimZ: 1.4,
    damping: 0.22,
    brightness: 0.88,
    mix: 0.72,
    durationSec: 2.6,
    predelayMs: 18,
    stereoWidth: 1.0,
    tiltDb: 2.5,
    normMode: 'rms'
  },
  'brass-cathedral': {
    id: 'brass-cathedral',
    label: 'Demo: Catedral de Latão (Longa)',
    geometry: 'cavity',
    material: 'brass',
    dimX: 3.8,
    dimY: 3.2,
    dimZ: 2.8,
    damping: 0.18,
    brightness: 0.74,
    mix: 0.85,
    durationSec: 4.4,
    predelayMs: 36,
    stereoWidth: 0.95,
    tiltDb: -1.0,
    normMode: 'rms'
  },
  'percussive-membrane': {
    id: 'percussive-membrane',
    label: 'Demo: Membrana Percussiva Seca',
    geometry: 'membrane',
    material: 'stone',
    dimX: 0.5,
    dimY: 0.5,
    dimZ: 0.3,
    damping: 0.55,
    brightness: 0.72,
    mix: 0.15,
    durationSec: 0.4,
    predelayMs: 0,
    stereoWidth: 0.5,
    tiltDb: 1.0,
    normMode: 'peak'
  }
};
