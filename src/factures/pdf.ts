import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { business } from '../data/business';
import { lineTotal, money, numbered, parse, totals, type Invoice } from './invoice';

const HEIGHT = 842;
const LEFT = 45;
const RIGHT = 550;
const TABLE_BOTTOM = 672;
const COLUMNS = [LEFT, 324, 350, 397, 454, 513, RIGHT];

const ink = rgb(0.06, 0.13, 0.09);
const green = rgb(0.06, 0.42, 0.16);
const brown = rgb(0.55, 0.2, 0.08);
const grey = rgb(0.42, 0.42, 0.42);
const yellow = rgb(1, 0.98, 0.68);

/** What is drawn on a page, measured from its top left corner, so that the screen can show the same thing as the PDF. */
export type Shape =
  | { type: 'text'; text: string; x: number; y: number; width: number; size: number; bold: boolean; color: string }
  | { type: 'rect'; x: number; y: number; width: number; height: number; fill: string }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: number }
  | { type: 'image'; x: number; y: number; width: number; height: number };

const css = ({ red, green, blue }: RGB) => `rgb(${[red, green, blue].map((n) => Math.round(n * 255)).join(' ')})`;

const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return d === 1 ? text.replace(/^1 /, '1er ') : text;
};

export async function drawInvoice(invoice: Invoice, files: Record<'logo' | 'regular' | 'bold', ArrayBuffer>) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Facture ${invoice.number}`);
  pdf.setAuthor('SARL Champot Paysagiste');
  // Comic Relief is the free font with the proportions of Comic Sans MS, used on the client's invoices.
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(files.regular);
  const bold = await pdf.embedFont(files.bold);
  const logo = await pdf.embedPng(files.logo);
  const shapes = new Map<PDFPage, Shape[]>();

  // The font only holds Western characters: anything else (an emoji, for example) is dropped.
  const known = new Set(regular.getCharacterSet());
  const clean = (text: string) =>
    [...text.normalize('NFC').replace(/\s/g, ' ')].filter((c) => known.has(c.codePointAt(0)!)).join('');

  const wrap = (text: string, font: PDFFont, size: number, width: number) =>
    text.split('\n').flatMap((paragraph) => {
      const out = [''];
      for (let word of clean(paragraph).split(' ')) {
        const last = out[out.length - 1];
        if (last && font.widthOfTextAtSize(`${last} ${word}`, size) <= width) {
          out[out.length - 1] = `${last} ${word}`;
          continue;
        }
        const pieces: string[] = [];
        while (font.widthOfTextAtSize(word, size) > width) {
          let n = word.length - 1;
          while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
          pieces.push(word.slice(0, n));
          word = word.slice(n);
        }
        pieces.push(word);
        if (last) out.push(...pieces);
        else out.splice(-1, 1, ...pieces);
      }
      return out;
    });

  type Style = { font?: PDFFont; size?: number; color?: RGB; align?: 'left' | 'right' | 'center' };
  const write = (page: PDFPage, text: string, x: number, top: number, { font = regular, size = 9.5, color = ink, align = 'left' }: Style = {}) => {
    const value = clean(text);
    const width = font.widthOfTextAtSize(value, size);
    const start = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    page.drawText(value, { x: start, y: HEIGHT - top, font, size, color });
    if (value.trim()) shapes.get(page)!.push({ type: 'text', text: value, x: start, y: top, width, size, bold: font === bold, color: css(color) });
    return width;
  };
  const box = (page: PDFPage, x1: number, top: number, x2: number, bottom: number, fill?: RGB) => {
    page.drawRectangle({ x: x1, y: HEIGHT - bottom, width: x2 - x1, height: bottom - top, borderColor: ink, borderWidth: 0.9, color: fill });
    shapes.get(page)!.push({ type: 'rect', x: x1, y: top, width: x2 - x1, height: bottom - top, fill: fill ? css(fill) : 'none' });
  };
  const rule = (page: PDFPage, x1: number, y1: number, x2: number, y2: number, thickness = 0.9) => {
    page.drawLine({ start: { x: x1, y: HEIGHT - y1 }, end: { x: x2, y: HEIGHT - y2 }, thickness, color: ink });
    shapes.get(page)!.push({ type: 'line', x1, y1, x2, y2, stroke: thickness });
  };
  const vertical = (page: PDFPage, x: number, top: number, bottom: number) => rule(page, x, top, x, bottom);
  const horizontal = (page: PDFPage, x1: number, x2: number, top: number) => rule(page, x1, top, x2, top);

  const { name, extraName, address, poBox, postalCode, city } = invoice.client;
  const client = ([
    [name, bold],
    [extraName, bold],
    [address, regular],
    [poBox.replace(/^(?=\d+$)/, 'BP '), regular],
    [`${postalCode} ${city}`.trim(), regular],
  ] as const).flatMap(([text, font]) => (text ? wrap(text, font, 10, RIGHT - 365).map((line) => [line, font] as const) : []));

  // What follows moves down when the client, the description or the place takes several lines.
  const subjectTop = Math.max(240, 165 + client.length * 14 + 5);
  const subject = wrap(invoice.subject, regular, 9.5, RIGHT - 140).slice(0, 24);
  const place = wrap(invoice.place, regular, 9.5, RIGHT - 140).slice(0, 2);
  const placeTop = subjectTop + 24 + (subject.length - 1) * 13;
  const tableTop = placeTop + 24 + (place.length - 1) * 13;

  const newPage = () => {
    const page = pdf.addPage([595, HEIGHT]);
    shapes.set(page, []);
    const width = 160;
    const height = (width * logo.height) / logo.width;
    page.drawImage(logo, { x: LEFT, y: HEIGHT - 42 - height, width, height });
    shapes.get(page)!.push({ type: 'image', x: LEFT, y: 42, width, height });

    // Beside the tree and near the middle of the page, as on the client's own invoices.
    const center = 322;
    write(page, 'S.A.R.L. CHAMPOT PAYSAGISTE', center, 60, { font: bold, size: 12, color: brown, align: 'center' });
    write(page, business.street, center, 76, { font: bold, color: green, align: 'center' });
    write(page, `${business.postalCode} ${business.city}`, center, 89, { font: bold, color: green, align: 'center' });
    write(page, `Tél. : ${business.phone.label}   Mobile : ${business.mobile.label}`, center, 102, { font: bold, size: 8.5, color: brown, align: 'center' });
    write(page, 'www.champotpaysagiste.fr', center, 115, { size: 9, color: grey, align: 'center' });

    write(page, `FACTURE N° ${invoice.number}`, LEFT, 165, { font: bold, size: 12, color: green });
    if (invoice.date) write(page, `Le ${longDate(invoice.date)}`, LEFT, 184, { size: 10 });
    client.forEach(([line, font], i) => write(page, line, 365, 165 + i * 14, { font, size: 10 }));

    ([['Descriptif :', subject, subjectTop], ['Lieu des travaux :', place, placeTop]] as const).forEach(([label, lines, y]) => {
      if (!lines.join('')) return;
      write(page, label, LEFT, y, { font: bold });
      lines.forEach((line, i) => write(page, line, 140, y + i * 13));
    });

    box(page, LEFT, tableTop, RIGHT, TABLE_BOTTOM);
    box(page, LEFT, tableTop, RIGHT, tableTop + 18, yellow);
    COLUMNS.slice(1, -1).forEach((x) => vertical(page, x, tableTop, TABLE_BOTTOM));
    ['Désignation', 'U', 'Qté', 'Prix H.T.', 'Total H.T.', 'T.V.A.'].forEach((label, i) =>
      write(page, label, (COLUMNS[i] + COLUMNS[i + 1]) / 2, tableTop + 12.5, { font: bold, size: 9.5, align: 'center' }));
    return page;
  };

  let page = newPage();
  let top = tableTop + 36;
  for (const line of numbered(invoice.lines)) {
    const qty = line.kind === 'work' ? parse(line.qty) : null;
    if (!line.text && qty === null) continue;
    const title = line.kind === 'title';
    const text = wrap(line.text, title ? bold : regular, 9.5, COLUMNS[1] - LEFT - 12);
    if (title && top > tableTop + 36) top += 8;
    // A title stays with the line below it.
    if (top + (title ? 30 : 0) > TABLE_BOTTOM - 8) {
      page = newPage();
      top = tableTop + 36;
    }
    text.forEach((row, i) => {
      if (top > TABLE_BOTTOM - 8) {
        page = newPage();
        top = tableTop + 36;
      }
      const width = write(page, row, LEFT + 6, top, { font: title ? bold : regular });
      if (title) rule(page, LEFT + 6, top + 2, LEFT + 6 + width, top + 2, 0.7);
      const total = lineTotal(line);
      if (i === 0 && qty !== null) {
        write(page, line.unit, (COLUMNS[1] + COLUMNS[2]) / 2, top, { align: 'center' });
        write(page, money(qty), COLUMNS[3] - 5, top, { align: 'right' });
      }
      if (i === 0 && total !== null) {
        write(page, money(parse(line.price)!), COLUMNS[4] - 5, top, { align: 'right' });
        write(page, money(total), COLUMNS[5] - 5, top, { align: 'right' });
        write(page, line.vat === 10 ? '1' : '2', (COLUMNS[5] + COLUMNS[6]) / 2, top, { align: 'center', color: green });
      }
      top += 13;
    });
    top += 4;
  }

  const sum = totals(invoice);
  const conditions = [
    'Conditions de règlement : factures payables à réception, net sans escompte, tout retard entraînera une pénalité de retard de 2 % par mois + frais de dossier.',
    'Acceptant le règlement des sommes dues par chèques libellés à son nom en sa qualité de membre d’un centre de gestion agréé.',
  ];
  conditions.forEach((text, i) => write(page, text, LEFT, 684 + i * 11, { size: Math.min(6.8, (6.8 * (RIGHT - LEFT)) / regular.widthOfTextAtSize(clean(text), 6.8)), color: green }));

  const T = 704;
  const cols = [LEFT, 95, 169, 248, 327];
  box(page, LEFT, T, RIGHT, T + 72, yellow);
  [...cols.slice(1)].forEach((x) => vertical(page, x, T, T + 72));
  horizontal(page, LEFT, 327, T + 18);
  horizontal(page, LEFT, 327, T + 54);
  ['T.V.A.', 'Base H.T.', 'Montant T.V.A.', 'Montant T.T.C.'].forEach((label, i) =>
    write(page, label, (cols[i] + cols[i + 1]) / 2, T + 12.5, { font: bold, size: 9, align: 'center' }));
  const row = (label: string, values: number[], y: number, font: PDFFont) => {
    write(page, label, LEFT + 6, y, { font, size: 9 });
    values.forEach((v, i) => write(page, money(v), cols[i + 2] - 6, y, { font, size: 9, align: 'right' }));
  };
  sum.rates.forEach((r, i) => row(`${i + 1}/ ${r.rate} %`, [r.base, r.vat, r.total], T + 31 + i * 16, regular));
  row('Totaux', [sum.base, sum.vat, sum.total], T + 66.5, bold);

  ([['Total T.T.C.', sum.total, regular, 9.5], ['Acompte', sum.deposit, regular, 9.5], ['Net à payer', sum.due, bold, 12]] as const).forEach(([label, value, font, size], i) => {
    const y = T + 17 + i * 18 + (i === 2 ? 9 : 0);
    write(page, `${label} :`, 340, y, { font, size });
    write(page, `${money(value)} €`, RIGHT - 10, y, { font, size, align: 'right' });
  });

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    write(p, 'SIRET : 499 153 328 00012  ~  A.P.E. : 8130Z  ~  N° T.V.A. : FR 89 499 153 328', LEFT, 792, { size: 7.5, color: grey });
    if (pages.length > 1) write(p, `Page ${i + 1}/${pages.length}`, RIGHT, 792, { size: 7.5, color: grey, align: 'right' });
  });
  return { pdf, pages: pages.map((p) => shapes.get(p)!) };
}
