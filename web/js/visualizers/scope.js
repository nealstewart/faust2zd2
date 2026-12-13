/**
 * Pure stateless `<canvas>` draw functions for the Auditioner LCD Scope and Studio OLED Scope.
 * Painted declaratively via `paint(drawAuditionerScope, ...)` / `paint(drawStudioScope, ...)`.
 */

export function drawAuditionerScope(
  canvas,
  { mode = 'scope', running = false, timeData = null, freqData = null } = {}
) {
  if (!canvas) return;
  const g = canvas.getContext('2d', { alpha: false });
  if (!g) return;
  const w = canvas.width || 240;
  const h = canvas.height || 48;

  g.fillStyle = '#12f094';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(4, 59, 36, 0.24)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.lineTo(w, h / 2);
  g.stroke();

  if (!running) return;

  if (mode === 'scope' && timeData && timeData.length > 0) {
    g.strokeStyle = '#043b24';
    g.lineWidth = 1.75;
    g.beginPath();
    const step = w / timeData.length;
    for (let i = 0; i < timeData.length; i++) {
      const y = (0.5 - timeData[i] * 0.45) * h;
      if (i === 0) g.moveTo(0, y);
      else g.lineTo(i * step, y);
    }
    g.stroke();
  } else if (mode === 'fft' && freqData && freqData.length > 0) {
    const bins = 64;
    const barW = w / bins;
    g.fillStyle = '#043b24';
    for (let i = 0; i < bins; i++) {
      const v = (freqData[i * 2] || 0) / 255;
      const bh = v * (h - 4);
      g.fillRect(i * barW, h - bh, barW - 1, bh);
    }
  }
}

export function drawStudioScope(
  canvas,
  { mode = 'scope', running = false, globalBypass = false, timeData = null, freqData = null } = {}
) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width || 180;
  const h = canvas.height || 40;

  ctx.fillStyle = '#12f094';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(4, 59, 36, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  if (!running) return;

  if (mode === 'scope' && timeData && timeData.length > 0) {
    ctx.strokeStyle = globalBypass ? 'rgba(4, 59, 36, 0.45)' : '#043b24';
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    const step = w / timeData.length;
    for (let i = 0; i < timeData.length; i++) {
      const y = (timeData[i] / 255) * h;
      if (i === 0) ctx.moveTo(0, y);
      else ctx.lineTo(i * step, y);
    }
    ctx.stroke();
  } else if (mode === 'fft' && freqData && freqData.length > 0) {
    const bars = 48;
    const binStep = Math.max(1, Math.floor(freqData.length / bars));
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const v = (freqData[i * binStep] || 0) / 255;
      const bh = v * (h - 3);
      ctx.fillStyle = v > 0.85 ? '#991b1b' : '#043b24';
      ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 1), bh);
    }
  }
}
