// Live line graph drawn on a canvas. The vertical axis is always 0–100% so the
// line never exaggerates a small change.

const GAP_MS = 4000;
const LAG_MS = 1200;
const FRAME_MS = 33;
const LINES = [0, 40, 60, 80, 100];
const ZONES = [
  { from: 80, to: 100, label: 'Excellent' },
  { from: 60, to: 80, label: 'Good' },
  { from: 40, to: 60, label: 'Moderate' },
  { from: 0, to: 40, label: 'Poor' },
];
const TICKS = { 1: [1, 0.75, 0.5, 0.25, 0], 5: [5, 4, 3, 2, 1, 0], 15: [15, 10, 5, 0] };

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// Splits the points wherever a reading is missing, so gaps stay visible.
function toSegments(points) {
  const segments = [];
  let current = null;
  let previous = null;
  for (const point of points) {
    if (point.signal === null) {
      current = null;
    } else {
      if (!current || point.time - previous.time > GAP_MS) segments.push((current = []));
      current.push(point);
    }
    previous = point;
  }
  return segments;
}

// Monotone cubic curve: smooth, passes through every reading, never overshoots.
function traceCurve(context, line) {
  const slope = (i) => (line[i + 1].y - line[i].y) / (line[i + 1].x - line[i].x || 1);
  const tangent = (i) => {
    if (i === 0) return slope(0);
    if (i === line.length - 1) return slope(i - 1);
    const before = slope(i - 1);
    const after = slope(i);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };

  context.moveTo(line[0].x, line[0].y);
  for (let i = 0; i < line.length - 1; i += 1) {
    const third = (line[i + 1].x - line[i].x) / 3;
    context.bezierCurveTo(
      line[i].x + third, line[i].y + tangent(i) * third,
      line[i + 1].x - third, line[i + 1].y - tangent(i + 1) * third,
      line[i + 1].x, line[i + 1].y,
    );
  }
}

const tickLabel = (minutes) => {
  if (minutes === 0) return 'now';
  return minutes < 1 ? `${minutes * 60} s` : `${minutes} min`;
};

export function createChart(canvas, tooltip) {
  const context = canvas.getContext('2d');
  const styles = getComputedStyle(document.documentElement);
  const color = (name) => styles.getPropertyValue(name).trim();
  const colors = {
    grid: color('--line'),
    label: color('--muted'),
    strong: color('--text'),
    line: color('--electric'),
    head: color('--glow'),
  };

  let points = [];
  let minutes = 1;
  let pointer = null;
  let size = { width: 0, height: 0 };
  let lastFrame = 0;

  function layout() {
    const narrow = size.width < 480;
    const area = { left: 44, top: 10, right: size.width - (narrow ? 12 : 82), bottom: size.height - 28 };
    const windowMs = minutes * 60_000;
    // The view trails real time slightly, so new readings slide in smoothly.
    const end = Date.now() - (scrolls() ? LAG_MS : 0);
    return {
      narrow,
      area,
      end,
      windowMs,
      x: (time) => area.right - ((end - time) / windowMs) * (area.right - area.left),
      y: (signal) => area.bottom - (signal / 100) * (area.bottom - area.top),
    };
  }

  const scrolls = () => minutes === 1 && !reducedMotion.matches;

  function drawAxes({ narrow, area, windowMs, y }) {
    context.font = '12px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.lineWidth = 1;
    context.strokeStyle = colors.grid;
    context.fillStyle = colors.label;

    context.textAlign = 'right';
    for (const value of LINES) {
      const line = Math.round(y(value)) + 0.5;
      context.beginPath();
      context.moveTo(area.left, line);
      context.lineTo(area.right, line);
      context.stroke();
      context.fillText(`${value}%`, area.left - 8, line);
    }

    if (!narrow) {
      const latest = points.at(-1)?.signal ?? null;
      context.textAlign = 'left';
      for (const zone of ZONES) {
        const active = latest !== null && latest >= zone.from && (latest < zone.to || zone.to === 100);
        context.fillStyle = active ? colors.strong : colors.label;
        context.fillText(zone.label, area.right + 14, y((zone.from + zone.to) / 2));
      }
    }

    context.fillStyle = colors.label;
    for (const tick of TICKS[minutes]) {
      const position = area.right - ((tick * 60_000) / windowMs) * (area.right - area.left);
      context.textAlign = tick === 0 ? 'right' : tick === minutes ? 'left' : 'center';
      context.fillText(tickLabel(tick), position, area.bottom + 18);
    }
  }

  function drawLine({ area, x, y }) {
    context.save();
    context.beginPath();
    context.rect(area.left, 0, area.right - area.left, size.height);
    context.clip();

    context.lineWidth = minutes === 15 ? 1.75 : 2.5;
    context.lineJoin = 'round';
    context.lineCap = 'round';

    for (const segment of toSegments(points)) {
      const line = segment.map((point) => ({ x: x(point.time), y: y(point.signal) }));
      if (line.at(-1).x < area.left) continue;

      context.beginPath();
      traceCurve(context, line);
      context.strokeStyle = colors.line;
      context.stroke();

      context.lineTo(line.at(-1).x, area.bottom);
      context.lineTo(line[0].x, area.bottom);
      context.closePath();
      context.globalAlpha = 0.13;
      context.fillStyle = colors.line;
      context.fill();
      context.globalAlpha = 1;

      if (line.length === 1) drawDot(line[0], 2.5, colors.line);
    }
    context.restore();
  }

  function drawDot(position, radius, fill) {
    context.beginPath();
    context.arc(position.x, position.y, radius, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
  }

  function drawPointer({ area, x, y }) {
    const visible = points.filter((point) => {
      const position = x(point.time);
      return point.signal !== null && position >= area.left && position <= area.right;
    });
    if (pointer === null || visible.length === 0) {
      tooltip.hidden = true;
      return;
    }

    const nearest = visible.reduce((best, point) => (
      Math.abs(x(point.time) - pointer) < Math.abs(x(best.time) - pointer) ? point : best
    ));
    const position = { x: x(nearest.time), y: y(nearest.signal) };

    context.beginPath();
    context.moveTo(position.x, area.top);
    context.lineTo(position.x, area.bottom);
    context.strokeStyle = colors.label;
    context.lineWidth = 1;
    context.stroke();
    drawDot(position, 5, colors.head);

    tooltip.textContent = `${nearest.signal}% at ${new Date(nearest.time).toLocaleTimeString()}`;
    tooltip.hidden = false;
    const half = tooltip.offsetWidth / 2;
    const left = Math.min(Math.max(position.x, half), size.width - half);
    const above = position.y - 40;
    tooltip.style.transform = `translate(${left - half}px, ${above > 0 ? above : position.y + 14}px)`;
  }

  function render() {
    if (size.width === 0) return;
    const view = layout();
    context.clearRect(0, 0, size.width, size.height);
    drawAxes(view);
    drawLine(view);
    drawPointer(view);
  }

  // Only the one-minute view moves fast enough to need continuous drawing.
  function animate(time) {
    if (scrolls() && time - lastFrame >= FRAME_MS) {
      lastFrame = time;
      render();
    }
    requestAnimationFrame(animate);
  }

  new ResizeObserver(([entry]) => {
    size = { width: entry.contentRect.width, height: entry.contentRect.height };
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    render();
  }).observe(canvas);

  canvas.addEventListener('pointermove', (event) => {
    pointer = event.offsetX;
    render();
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    render();
  });

  requestAnimationFrame(animate);

  return {
    update(nextPoints, nextMinutes) {
      points = nextPoints;
      minutes = nextMinutes;
      render();
    },
  };
}
