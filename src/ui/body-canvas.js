/* body-canvas.js (v1.3.0) — Relicário Não-Euclidiano 3D + Instrumentarium Sayr Audio Labs
 * - Geometrias paramétricas 3D complexas e abstratas com inspiração lovecraftiana
 * - Mescla contínua de formas (Forma A <-> Forma B) + Abstração (filamentos harmônicos e anéis eldritch)
 * - Aro astrolábio gravado estilo Sayr Audio Labs + Aurora Espectral abstrata ao vivo
 * - Clique: excitar (pluck + onda de choque) | Arraste: esculpir dimensões X e Y em tempo real
 */

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  const light = document.documentElement.getAttribute('data-mode') === 'light' ||
    document.documentElement.getAttribute('data-color-scheme') === 'light';
  return {
    accent: g('--accent', '#dfb86c'),
    accent2: g('--accent-2', '#c8a3de'),
    gold: g('--accent', '#dfb86c'),
    compare: g('--accent-2', '#7bb8de'),
    micro: g('--accent-2', '#c8a3de'),
    ok: '#5bc994',
    ink: g('--text', '#f2eadf'),
    muted: g('--text-muted', '#bfb3a3'),
    bg: g('--bg', '#0d0907'),
    wire: light ? 'rgba(28, 23, 18, 0.28)' : 'rgba(242, 234, 223, 0.28)',
    grid: light ? 'rgba(28, 23, 18, 0.14)' : 'rgba(242, 234, 223, 0.12)',
    light
  };
}

/**
 * Evaluates a point (x, y, z) on a surreal, non-Euclidean parametric surface for each acoustic family.
 * u in [0, 2*PI), v in [0, 2*PI)
 */
function sampleRelicSurface(geom, u, v, t, sx, sy, sz, absAmt) {
  const breathe = 1 + 0.045 * Math.sin(t * 1.4 + u * 2);
  if (geom === 'membrane') {
    // Pulsing Bessel-Medusa / Abyssal jellyfish dome with harmonic petals
    const r = (0.55 + 0.45 * Math.sin(v * 0.5)) * (1 + 0.16 * Math.cos(5 * u + t * 0.9) + absAmt * 0.28 * Math.sin(7 * u - 3 * v));
    const x = sx * r * Math.cos(u) * breathe;
    const z = sz * r * Math.sin(u) * breathe;
    const y = sy * (Math.cos(v * 0.5) * 0.72 + 0.22 * Math.sin(3 * v + t * 1.1) * (0.4 + absAmt));
    return [x, y, z];
  }
  if (geom === 'plate') {
    // Twisted hyperbolic Möbius-saddle monolith
    const a = u - Math.PI;
    const b = (v / Math.PI) - 1;
    const twist = 0.75 + absAmt * 1.1;
    const r = 0.78 + 0.26 * b * Math.cos(a * twist + t * 0.4);
    const x = sx * r * Math.cos(a) * 1.05;
    const z = sz * r * Math.sin(a) * 1.05;
    const y = sy * (0.48 * Math.sin(2 * a + t * 0.7) * b + 0.24 * Math.cos(3 * a) * (0.3 + absAmt));
    return [x, y, z];
  }
  if (geom === 'tube') {
    // Non-Euclidean Klein / Trefoil helical resonance conduit
    const p = 2;
    const q = 3;
    const core = 0.66 + 0.24 * Math.cos(q * u + t * 0.35);
    const tubeR = 0.22 + 0.08 * Math.sin(4 * u - t * 0.9) + absAmt * 0.12 * Math.cos(5 * v);
    const x = sx * (core + tubeR * Math.cos(v)) * Math.cos(p * u);
    const z = sz * (core + tubeR * Math.cos(v)) * Math.sin(p * u);
    const y = sy * (0.52 * Math.sin(q * u + t * 0.35) + tubeR * Math.sin(v) * 1.15);
    return [x, y, z];
  }
  // 'cavity' -> Eldritch Hyperbolic Polyhedral Toroid (faceted non-Euclidean chamber)
  const lobes = 3 + Math.round(absAmt * 3);
  const R = 0.62 + 0.18 * Math.cos(lobes * u + t * 0.5);
  const r = 0.34 + 0.12 * Math.sin(3 * v - 2 * u + t * 0.8) + absAmt * 0.16 * Math.cos(5 * u + 3 * v);
  const x = sx * (R + r * Math.cos(v)) * Math.cos(u) * breathe;
  const z = sz * (R + r * Math.cos(v)) * Math.sin(u) * breathe;
  const y = sy * (r * Math.sin(v) * 1.25 + 0.18 * Math.sin(lobes * u - t * 0.6));
  return [x, y, z];
}

function project3D(x, y, z, rotY, rotX, cx, cy, fov) {
  const cyR = Math.cos(rotY);
  const syR = Math.sin(rotY);
  const x1 = x * cyR - z * syR;
  const z1 = x * syR + z * cyR;

  const cxR = Math.cos(rotX);
  const sxR = Math.sin(rotX);
  const y2 = y * cxR - z1 * sxR;
  const z2 = y * sxR + z1 * cxR;

  const scale = fov / Math.max(80, fov + z2);
  return { x: cx + x1 * scale, y: cy + y2 * scale, z: z2, scale };
}

export class BodyCanvasView {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;
    this.viewMode = 'live'; // 'live' | 'waveform' | 'spectrum'
    this.dragStart = null;
    this.dragMoved = false;
    this.ripple = 0;
    this.lastArgs = null;
    this.liveDryBins = null;
    this.liveWetBins = null;
    this.ambientRaf = null;
    this.bindPointer();
    this.startAmbientLoop();
  }

  startAmbientLoop() {
    if (this.ambientRaf) return;
    const loop = () => {
      if (this.lastArgs) this.draw(...this.lastArgs);
      this.ambientRaf = requestAnimationFrame(loop);
    };
    this.ambientRaf = requestAnimationFrame(loop);
  }

  setLiveSpectrum(dryBins, wetBins) {
    this.liveDryBins = dryBins;
    this.liveWetBins = wetBins;
  }

  bindPointer() {
    this.canvas.addEventListener('pointerdown', (ev) => {
      this.canvas.setPointerCapture(ev.pointerId);
      this.dragStart = { x: ev.clientX, y: ev.clientY };
      this.dragMoved = false;
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.dragStart || ev.buttons === 0) return;
      const dx = ev.clientX - this.dragStart.x;
      const dy = ev.clientY - this.dragStart.y;
      if (Math.hypot(dx, dy) > 5) {
        this.dragMoved = true;
        this.dragStart = { x: ev.clientX, y: ev.clientY };
        this.callbacks.onSculpt?.(dx * 0.014, -dy * 0.014);
      }
    });

    const end = () => {
      if (this.dragStart && !this.dragMoved) {
        this.ripple = 1.0;
        this.callbacks.onStrike?.();
      }
      this.dragStart = null;
      this.dragMoved = false;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  draw(params, irBuffer, freqs = [], spectralDecay = null) {
    this.lastArgs = [params, irBuffer, freqs, spectralDecay];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 360;
    const h = this.canvas.clientHeight || 260;
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (this.ripple > 0.008) this.ripple *= 0.92;
    else this.ripple = 0;

    const nowSec = performance.now() * 0.001;
    const pal = readPalette();
    const matColors = {
      wood: pal.accent,
      glass: pal.accent2,
      brass: pal.accent,
      stone: pal.accent2,
      ceramic: pal.ok
    };
    const accent = matColors[params.material] || pal.accent;
    const secondary = accent === pal.accent ? pal.accent2 : pal.accent;

    // Live audio energy from wet spectrum
    let liveEnergy = 0;
    if (this.liveWetBins && this.liveWetBins.length > 0) {
      let s = 0;
      const len = Math.min(64, this.liveWetBins.length);
      for (let i = 1; i < len; i++) s += this.liveWetBins[i];
      liveEnergy = Math.min(1, s / (len * 180));
    }

    const topH = h * 0.62;
    const cx = w * 0.5;
    const cy = topH * 0.50;
    const chamberR = Math.min(w * 0.44, topH * 0.46);

    // 1. Sayr Audio Labs Instrumentarium Astrolabe Azimuth Ring & Rosette Halo
    ctx.save();
    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, chamberR * 1.12);
    halo.addColorStop(0, `${accent}26`);
    halo.addColorStop(0.55, `${secondary}10`);
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // Engraved double brass ring + 36 vernier ticks
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.26;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR * 0.86, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2 + nowSec * 0.03;
      const major = i % 9 === 0;
      const r0 = chamberR * (major ? 0.90 : 0.95);
      const r1 = chamberR * (major ? 1.03 : 1.0);
      ctx.globalAlpha = major ? 0.42 : 0.18;
      ctx.lineWidth = major ? 1.2 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // Subtle 8-point Sayr rosette silhouette behind relic
    ctx.globalAlpha = 0.08 + liveEnergy * 0.08;
    ctx.strokeStyle = secondary;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI * 2 - nowSec * 0.05;
      const rr = i % 2 === 0 ? chamberR * 0.76 : chamberR * 0.34;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 2. Living 3D Non-Euclidean / Lovecraftian Hybrid Artifact
    const sx = chamberR * (0.34 + params.dimX * 0.135) * (1 + this.ripple * 0.14 + liveEnergy * 0.09);
    const sy = chamberR * (0.34 + params.dimY * 0.135) * (1 + this.ripple * 0.10 + liveEnergy * 0.08);
    const sz = chamberR * (0.32 + params.dimZ * 0.135) * (1 + this.ripple * 0.12);
    const absAmt = Math.max(0, Math.min(1, Number(params.abstraction) || 0));
    const morphAmt = Math.max(0, Math.min(1, Number(params.morph) || 0));
    const blendGeom = params.blendGeometry && params.blendGeometry !== 'none' ? params.blendGeometry : params.geometry;

    const rotY = nowSec * (0.28 + absAmt * 0.22);
    const rotX = 0.42 + Math.sin(nowSec * 0.45) * (0.18 + absAmt * 0.25);
    const fov = Math.max(260, chamberR * 3.1);

    const uSteps = 22;
    const vSteps = 12;
    const grid = [];

    for (let iv = 0; iv <= vSteps; iv++) {
      const v = (iv / vSteps) * Math.PI * 2;
      const row = [];
      for (let iu = 0; iu <= uSteps; iu++) {
        const u = (iu / uSteps) * Math.PI * 2;
        const pA = sampleRelicSurface(params.geometry, u, v, nowSec, sx, sy, sz, absAmt);
        let x = pA[0];
        let y = pA[1];
        let z = pA[2];
        if (morphAmt > 0.005 && blendGeom !== params.geometry) {
          const pB = sampleRelicSurface(blendGeom, u, v, nowSec, sx, sy, sz, absAmt);
          x = x * (1 - morphAmt) + pB[0] * morphAmt;
          y = y * (1 - morphAmt) + pB[1] * morphAmt;
          z = z * (1 - morphAmt) + pB[2] * morphAmt;
        }
        // Eldritch surface ripple driven by abstraction + strike/audio energy
        if (absAmt > 0.01 || liveEnergy > 0.02) {
          const warp = 1 + (absAmt * 0.18 + liveEnergy * 0.14) * Math.sin(5 * u - 3 * v + nowSec * 2.2);
          x *= warp;
          y *= warp;
          z *= warp;
        }
        row.push(project3D(x, y, z, rotY, rotX, cx, cy, fov));
      }
      grid.push(row);
    }

    // Draw translucent organic membrane ribbons & filaments
    ctx.save();
    for (let iv = 0; iv < vSteps; iv++) {
      ctx.beginPath();
      for (let iu = 0; iu <= uSteps; iu++) {
        const p = grid[iv][iu];
        if (iu === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = iv % 2 === 0 ? accent : secondary;
      ctx.globalAlpha = 0.24 + (iv / vSteps) * 0.34;
      ctx.lineWidth = iv % 3 === 0 ? 1.45 : 0.85;
      ctx.stroke();
    }

    for (let iu = 0; iu < uSteps; iu += 2) {
      ctx.beginPath();
      for (let iv = 0; iv <= vSteps; iv++) {
        const p = grid[iv][iu];
        if (iv === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = pal.ink;
      ctx.globalAlpha = 0.14 + absAmt * 0.14;
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    // Eldritch harmonic tendrils sprouting outward with abstraction & resonance
    const tendrilCount = 6 + Math.round(absAmt * 10);
    const tendrilReach = chamberR * (0.28 + absAmt * 0.62 + liveEnergy * 0.24);
    for (let k = 0; k < tendrilCount; k++) {
      const fNorm = freqs[k % Math.max(1, freqs.length)] ? Math.log2(Math.max(55, freqs[k % freqs.length]) / 55) / 8 : k / tendrilCount;
      const baseA = (k / tendrilCount) * Math.PI * 2 + nowSec * (0.18 + (k % 2 ? 0.08 : -0.07));
      ctx.beginPath();
      const segs = 12;
      for (let s = 0; s <= segs; s++) {
        const frac = s / segs;
        const r = chamberR * 0.18 + frac * tendrilReach;
        const curl = Math.sin(frac * 5.2 - nowSec * 2.4 + k * 1.7) * (0.12 + absAmt * 0.42) * frac;
        const px = cx + Math.cos(baseA + curl) * r;
        const py = cy + Math.sin(baseA + curl) * r * (0.86 + 0.14 * Math.sin(k + nowSec));
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = k % 2 === 0 ? accent : secondary;
      ctx.globalAlpha = (0.12 + absAmt * 0.44 + liveEnergy * 0.22) * (0.6 + 0.4 * fNorm);
      ctx.lineWidth = 0.8 + absAmt * 0.9;
      ctx.stroke();
    }

    // Incandescent abyssal core
    const coreR = Math.max(8, chamberR * (0.11 + liveEnergy * 0.08 + this.ripple * 0.07));
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 2.6);
    coreGrad.addColorStop(0, pal.ink);
    coreGrad.addColorStop(0.32, accent);
    coreGrad.addColorStop(0.75, `${secondary}44`);
    coreGrad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.78;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Strike shockwave rings
    if (this.ripple > 0.015) {
      for (let ring = 0; ring < 2; ring++) {
        const rr = (1 - this.ripple) * chamberR * (1.15 + ring * 0.3) + 12;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.strokeStyle = ring === 0 ? accent : secondary;
        ctx.globalAlpha = this.ripple * (ring === 0 ? 0.7 : 0.4);
        ctx.lineWidth = ring === 0 ? 2 : 1.2;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Subtle telemetry caption
    ctx.fillStyle = pal.muted;
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const blendTxt = blendGeom !== params.geometry && morphAmt > 0.02
      ? ` · Mescla ${Math.round(morphAmt * 100)}%`
      : '';
    const absTxt = absAmt > 0.02 ? ` · Abstração ${Math.round(absAmt * 100)}%` : '';
    ctx.fillText(`${params.dimX.toFixed(1)}×${params.dimY.toFixed(1)}×${params.dimZ.toFixed(1)}m${blendTxt}${absTxt} · Clique: Excitar · Arraste: Esculpir`, cx, topH - 2);
    ctx.textAlign = 'left';

    // 3. Lower Abstract Spectral Aurora / IR / RT60 Field
    const waveTop = topH + 8;
    const waveH = h - waveTop - 10;
    const midY = waveTop + waveH * 0.5;

    if (this.viewMode === 'live') {
      // Soft horizon baseline
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, waveTop + waveH);
      ctx.lineTo(w - 14, waveTop + waveH);
      ctx.stroke();

      // Modal resonance light pillars (abstract glowing columns)
      for (let i = 0; i < Math.min(16, freqs.length); i++) {
        const normX = Math.log2(Math.max(55, freqs[i]) / 55) / Math.log2(12000 / 55);
        const px = 14 + Math.max(0, Math.min(1, normX)) * (w - 28);
        const pulse = 0.65 + 0.35 * Math.sin(nowSec * 2.1 + i * 0.9);
        const grad = ctx.createLinearGradient(px, waveTop + 4, px, waveTop + waveH);
        grad.addColorStop(0, 'transparent');
        grad.addColorStop(0.5, i % 2 === 0 ? accent : secondary);
        grad.addColorStop(1, 'transparent');
        ctx.save();
        ctx.strokeStyle = grad;
        ctx.globalAlpha = (0.24 + liveEnergy * 0.35) * pulse;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(px, waveTop + 6);
        ctx.lineTo(px, waveTop + waveH);
        ctx.stroke();
        ctx.restore();
      }

      const drawAurora = (bins, color, fillAlpha) => {
        if (!bins || bins.length === 0) return;
        const usable = Math.min(bins.length, 256);
        ctx.beginPath();
        for (let i = 1; i < usable; i++) {
          const t = Math.log2(i + 1) / Math.log2(usable);
          const px = 14 + t * (w - 28);
          const v = bins[i] / 255;
          const py = waveTop + waveH - v * (waveH * 0.90);
          if (i === 1) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.9;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.stroke();
        ctx.shadowBlur = 0;
        if (fillAlpha > 0) {
          ctx.lineTo(w - 14, waveTop + waveH);
          ctx.lineTo(14, waveTop + waveH);
          ctx.closePath();
          const aGrad = ctx.createLinearGradient(0, waveTop, 0, waveTop + waveH);
          aGrad.addColorStop(0, color);
          aGrad.addColorStop(1, 'transparent');
          ctx.fillStyle = aGrad;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
        }
        ctx.restore();
      };

      drawAurora(this.liveDryBins, secondary, 0.14);
      drawAurora(this.liveWetBins, accent, 0.28);

      ctx.font = '10px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = secondary;
      ctx.fillText('Entrada (Dry)', 16, waveTop + 10);
      ctx.fillStyle = accent;
      ctx.fillText('Relicário (Wet + Modal)', 96, waveTop + 10);
    } else if (this.viewMode === 'spectrum' && spectralDecay) {
      const bands = [
        { data: spectralDecay.low, color: accent, label: 'Graves' },
        { data: spectralDecay.mid, color: secondary, label: 'Médios' },
        { data: spectralDecay.high, color: pal.ok, label: 'Agudos' }
      ];
      for (const b of bands) {
        ctx.beginPath();
        for (let i = 0; i < b.data.length; i++) {
          const px = 14 + (i / Math.max(1, b.data.length - 1)) * (w - 28);
          const py = waveTop + waveH - b.data[i] * (waveH * 0.88);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.font = '10px system-ui, -apple-system, sans-serif';
      bands.forEach((b, idx) => {
        ctx.fillStyle = b.color;
        ctx.fillText(b.label, 16 + idx * 56, waveTop + 10);
      });
    } else if (irBuffer) {
      ctx.strokeStyle = pal.grid;
      ctx.beginPath();
      ctx.moveTo(14, midY);
      ctx.lineTo(w - 14, midY);
      ctx.stroke();

      const data = typeof irBuffer.getChannelData === 'function' ? irBuffer.getChannelData(0) : irBuffer.left;
      if (!data || data.length === 0) return;
      const bins = Math.max(40, Math.floor(w - 28));
      const stride = Math.max(1, Math.floor(data.length / bins));
      ctx.beginPath();
      for (let x = 0; x < bins; x++) {
        let peak = 0;
        const start = x * stride;
        for (let k = 0; k < stride && start + k < data.length; k++) {
          const a = Math.abs(data[start + k]);
          if (a > peak) peak = a;
        }
        const px = 14 + x;
        const amp = Math.min(1, peak) * (waveH * 0.46);
        ctx.moveTo(px, midY - amp);
        ctx.lineTo(px, midY + amp);
      }
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
  }
}
