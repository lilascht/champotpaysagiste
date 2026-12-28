import type { Shape } from './pdf';

const node = (name: string, attributes: Record<string, string | number>, text = '') => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  element.textContent = text;
  return element;
};

/** Draws one page of the invoice on screen. Phones cannot all show a PDF inside a page, but they all show SVG. */
export function drawPage(shapes: Shape[], logo: string, label: string) {
  const svg = node('svg', { viewBox: '0 0 595 842', role: 'group', 'aria-label': label });
  svg.append(...shapes.map((shape) => {
    if (shape.type === 'image') return node('image', { href: logo, x: shape.x, y: shape.y, width: shape.width, height: shape.height });
    if (shape.type === 'line') return node('line', { x1: shape.x1, y1: shape.y1, x2: shape.x2, y2: shape.y2, stroke: '#0f2117', 'stroke-width': shape.stroke });
    if (shape.type === 'rect') return node('rect', { x: shape.x, y: shape.y, width: shape.width, height: shape.height, fill: shape.fill, stroke: '#0f2117', 'stroke-width': 0.9 });
    if (shape.type === 'path') return node('path', {
      d: shape.d, transform: `translate(${shape.x} ${shape.y}) scale(${shape.scale})`, fill: 'none', stroke: '#0f2117',
      'stroke-width': shape.stroke / shape.scale, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    });
    return node('text', {
      x: shape.x, y: shape.y, fill: shape.color, 'font-size': shape.size, 'font-weight': shape.bold ? 700 : 400,
      'font-family': 'Facture, sans-serif', textLength: shape.width, lengthAdjust: 'spacingAndGlyphs',
    }, shape.text);
  }));
  return svg;
}
