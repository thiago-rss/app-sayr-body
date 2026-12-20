/* body-canvas.js (v1.0.0) — Escultura acústica interativa + Analisador de Espectro Ao Vivo
 * - Clique no corpo para excitar (pluck) com onda de ressonância
 * - Arraste horizontal/vertical para esculpir dimensões X e Y em tempo real
 * - Sobreposição em tempo real do espectro Dry (cinza/compare) vs Wet/Corpo (ouro)
 */

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  const light = document.documentElement.getAttribute('data-color-scheme') === 'light';
  return {
    gold: g('--accent-gold', '#dfb86c'),
    compare: g('--accent-compare', '#7bb8de'),
    micro: g('--accent-micro', '#c8a3de'),
    ok: g('--status-ok', '#5bc994'),
    ink: g('--text-primary', '#f2eadf'),
    muted: g('--text-muted', '#bfb3a3'),
    wire: light ? 'rgba(28, 23, 18, 0.35)' : 'rgba(242, 234, 223, 0.35)',
    grid: light ? 'rgba(28, 23, 18, 0.14)' : 'rgba(242, 234, 223, 0.12)'
  };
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
    this.bindPointer();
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
        this.animateRipple();
      }
      this.dragStart = null;
      this.dragMoved = false;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  animateRipple() {
    if (this.ripple <= 0.02) { this.ripple = 0; return; }
    this.ripple *= 0.88;
    if (this.lastArgs) this.draw(...this.lastArgs);
    requestAnimationFrame(() => this.animateRipple());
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

    const pal = readPalette();
    const matColors = {
      wood: pal.gold,
      glass: pal.compare,
      brass: pal.gold,
      stone: pal.micro,
      ceramic: pal.ok
    };
    const accent = matColors[params.material] || pal.gold;
    const topH = h * 0.54;
    const cx = w * 0.5;
    const cy = topH * 0.50;

    const sx = Math.min(w * 0.24, 95) * (0.45 + params.dimX * 0.22);
    const sy = Math.min(topH * 0.34, 58) * (0.45 + params.dimY * 0.22);
    const sz = Math.min(topH * 0.28, 52) * (0.45 + params.dimZ * 0.22);

    if (this.ripple > 0.02) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, (1 - this.ripple) * Math.min(w, topH) * 0.65 + 16, 0, Math.PI * 2);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = this.ripple * 0.65;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;

    const fillSoft = () => {
      ctx.save();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();
    };

    if (params.geometry === 'membrane') {
      ctx.beginPath(); ctx.ellipse(cx, cy, sx, sy * 0.65, 0, 0, Math.PI * 2); fillSoft(); ctx.stroke();
      for (let r = 0.35; r < 0.9; r += 0.28) {
        ctx.beginPath(); ctx.ellipse(cx, cy, sx * r, sy * 0.65 * r, 0, 0, Math.PI * 2);
        ctx.strokeStyle = pal.grid; ctx.stroke();
      }
    } else if (params.geometry === 'tube') {
      ctx.beginPath(); ctx.ellipse(cx - sx * 0.7, cy, sy * 0.3, sy * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx + sx * 0.7, cy, sy * 0.3, sy * 0.55, 0, 0, Math.PI * 2); fillSoft(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - sx * 0.7, cy - sy * 0.55); ctx.lineTo(cx + sx * 0.7, cy - sy * 0.55);
      ctx.moveTo(cx - sx * 0.7, cy + sy * 0.55); ctx.lineTo(cx + sx * 0.7, cy + sy * 0.55);
      ctx.stroke();
    } else {
      const depth = params.geometry === 'plate' ? 8 : sz;
      const dx = sx * 0.65;
      const dy = sy * 0.45;
      const pts = [
        [cx, cy - depth], [cx + dx, cy - depth + dy], [cx, cy - depth + dy * 2], [cx - dx, cy - depth + dy],
        [cx, cy + depth], [cx + dx, cy + depth + dy], [cx, cy + depth + dy * 2], [cx - dx, cy + depth + dy]
      ];
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.closePath(); fillSoft(); ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pts[3][0], pts[3][1]); ctx.lineTo(pts[7][0], pts[7][1]);
      ctx.lineTo(pts[6][0], pts[6][1]); ctx.lineTo(pts[5][0], pts[5][1]);
      ctx.lineTo(pts[1][0], pts[1][1]); ctx.moveTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[6][0], pts[6][1]);
      ctx.strokeStyle = pal.wire; ctx.stroke();
    }

    ctx.fillStyle = pal.muted;
    ctx.font = '10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${params.dimX.toFixed(1)} × ${params.dimY.toFixed(1)} × ${params.dimZ.toFixed(1)} m · Clique: Excitar · Arraste: Esculpir X/Y`, cx, topH - 4);
    ctx.textAlign = 'left';

    const waveTop = topH + 8;
    const waveH = h - waveTop - 12;
    const midY = waveTop + waveH * 0.5;

    if (this.viewMode === 'live') {
      // Draw modal frequency markers + live Input (Dry) vs Output (Body) FFT curves
      ctx.strokeStyle = pal.grid;
      ctx.beginPath(); ctx.moveTo(12, waveTop + waveH); ctx.lineTo(w - 12, waveTop + waveH); ctx.stroke();

      for (let i = 0; i < Math.min(12, freqs.length); i++) {
        const normX = Math.log2(Math.max(55, freqs[i]) / 55) / Math.log2(12000 / 55);
        const px = 12 + Math.max(0, Math.min(1, normX)) * (w - 24);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.22;
        ctx.beginPath(); ctx.moveTo(px, waveTop + 4); ctx.lineTo(px, waveTop + waveH); ctx.stroke();
      }
      ctx.globalAlpha = 1;

      const drawBins = (bins, color, fillAlpha) => {
        if (!bins || bins.length === 0) return;
        ctx.beginPath();
        const usable = Math.min(bins.length, 256);
        for (let i = 1; i < usable; i++) {
          const t = Math.log2(i + 1) / Math.log2(usable);
          const px = 12 + t * (w - 24);
          const v = bins[i] / 255;
          const py = waveTop + waveH - v * (waveH * 0.92);
          if (i === 1) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        if (fillAlpha > 0) {
          ctx.lineTo(w - 12, waveTop + waveH);
          ctx.lineTo(12, waveTop + waveH);
          ctx.closePath();
          ctx.save();
          ctx.fillStyle = color;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
          ctx.restore();
        }
      };

      drawBins(this.liveDryBins, pal.compare, 0.08);
      drawBins(this.liveWetBins, accent, 0.16);

      ctx.font = '10px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = pal.compare;
      ctx.fillText('Espectro Entrada (Dry)', 14, waveTop + 10);
      ctx.fillStyle = accent;
      ctx.fillText('Corpo Esculpido (Wet + Modal)', 142, waveTop + 10);
    } else if (this.viewMode === 'spectrum' && spectralDecay) {
      const bands = [
        { data: spectralDecay.low, color: pal.gold, label: 'Graves' },
        { data: spectralDecay.mid, color: pal.compare, label: 'Médios' },
        { data: spectralDecay.high, color: pal.micro, label: 'Agudos' }
      ];
      for (const b of bands) {
        ctx.beginPath();
        for (let i = 0; i < b.data.length; i++) {
          const px = 12 + (i / Math.max(1, b.data.length - 1)) * (w - 24);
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
        ctx.fillText(b.label, 14 + idx * 54, waveTop + 10);
      });
    } else if (irBuffer) {
      ctx.strokeStyle = pal.grid;
      ctx.beginPath(); ctx.moveTo(12, midY); ctx.lineTo(w - 12, midY); ctx.stroke();

      const data = typeof irBuffer.getChannelData === 'function' ? irBuffer.getChannelData(0) : irBuffer.left;
      if (!data || data.length === 0) return;
      const bins = Math.max(40, Math.floor(w - 24));
      const stride = Math.max(1, Math.floor(data.length / bins));
      ctx.beginPath();
      for (let x = 0; x < bins; x++) {
        let peak = 0;
        const start = x * stride;
        for (let k = 0; k < stride && start + k < data.length; k++) {
          const a = Math.abs(data[start + k]);
          if (a > peak) peak = a;
        }
        const px = 12 + x;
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
