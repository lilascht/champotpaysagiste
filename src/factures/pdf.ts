import fontkit from '@pdf-lib/fontkit';
import { LineCapStyle, PDFDocument, PDFName, PDFNumber, PDFString, rgb, TextAlignment, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { business } from '../data/business';
import { WORDS, type Kind } from './words';
import { lineTotal, money, numbered, parse, quantity, totals, type Invoice, type Line } from './invoice';

const HEIGHT = 842;
const LEFT = 45;
const RIGHT = 550;
const COLUMNS = [LEFT, 324, 350, 397, 454, 513, RIGHT];

/** The same on every quote, so they are not shown in the form. */
const CLAUSES = [
  'Toutes prestations non définies ci-dessus et demandées par le gestionnaire feront l’objet d’une facturation séparée.',
  'Toutes modifications des désignations ci-dessus annulent le présent devis.',
  'En cas de modification du taux de TVA par l’administration fiscale, le taux de TVA appliqué sera celui en vigueur à la date de la facturation ou de toute autre date spécifiée par ladite administration.',
];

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
  | { type: 'path'; d: string; x: number; y: number; scale: number; stroke: number }
  | { type: 'image'; x: number; y: number; width: number; height: number };

const css = ({ red, green, blue }: RGB) => `rgb(${[red, green, blue].map((n) => Math.round(n * 255)).join(' ')})`;

const longDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  return d === 1 ? text.replace(/^1 /, '1er ') : text;
};

export async function drawInvoice(invoice: Invoice, files: Record<'logo' | 'regular' | 'bold', ArrayBuffer>, kind: Kind = 'facture', editable = false) {
  const credit = kind === 'avoir';
  const quote = kind === 'devis';
  const { name: documentName } = WORDS[kind];
  // A quote leaves room for the client's signature under the table.
  const tableBottom = quote ? 594 : 672;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${documentName} ${invoice.number}`);
  pdf.setLanguage('fr-FR');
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

  type Style = {
    font?: PDFFont; size?: number; color?: RGB; align?: 'left' | 'right' | 'center';
    /** Name of the field and the space it can use, for a text that can be changed in an editable PDF. */
    field?: [name: string, from: number, to: number, background?: RGB];
  };
  const names = new Map<string, number>();
  const appleFonts = new Set<string>();
  const addField = (page: PDFPage, value: string, top: number, { font, size, color, align, field }: Required<Style>) => {
    const [label, from, to, background] = field;
    const count = (names.get(label) ?? 0) + 1;
    names.set(label, count);
    const input = pdf.getForm().createTextField(`${label} ${count}`);
    // The library centers the text in the field, so this height keeps the text on its line.
    const height = size * 1.45;
    const middle = (height - font.heightAtSize(size, { descender: false })) / 2;
    input.setText(value);
    input.setAlignment({ left: TextAlignment.Left, right: TextAlignment.Right, center: TextAlignment.Center }[align]);
    input.addToPage(page, { x: from - 1, y: HEIGHT - top - middle, width: to - from + 2, height, font, textColor: color, backgroundColor: background, borderColor: undefined, borderWidth: 0 });
    input.setFontSize(size);
    input.updateAppearances(font);
    // Apple's viewers draw the fields themselves. They only read the settings of the widget, and only know
    // fonts installed on the device: Chalkboard is the one closest to Comic Sans on an iPad.
    const name = font === bold ? 'ChalkboardSE-Bold' : 'ChalkboardSE-Light';
    const { dict } = input.acroField.getWidgets()[0];
    dict.set(PDFName.of('Q'), PDFNumber.of({ left: 0, center: 1, right: 2 }[align]));
    dict.set(PDFName.of('DA'), PDFString.of(`${color.red} ${color.green} ${color.blue} rg /${name} ${size} Tf`));
    appleFonts.add(name);
  };
  const write = (page: PDFPage, text: string, x: number, top: number, { font = regular, size = 9.5, color = ink, align = 'left', field }: Style = {}) => {
    const value = clean(text);
    const width = font.widthOfTextAtSize(value, size);
    const start = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    if (editable && field) addField(page, value, top, { font, size, color, align, field });
    else page.drawText(value, { x: start, y: HEIGHT - top, font, size, color });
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

    const heading = write(page, `${documentName.toUpperCase()} N° `, LEFT, 165, { font: bold, size: 12, color: green });
    write(page, invoice.number, LEFT + heading, 165, { font: bold, size: 12, color: green, field: ['Numéro', LEFT + heading, 340] });
    if (invoice.date) write(page, `Le ${longDate(invoice.date)}`, LEFT, 184, { size: 10, field: ['Date', LEFT, 340] });
    client.forEach(([line, font], i) => write(page, line, 365, 165 + i * 14, { font, size: 10, field: ['Client', 365, RIGHT] }));

    ([['Descriptif :', subject, subjectTop], ['Lieu des travaux :', place, placeTop]] as const).forEach(([label, lines, y]) => {
      if (!lines.join('')) return;
      write(page, label, LEFT, y, { font: bold });
      lines.forEach((line, i) => write(page, line, 140, y + i * 13, { field: [label.replace(' :', ''), 140, RIGHT] }));
    });

    box(page, LEFT, tableTop, RIGHT, tableBottom);
    box(page, LEFT, tableTop, RIGHT, tableTop + 18, yellow);
    ['Désignation', 'U', 'Qté', credit ? 'Prix U.' : 'Prix H.T.', 'Total H.T.', 'T.V.A.'].forEach((label, i) =>
      write(page, label, (COLUMNS[i] + COLUMNS[i + 1]) / 2, tableTop + 12.5, { font: bold, size: 9.5, align: 'center' }));
    return page;
  };

  let page = newPage();
  let top = tableTop + 36;
  // The clauses use the whole width of the table, so the columns stop there.
  const clauses = new Map<PDFPage, [number, number]>();
  const writeClauses = (number: number) => {
    const lines = CLAUSES.flatMap((text) => wrap(text, regular, 8.5, RIGHT - LEFT - 12));
    const height = 30 + lines.length * 11;
    if (top - 10 + height > tableBottom) {
      page = newPage();
      top = tableTop + 28;
    }
    const start = top - 10;
    clauses.set(page, [start, start + height]);
    const width = write(page, `${number}) CLAUSES PARTICULIÈRES`, LEFT + 6, start + 14, { font: bold });
    rule(page, LEFT + 6, start + 16, LEFT + 6 + width, start + 16, 0.7);
    lines.forEach((line, i) => write(page, line, LEFT + 6, start + 28 + i * 11, { size: 8.5 }));
    top = start + height + 15;
  };
  const writeFlat = (line: Line) => {
    if (top > tableBottom - 6) {
      page = newPage();
      top = tableTop + 36;
    }
    write(page, `${line.text} :`, COLUMNS[1] - 8, top, { font: bold, align: 'right' });
    write(page, line.unit, (COLUMNS[1] + COLUMNS[2]) / 2, top, { align: 'center' });
    const total = lineTotal(line);
    if (total === null) return;
    write(page, money(total), COLUMNS[5] - 5, top, { align: 'right', field: ['Total', COLUMNS[4] + 2, COLUMNS[5] - 5] });
    write(page, line.vat === 10 ? '1' : '2', (COLUMNS[5] + COLUMNS[6]) / 2, top, { align: 'center', color: green, field: ['TVA', COLUMNS[5] + 2, COLUMNS[6] - 2] });
  };

  const rows = numbered(invoice.lines.filter((line) => !line.flat));
  for (const line of rows) {
    const qty = line.kind === 'work' ? quantity(line.qty) : null;
    if (!line.text && qty === null) continue;
    const title = line.kind === 'title';
    const text = wrap(line.text, title ? bold : regular, 9.5, COLUMNS[1] - LEFT - 12);
    if (title && top > tableTop + 36) top += 8;
    // A title stays with the line below it.
    if (top + (title ? 30 : 0) > tableBottom - 8) {
      page = newPage();
      top = tableTop + 36;
    }
    text.forEach((row, i) => {
      if (top > tableBottom - 8) {
        page = newPage();
        top = tableTop + 36;
      }
      const width = write(page, row, LEFT + 6, top, { font: title ? bold : regular, field: [title ? 'Catégorie' : 'Désignation', LEFT + 6, COLUMNS[1] - 4] });
      if (title) rule(page, LEFT + 6, top + 2, LEFT + 6 + width, top + 2, 0.7);
      const total = lineTotal(line);
      if (i === 0 && qty !== null) {
        write(page, line.unit, (COLUMNS[1] + COLUMNS[2]) / 2, top, { align: 'center', field: ['Unité', COLUMNS[1] + 2, COLUMNS[2] - 2] });
        const size = Math.min(9.5, (9.5 * (COLUMNS[3] - COLUMNS[2] - 8)) / regular.widthOfTextAtSize(qty, 9.5));
        write(page, qty, COLUMNS[3] - 5, top, { align: 'right', size, field: ['Quantité', COLUMNS[2] + 2, COLUMNS[3] - 5] });
      }
      if (i === 0 && total !== null) {
        write(page, money(parse(line.price)!), COLUMNS[4] - 5, top, { align: 'right', field: ['Prix', COLUMNS[3] + 2, COLUMNS[4] - 5] });
        write(page, money(total), COLUMNS[5] - 5, top, { align: 'right', field: ['Total', COLUMNS[4] + 2, COLUMNS[5] - 5] });
        write(page, line.vat === 10 ? '1' : '2', (COLUMNS[5] + COLUMNS[6]) / 2, top, { align: 'center', color: green, field: ['TVA', COLUMNS[5] + 2, COLUMNS[6] - 2] });
      }
      top += 13;
    });
    top += 4;
  }

  const yearly = invoice.lines.find((line) => line.flat);
  if (quote) writeClauses(rows.filter((line) => line.kind === 'title' && line.text).length + 1);
  if (yearly) writeFlat(yearly);
  pdf.getPages().forEach((p) => {
    const [start, end] = clauses.get(p) ?? [tableBottom, tableBottom];
    COLUMNS.slice(1, -1).forEach((x) => {
      vertical(p, x, tableTop, start);
      if (end < tableBottom) vertical(p, x, end, tableBottom);
    });
  });

  const sum = totals(invoice);
  if (quote) {
    const { signature } = invoice;
    const advance = parse(invoice.advance ?? '');
    write(page, 'PROPOSITION :', LEFT, 612, { font: bold, size: 9 });
    let y = 624;
    [
      'Présente offre valable un mois.',
      yearly
        ? `Paiement mensuel sur présentation de facture, net sans escompte en euro : ${money(Math.round(sum.total / 12))} € T.T.C.`
        : advance
          ? `Acompte à la commande : ${money(advance)} €. Solde à réception de facture, net sans escompte.`
          : 'Paiement à réception de facture, net sans escompte.',
      'Tout retard entraînera une pénalité de retard de 2 % par mois et des frais de dossier.',
      'Acceptant le règlement des sommes dues par chèques libellés à son nom en sa qualité de membre d’un centre de gestion agréé.',
      ...(signature ? [] : ['Renvoi du deuxième volet daté et signé.']),
    ].forEach((text) => {
      wrap(text, regular, 7, 268).forEach((line) => {
        write(page, line, LEFT, y, { size: 7, color: green });
        y += 9;
      });
      y += 1;
    });

    box(page, 327, 602, RIGHT, 696);
    write(page, 'Bon pour accord, date et signature du client :', 333, 614, { font: bold, size: 8.5 });
    if (signature) {
      write(page, `Le ${longDate(signature.date)}`, 333, 626, { size: 8.5 });
      const area = { width: 205, height: 58 };
      const scale = Math.min(area.width / (signature.width || 1), area.height / (signature.height || 1), 0.45);
      const x = 336 + (area.width - signature.width * scale) / 2;
      const signTop = 633 + (area.height - signature.height * scale) / 2;
      const stroke = 1.2;
      page.drawSvgPath(signature.path, { x, y: HEIGHT - signTop, scale, borderColor: ink, borderWidth: stroke / scale, borderLineCap: LineCapStyle.Round });
      shapes.get(page)!.push({ type: 'path', d: signature.path, x, y: signTop, scale, stroke });
    }
  }
  const conditions = quote ? [] : [
    ...(credit ? [
      'Conditions de règlement : factures payables à réception, net sans escompte. Tout retard entraînera une pénalité de retard de 2 % par mois.',
      'Une indemnité forfaitaire pour frais de recouvrement de 40 € est applicable et sera due en plus de la majoration de retard (décret n° 2012-1115).',
    ] : ['Conditions de règlement : factures payables à réception, net sans escompte, tout retard entraînera une pénalité de retard de 2 % par mois + frais de dossier.']),
    'Acceptant le règlement des sommes dues par chèques libellés à son nom en sa qualité de membre d’un centre de gestion agréé.',
  ];
  conditions.forEach((text, i) => write(page, text, LEFT, credit ? 681 + i * 9 : 684 + i * 11, { size: Math.min(6.8, (6.8 * (RIGHT - LEFT)) / regular.widthOfTextAtSize(clean(text), 6.8)), color: green }));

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
    values.forEach((v, i) => write(page, money(v), cols[i + 2] - 6, y, { font, size: 9, align: 'right', field: [label, cols[i + 1] + 2, cols[i + 2] - 6, yellow] }));
  };
  sum.rates.forEach((r, i) => row(`${i + 1}/ ${r.rate} %`, [r.base, r.vat, r.total], T + 31 + i * 16, regular));
  row('Totaux', [sum.base, sum.vat, sum.total], T + 66.5, bold);

  ([
    ...(quote ? [] : [['Total T.T.C.', sum.total, regular, 9.5, 17]] as const),
    ...(credit || quote ? [] : [['Acompte', sum.deposit, regular, 9.5, 35]] as const),
    [credit ? 'AVOIR - €' : quote ? 'Total T.T.C.' : 'Net à payer', sum.due, bold, 12, quote ? 40 : 62],
  ] as const).forEach(([label, value, font, size, offset]) => {
    const y = T + offset;
    write(page, `${label} :`, 340, y, { font, size });
    write(page, `${money(value)} €`, RIGHT - 10, y, { font, size, align: 'right', field: [label, 435, RIGHT - 10, yellow] });
  });

  if (appleFonts.size) {
    const form = pdf.getForm().acroForm.dict;
    const resources = pdf.context.obj({ Font: Object.fromEntries([...appleFonts].map((name) => [name, pdf.context.obj({
      Type: 'Font', Subtype: 'TrueType', BaseFont: name, Encoding: 'WinAnsiEncoding',
    })])) });
    form.set(PDFName.of('DR'), resources);
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    write(p, 'SIRET : 499 153 328 00012  ~  A.P.E. : 8130Z  ~  N° T.V.A. : FR 89 499 153 328', LEFT, 792, { size: 7.5, color: grey });
    if (pages.length > 1) write(p, `Page ${i + 1}/${pages.length}`, RIGHT, 792, { size: 7.5, color: grey, align: 'right' });
  });
  return { pdf, pages: pages.map((p) => shapes.get(p)!) };
}
