const MAT_COLORS = { wood: '#e5a93c', glass: '#6ee7e7', brass: '#f4c95d', stone: '#a8b2c1' };

export class BodyCanvasView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewMode = 'waveform'; // 'waveform' | 'spectrum'
  }

  draw(params, irBuffer, freqs = [], spectralDecay = null) {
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

    const accent = MAT_COLORS[params.material] || '#e5a93c';
    const topH = h * 0.56;
    const cx = w * 0.5;
    const cy = topH * 0.52;

    const sx = Math.min(w * 0.24, 95) * (0.45 + params.dimX * 0.22);
    const sy = Math.min(topH * 0.34, 60) * (0.45 + params.dimY * 0.22);
    const sz = Math.min(topH * 0.28, 55) * (0.45 + params.dimZ * 0.22);

    ctx.strokeStyle = accent;
    ctx.fillStyle = `${accent}1a`;
    ctx.lineWidth = 1.8;

    if (params.geometry === 'membrane') {
      ctx.beginPath(); ctx.ellipse(cx, cy, sx, sy * 0.65, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      for (let r = 0.35; r < 0.9; r += 0.28) {
        ctx.beginPath(); ctx.ellipse(cx, cy, sx * r, sy * 0.65 * r, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();
      }
    } else if (params.geometry === 'tube') {
      ctx.beginPath(); ctx.ellipse(cx - sx * 0.7, cy, sy * 0.3, sy * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx + sx * 0.7, cy, sy * 0.3, sy * 0.55, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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
      ctx.closePath(); ctx.fill(); ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(pts[3][0], pts[3][1]); ctx.lineTo(pts[7][0], pts[7][1]);
      ctx.lineTo(pts[6][0], pts[6][1]); ctx.lineTo(pts[5][0], pts[5][1]);
      ctx.lineTo(pts[1][0], pts[1][1]); ctx.moveTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[6][0], pts[6][1]);
      ctx.strokeStyle = 'rgba(238,241,247,0.35)'; ctx.stroke();
    }

    const waveTop = topH + 8;
    const waveH = h - waveTop - 12;
    const midY = waveTop + waveH * 0.5;

    if (this.viewMode === 'spectrum' && spectralDecay) {
      const bands = [
        { data: spectralDecay.low, color: '#e5a93c', label: 'Graves' },
        { data: spectralDecay.mid, color: '#5bc0be', label: 'Médios' },
        { data: spectralDecay.high, color: '#d972ff', label: 'Agudos' }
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
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.moveTo(12, midY); ctx.lineTo(w - 12, midY); ctx.stroke();

      const data = typeof irBuffer.getChannelData === "function" ? irBuffer.getChannelData(0) : irBuffer.left;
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
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    if (freqs.length > 0 && this.viewMode === 'waveform') {
      ctx.fillStyle = 'rgba(238,241,247,0.5)';
      for (let i = 0; i < Math.min(16, freqs.length); i++) {
        const normX = Math.log2(Math.max(55, freqs[i]) / 55) / Math.log2(14000 / 55);
        ctx.fillRect(12 + Math.max(0, Math.min(1, normX)) * (w - 24), waveTop, 1.5, 6);
      }
    }
  }
}
