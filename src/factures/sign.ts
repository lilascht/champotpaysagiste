import type { Signature } from './invoice';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const dialog = $<HTMLDialogElement>('sign-dialog');
const pad = $<SVGSVGElement>('pad');
const save = $<HTMLButtonElement>('sign-save');

type Stroke = { pen: boolean; points: [number, number][]; path: SVGPathElement };
let strokes: Stroke[] = [];
let current: { id: number; stroke: Stroke } | undefined;
let penUsed = false;

const refresh = () => {
  save.disabled = !strokes.length;
  $('pad-hint').hidden = !!strokes.length;
};
const clear = () => {
  strokes.forEach(({ path }) => path.remove());
  strokes = [];
  current = undefined;
  refresh();
};

/** Curves through the middle of each pair of points, which looks smoother than straight lines. */
const pathOf = (points: [number, number][], dx = 0, dy = 0) => {
  const at = ([x, y]: [number, number]) => `${Math.round((x - dx) * 10) / 10} ${Math.round((y - dy) * 10) / 10}`;
  const middle = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const last = points[points.length - 1];
  return `M${at(points[0])}${points.slice(1).map((p, i) => ` Q${at(points[i])} ${at(middle(points[i], p))}`).join('')} L${at(last)}`;
};

function add(e: PointerEvent) {
  const { left, top } = pad.getBoundingClientRect();
  const { points, path } = current!.stroke;
  // Between two frames, a pencil gives more points than the browser reports one by one.
  const events = e.getCoalescedEvents?.() ?? [];
  for (const { clientX, clientY } of events.length ? events : [e]) {
    const x = clientX - left;
    const y = clientY - top;
    const last = points[points.length - 1];
    if (!last || Math.hypot(x - last[0], y - last[1]) >= 2) points.push([x, y]);
  }
  path.setAttribute('d', pathOf(points));
}

pad.addEventListener('pointerdown', (e) => {
  const pen = e.pointerType === 'pen';
  // The hand resting on the screen must not draw next to the pencil.
  if (pen && !penUsed) {
    penUsed = true;
    clear();
  }
  if ((penUsed && !pen) || current || e.button) return;
  e.preventDefault();
  pad.setPointerCapture(e.pointerId);
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  pad.append(path);
  current = { id: e.pointerId, stroke: { pen, points: [], path } };
  strokes.push(current.stroke);
  add(e);
  refresh();
});
pad.addEventListener('pointermove', (e) => e.pointerId === current?.id && add(e));
const lift = (e: PointerEvent) => e.pointerId === current?.id && (current = undefined);
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);
// Keeps Safari from scrolling or selecting text while someone signs.
pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
$('sign-clear').addEventListener('click', clear);
$('sign-close').addEventListener('click', () => dialog.close());

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

function read(): Signature {
  const all = strokes.flatMap(({ points }) => points);
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return {
    path: strokes.map(({ points }) => pathOf(points, left, top)).join(' '),
    width: Math.ceil(Math.max(...xs) - left),
    height: Math.ceil(Math.max(...ys) - top),
    date: today(),
  };
}

/** Shows the pages above a large box to sign in. Gives nothing when it is closed without signing. */
export function askSignature(title: string, pages: Node[]) {
  penUsed = false;
  clear();
  $('sign-title').textContent = title;
  $('sign-pages').replaceChildren(...pages);
  dialog.showModal();
  $('sign-pages').scrollTop = 0;
  return new Promise<Signature | undefined>((resolve) => {
    let signature: Signature | undefined;
    save.onclick = () => {
      signature = read();
      dialog.close();
    };
    dialog.onclose = () => resolve(signature);
  });
}
