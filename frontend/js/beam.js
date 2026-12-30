// The large signal indicator: 20 wave fronts, each worth 5%. The further the
// wave reaches from its source, the stronger the signal.

const SVG = 'http://www.w3.org/2000/svg';
const FRONTS = 20;
const STEP = 32;
const SOURCE = { x: 8, y: 110 };
const MAX_HALF_HEIGHT = 104;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function frontPath(radius) {
  const halfHeight = Math.min(radius * 0.82, MAX_HALF_HEIGHT);
  const x = SOURCE.x + Math.sqrt(radius ** 2 - halfHeight ** 2);
  return `M ${x} ${SOURCE.y - halfHeight} A ${radius} ${radius} 0 0 1 ${x} ${SOURCE.y + halfHeight}`;
}

function draw(name, attributes) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

export function createBeam(svg) {
  const fronts = [];
  for (let i = 0; i < FRONTS; i += 1) {
    const d = frontPath((i + 1) * STEP);
    const lit = draw('path', { d, class: 'front-lit' });
    svg.append(draw('path', { d, class: 'front' }), lit);
    fronts.push(lit);
  }
  svg.append(draw('circle', { cx: SOURCE.x, cy: SOURCE.y, r: 7, class: 'source' }));

  // Sends one ripple outwards. Called once per real reading, never on a loop.
  function ripple(reach) {
    if (reducedMotion.matches || document.hidden) return;
    fronts.slice(0, Math.ceil(reach)).forEach((front, i) => {
      front.animate(
        [{ strokeWidth: 5 }, { strokeWidth: 9, offset: 0.35 }, { strokeWidth: 5 }],
        { duration: 420, delay: i * 22, easing: 'ease-out' },
      );
    });
  }

  return function update(signal) {
    const reach = ((signal ?? 0) / 100) * FRONTS;
    fronts.forEach((front, i) => {
      front.style.opacity = Math.min(1, Math.max(0, reach - i));
    });
    if (signal !== null) ripple(reach);
  };
}
