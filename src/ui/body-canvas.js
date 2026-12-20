/* body-canvas.js (v1.4.0) — Relicário Não-Euclidiano 3D de Alta Complexidade
 * - Exo-casca paramétrica translúcida + Endo-núcleo contra-rotativo (arquitetura dupla)
 * - Fusão Quimérica contínua (Forma A <-> Forma B) + Anomalia Cósmica (filamentos abissais, anéis de singularidade, nós de curvatura)
 * - Aro astrolábio gravado estilo Sayr Audio Labs + Aurora Espectral abstrata ao vivo
 */

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  const light = document.documentElement.getAttribute('data-mode') === 'light' ||
    document.documentElement.getAttribute('data-color-scheme') === 'light';
  return {
    accent: g('--accent', '#dfb86c'),
    accent2: g('--accent-2', '#c8a3de'),
    ok: '#5bc994',
    ink: g('--text', '#f2eadf'),
    muted: g('--text-muted', '#bfb3a3'),
    bg: g('--bg', '#0d0907'),
    grid: light ? 'rgba(28, 23, 18, 0.14)' : 'rgba(242, 234, 223, 0.12)',
    light
  };
}

function sampleRelicSurface(geom, u, v, t, sx, sy, sz, absAmt) {
  const breathe = 1 + 0.05 * Math.sin(t * 1.35 + u * 2 + v);
  if (geom === 'membrane') {
    // Medusa Etérea: abyssal Bessel dome with harmonic tentacles & folding skirt
    const r = (0.54 + 0.44 * Math.sin(v * 0.5)) * (1 + 0.18 * Math.cos(5 * u + t * 0.9) + absAmt * 0.32 * Math.sin(8 * u - 3 * v));
    const x = sx * r * Math.cos(u) * breathe;
    const z = sz * r * Math.sin(u) * breathe;
    const y = sy * (Math.cos(v * 0.5) * 0.74 + 0.24 * Math.sin(3 * v + t * 1.15) * (0.45 + absAmt));
    return [x, y, z];
  }
  if (geom === 'plate') {
    // Lâmina de Möbius: twisted hyperbolic non-orientable monolith
    const a = u - Math.PI;
    const b = (v / Math.PI) - 1;
    const twist = 0.85 + absAmt * 1.25;
    const r = 0.78 + 0.28 * b * Math.cos(a * twist + t * 0.42);
    const x = sx * r * Math.cos(a) * 1.06;
    const z = sz * r * Math.sin(a) * 1.06;
    const y = sy * (0.52 * Math.sin(2 * a + t * 0.7) * b + 0.28 * Math.cos(3 * a - v) * (0.32 + absAmt));
    return [x, y, z];
  }
  if (geom === 'tube') {
    // Vórtice de Klein: non-Euclidean trefoil / Klein conduit
    const p = 2;
    const q = 3;
    const core = 0.65 + 0.25 * Math.cos(q * u + t * 0.38);
    const tubeR = 0.24 + 0.09 * Math.sin(4 * u - t * 0.95) + absAmt * 0.15 * Math.cos(6 * v);
    const x = sx * (core + tubeR * Math.cos(v)) * Math.cos(p * u);
    const z = sz * (core + tubeR * Math.cos(v)) * Math.sin(p * u);
    const y = sy * (0.54 * Math.sin(q * u + t * 0.38) + tubeR * Math.sin(v) * 1.2);
    return [x, y, z];
  }
  // Monólito Abissal: hyperbolic faceted eldritch polyhedral toroid
  const lobes = 3 + Math.round(absAmt * 4);
  const R = 0.62 + 0.20 * Math.cos(lobes * u + t * 0.52);
  const r = 0.35 + 0.14 * Math.sin(3 * v - 2 * u + t * 0.85) + absAmt * 0.18 * Math.cos(6 * u + 3 * v);
  const x = sx * (R + r * Math.cos(v)) * Math.cos(u) * breathe;
  const z = sz * (R + r * Math.cos(v)) * Math.sin(u) * breathe;
  const y = sy * (r * Math.sin(v) * 1.28 + 0.22 * Math.sin(lobes * u - t * 0.65));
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
    this.viewMode = 'live';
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

    let liveEnergy = 0;
    if (this.liveWetBins && this.liveWetBins.length > 0) {
      let s = 0;
      const len = Math.min(64, this.liveWetBins.length);
      for (let i = 1; i < len; i++) s += this.liveWetBins[i];
      liveEnergy = Math.min(1, s / (len * 180));
    }

    const topH = h * 0.63;
    const cx = w * 0.5;
    const cy = topH * 0.50;
    const chamberR = Math.min(w * 0.44, topH * 0.46);
    const absAmt = Math.max(0, Math.min(1, Number(params.abstraction) || 0));
    const morphAmt = Math.max(0, Math.min(1, Number(params.morph) || 0));
    const blendGeom = params.blendGeometry && params.blendGeometry !== 'none' ? params.blendGeometry : params.geometry;

    // 1. Sayr Audio Labs Astrolabe Containment Ring & Singularity Halo
    ctx.save();
    const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, chamberR * 1.18);
    halo.addColorStop(0, `${accent}30`);
    halo.addColorStop(0.5, `${secondary}14`);
    halo.addColorStop(1, 'transparent');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Engraved double brass ring + 48 vernier ticks
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.30;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.arc(cx, cy, chamberR * 0.86, 0, Math.PI * 2);
    ctx.stroke();

    for (let i = 0; i < 48; i++) {
      const ang = (i / 48) * Math.PI * 2 + nowSec * 0.025;
      const major = i % 12 === 0;
      const r0 = chamberR * (major ? 0.89 : 0.95);
      const r1 = chamberR * (major ? 1.04 : 1.0);
      ctx.globalAlpha = major ? 0.54 : 0.20;
      ctx.lineWidth = major ? 1.4 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }

    // Tilted Singularity Orbital Rings (growing with Anomalia)
    const ringTilts = [
      { rx: chamberR * 0.92, ry: chamberR * (0.28 + absAmt * 0.14), rot: nowSec * 0.21, col: accent },
      { rx: chamberR * 0.78, ry: chamberR * (0.22 + absAmt * 0.18), rot: -nowSec * 0.29 + 1.2, col: secondary }
    ];
    for (const rt of ringTilts) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rt.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rt.rx, rt.ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rt.col;
      ctx.globalAlpha = 0.16 + absAmt * 0.24 + liveEnergy * 0.15;
      ctx.lineWidth = 1.05;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 2. Dual-Layer 3D Non-Euclidean Artifact (Exo-Shell + Counter-Rotating Endo-Core)
    const sx = chamberR * (0.34 + params.dimX * 0.135) * (1 + this.ripple * 0.14 + liveEnergy * 0.09);
    const sy = chamberR * (0.34 + params.dimY * 0.135) * (1 + this.ripple * 0.10 + liveEnergy * 0.08);
    const sz = chamberR * (0.32 + params.dimZ * 0.135) * (1 + this.ripple * 0.12);
    const fov = Math.max(260, chamberR * 3.1);

    const buildGrid = (scaleMult, rotY, rotX, uS, vS, phaseShift) => {
      const g = [];
      for (let iv = 0; iv <= vS; iv++) {
        const v = (iv / vS) * Math.PI * 2;
        const row = [];
        for (let iu = 0; iu <= uS; iu++) {
          const u = (iu / uS) * Math.PI * 2;
          const pA = sampleRelicSurface(params.geometry, u, v, nowSec + phaseShift, sx * scaleMult, sy * scaleMult, sz * scaleMult, absAmt);
          let x = pA[0], y = pA[1], z = pA[2];
          if (morphAmt > 0.005 && blendGeom !== params.geometry) {
            const pB = sampleRelicSurface(blendGeom, u, v, nowSec + phaseShift, sx * scaleMult, sy * scaleMult, sz * scaleMult, absAmt);
            x = x * (1 - morphAmt) + pB[0] * morphAmt;
            y = y * (1 - morphAmt) + pB[1] * morphAmt;
            z = z * (1 - morphAmt) + pB[2] * morphAmt;
          }
          if (absAmt > 0.01 || liveEnergy > 0.02) {
            const warp = 1 + (absAmt * 0.20 + liveEnergy * 0.14) * Math.sin(5 * u - 3 * v + nowSec * 2.3 + phaseShift);
            x *= warp; y *= warp; z *= warp;
          }
          row.push(project3D(x, y, z, rotY, rotX, cx, cy, fov));
        }
        g.push(row);
      }
      return g;
    };

    const rotY = nowSec * (0.28 + absAmt * 0.26);
    const rotX = 0.42 + Math.sin(nowSec * 0.45) * (0.20 + absAmt * 0.28);
    const exoGrid = buildGrid(1.0, rotY, rotX, 24, 12, 0);
    const endoGrid = buildGrid(0.54, -rotY * 1.45, -rotX * 0.8, 14, 8, 1.8);

    ctx.save();
    // Endo-core counter-rotating lattice
    for (let iv = 0; iv < endoGrid.length - 1; iv++) {
      ctx.beginPath();
      for (let iu = 0; iu < endoGrid[iv].length; iu++) {
        const p = endoGrid[iv][iu];
        if (iu === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = secondary;
      ctx.globalAlpha = 0.22 + absAmt * 0.26;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // Exo-shell parametric ribbons + luminous curvature nodes
    for (let iv = 0; iv < exoGrid.length - 1; iv++) {
      ctx.beginPath();
      for (let iu = 0; iu < exoGrid[iv].length; iu++) {
        const p = exoGrid[iv][iu];
        if (iu === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = iv % 2 === 0 ? accent : secondary;
      ctx.globalAlpha = 0.26 + (iv / exoGrid.length) * 0.40;
      ctx.lineWidth = iv % 3 === 0 ? 1.55 : 0.9;
      ctx.stroke();
    }

    for (let iu = 0; iu < exoGrid[0].length - 1; iu += 2) {
      ctx.beginPath();
      for (let iv = 0; iv < exoGrid.length; iv++) {
        const p = exoGrid[iv][iu];
        if (iv === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = pal.ink;
      ctx.globalAlpha = 0.15 + absAmt * 0.16;
      ctx.lineWidth = 0.75;
      ctx.stroke();
    }

    // Luminous harmonic vertices on high-curvature points
    for (let iv = 0; iv < exoGrid.length; iv += 3) {
      for (let iu = 0; iu < exoGrid[iv].length; iu += 4) {
        const p = exoGrid[iv][iu];
        if (p.z < 10) {
          ctx.fillStyle = (iv + iu) % 2 === 0 ? accent : pal.ink;
          ctx.globalAlpha = 0.45 + liveEnergy * 0.4;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.5 + absAmt * 1.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Articulated Abyssal Tendrils driven by the 16 modal frequencies
    const tendrilCount = 8 + Math.round(absAmt * 10);
    const tendrilReach = chamberR * (0.28 + absAmt * 0.68 + liveEnergy * 0.25);
    for (let k = 0; k < tendrilCount; k++) {
      const fVal = freqs[k % Math.max(1, freqs.length)] || 220;
      const fNorm = Math.log2(Math.max(55, fVal) / 55) / 8;
      const baseA = (k / tendrilCount) * Math.PI * 2 + nowSec * (0.16 + (k % 2 ? 0.09 : -0.07));
      ctx.beginPath();
      const segs = 14;
      let tipX = cx, tipY = cy;
      for (let s = 0; s <= segs; s++) {
        const frac = s / segs;
        const r = chamberR * 0.16 + frac * tendrilReach;
        const curl = Math.sin(frac * 5.6 - nowSec * 2.5 + k * 1.6) * (0.14 + absAmt * 0.46) * frac;
        tipX = cx + Math.cos(baseA + curl) * r;
        tipY = cy + Math.sin(baseA + curl) * r * (0.85 + 0.15 * Math.sin(k + nowSec));
        if (s === 0) ctx.moveTo(tipX, tipY);
        else ctx.lineTo(tipX, tipY);
      }
      ctx.strokeStyle = k % 2 === 0 ? accent : secondary;
      ctx.globalAlpha = (0.14 + absAmt * 0.46 + liveEnergy * 0.24) * (0.6 + 0.4 * fNorm);
      ctx.lineWidth = 0.85 + absAmt * 0.95;
      ctx.stroke();

      if (absAmt > 0.25) {
        ctx.fillStyle = pal.ink;
        ctx.globalAlpha = absAmt * 0.65;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Incandescent Abyssal Singularity Core
    const coreR = Math.max(9, chamberR * (0.115 + liveEnergy * 0.08 + this.ripple * 0.08));
    const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 2.8);
    coreGrad.addColorStop(0, pal.ink);
    coreGrad.addColorStop(0.32, accent);
    coreGrad.addColorStop(0.74, `${secondary}44`);
    coreGrad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Strike Shockwave Rings
    if (this.ripple > 0.015) {
      for (let ring = 0; ring < 2; ring++) {
        const rr = (1 - this.ripple) * chamberR * (1.18 + ring * 0.3) + 12;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.strokeStyle = ring === 0 ? accent : secondary;
        ctx.globalAlpha = this.ripple * (ring === 0 ? 0.72 : 0.42);
        ctx.lineWidth = ring === 0 ? 2.1 : 1.2;
        ctx.stroke();
      }
    }
    ctx.restore();

    // Telemetry caption
    ctx.fillStyle = pal.muted;
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const blendTxt = blendGeom !== params.geometry && morphAmt > 0.02
      ? ` · Quimera ${Math.round(morphAmt * 100)}%`
      : '';
    const absTxt = absAmt > 0.02 ? ` · Anomalia ${Math.round(absAmt * 100)}%` : '';
    ctx.fillText(`${params.dimX.toFixed(1)}×${params.dimY.toFixed(1)}×${params.dimZ.toFixed(1)}m${blendTxt}${absTxt} · Clique: Invocar · Arraste: Esculpir`, cx, topH - 2);
    ctx.textAlign = 'left';

    // 3. Lower Abstract Spectral Aurora / IR / RT60 Field
    const waveTop = topH + 8;
    const waveH = h - waveTop - 10;
    const midY = waveTop + waveH * 0.5;

    if (this.viewMode === 'live') {
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(14, waveTop + waveH);
      ctx.lineTo(w - 14, waveTop + waveH);
      ctx.stroke();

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
      ctx.fillText('Sinal Puro (Dry)', 16, waveTop + 10);
      ctx.fillStyle = accent;
      ctx.fillText('Relicário (Wet + Modal)', 106, waveTop + 10);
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
