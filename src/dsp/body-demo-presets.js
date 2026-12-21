/**
 * body-demo-presets.js (v2.0.0) — 12 Artefatos Acústicos Cósmicos Curados para Sayr Body.
 */

export const BODY_DEMO_PRESETS = {
  'wood-box': {
    id: 'wood-box', label: 'Santuário de Cedro Astral',
    geometry: 'cavity', blendGeometry: 'none', morph: 0, abstraction: 0.08, material: 'wood',
    dimX: 0.6, dimY: 0.4, dimZ: 0.2, damping: 0.42, brightness: 0.58, mix: 0.28,
    durationSec: 0.7, predelayMs: 0, stereoWidth: 0.65, tiltDb: -1.5, normMode: 'rms', bowAmount: 0
  },
  'glass-halo': {
    id: 'glass-halo', label: 'Halo do Cristal do Vazio',
    geometry: 'plate', blendGeometry: 'none', morph: 0, abstraction: 0.22, material: 'glass',
    dimX: 2.6, dimY: 2.2, dimZ: 1.4, damping: 0.22, brightness: 0.88, mix: 0.72,
    durationSec: 2.6, predelayMs: 18, stereoWidth: 1.0, tiltDb: 2.5, normMode: 'rms', shimmer: 0.45, bowAmount: 0.25
  },
  'brass-cathedral': {
    id: 'brass-cathedral', label: 'Catedral de Oricalco',
    geometry: 'cavity', blendGeometry: 'tube', morph: 0.35, abstraction: 0.18, material: 'brass',
    dimX: 3.8, dimY: 3.2, dimZ: 2.8, damping: 0.18, brightness: 0.74, mix: 0.85,
    durationSec: 4.4, predelayMs: 36, stereoWidth: 0.95, tiltDb: -1.0, normMode: 'rms', shimmer: 0.25, bowAmount: 0
  },
  'percussive-membrane': {
    id: 'percussive-membrane', label: 'Tímpano da Medusa Abissal',
    geometry: 'membrane', blendGeometry: 'none', morph: 0, abstraction: 0.15, material: 'stone',
    dimX: 0.5, dimY: 0.5, dimZ: 0.3, damping: 0.55, brightness: 0.72, mix: 0.15,
    durationSec: 0.4, predelayMs: 0, stereoWidth: 0.5, tiltDb: 1.0, normMode: 'rms', bowAmount: 0
  },
  'singing-obsidian': {
    id: 'singing-obsidian', label: 'Obsidiana Cantante (Arco Contínuo)',
    geometry: 'tube', blendGeometry: 'cavity', morph: 0.45, abstraction: 0.40, material: 'stone',
    dimX: 2.2, dimY: 1.4, dimZ: 1.2, damping: 0.15, brightness: 0.62, mix: 0.55,
    durationSec: 3.2, predelayMs: 12, stereoWidth: 0.95, tiltDb: -2.0, normMode: 'rms', bowAmount: 0.65, shimmer: 0.35
  },
  'mobius-shimmer': {
    id: 'mobius-shimmer', label: 'Lâmina de Möbius (Shimmer Estelar)',
    geometry: 'plate', blendGeometry: 'membrane', morph: 0.52, abstraction: 0.55, material: 'glass',
    dimX: 3.1, dimY: 2.4, dimZ: 0.9, damping: 0.14, brightness: 0.92, mix: 0.78,
    durationSec: 4.8, predelayMs: 24, stereoWidth: 1.15, tiltDb: 3.0, normMode: 'rms', shimmer: 0.82, swell: 0.35, bowAmount: 0.30
  },
  'amber-vessel': {
    id: 'amber-vessel', label: 'Vaso de Âmbar Fóssil (Fendas Comb)',
    geometry: 'cavity', blendGeometry: 'membrane', morph: 0.28, abstraction: 0.25, material: 'ceramic',
    dimX: 0.9, dimY: 0.7, dimZ: 0.6, damping: 0.32, brightness: 0.68, mix: 0.38,
    durationSec: 1.5, predelayMs: 6, stereoWidth: 0.8, tiltDb: 0.5, normMode: 'rms', combDepth: 0.62, bowAmount: 0
  },
  'klein-vortex': {
    id: 'klein-vortex', label: 'Vórtice de Klein (Dispersão & Deriva)',
    geometry: 'tube', blendGeometry: 'plate', morph: 0.62, abstraction: 0.72, material: 'brass',
    dimX: 2.8, dimY: 1.6, dimZ: 1.1, damping: 0.24, brightness: 0.78, mix: 0.66,
    durationSec: 3.4, predelayMs: 16, stereoWidth: 1.1, tiltDb: 1.0, normMode: 'rms', dispersion: 0.75, modulation: 0.62, bowAmount: 0.20
  },
  'abyssal-furnace': {
    id: 'abyssal-furnace', label: 'Fornalha Abissal (Saturação & Sub)',
    geometry: 'cavity', blendGeometry: 'tube', morph: 0.50, abstraction: 0.65, material: 'stone',
    dimX: 3.6, dimY: 2.8, dimZ: 2.4, damping: 0.28, brightness: 0.42, mix: 0.68,
    durationSec: 3.8, predelayMs: 28, stereoWidth: 0.9, tiltDb: -4.0, normMode: 'rms', drive: 0.72, bowAmount: 0.45
  },
  'reverse-oracle': {
    id: 'reverse-oracle', label: 'Oráculo Reverso (Tempo Invertido)',
    geometry: 'membrane', blendGeometry: 'plate', morph: 0.42, abstraction: 0.48, material: 'glass',
    dimX: 1.9, dimY: 1.9, dimZ: 1.0, damping: 0.20, brightness: 0.84, mix: 0.75,
    durationSec: 2.4, predelayMs: 0, stereoWidth: 1.05, tiltDb: 1.5, normMode: 'rms', reverseIr: true, shimmer: 0.4, bowAmount: 0
  },
  'oud-chamber': {
    id: 'oud-chamber', label: 'Câmara de Al-Ude (Cedro & Cerâmica)',
    geometry: 'cavity', blendGeometry: 'plate', morph: 0.22, abstraction: 0.05, material: 'wood',
    dimX: 0.8, dimY: 0.5, dimZ: 0.3, damping: 0.36, brightness: 0.64, mix: 0.32,
    durationSec: 1.1, predelayMs: 4, stereoWidth: 0.75, tiltDb: -0.5, normMode: 'rms', bowAmount: 0
  },
  'frozen-monolith': {
    id: 'frozen-monolith', label: 'Monólito Congelado (Quimera LFO)',
    geometry: 'cavity', blendGeometry: 'membrane', morph: 0.58, abstraction: 0.85, material: 'brass',
    dimX: 3.2, dimY: 2.6, dimZ: 2.2, damping: 0.12, brightness: 0.76, mix: 0.70,
    durationSec: 5.2, predelayMs: 22, stereoWidth: 1.2, tiltDb: 0.5, normMode: 'rms', shimmer: 0.55, bowAmount: 0.52, chimeraLfo: 0.55
  }
};
