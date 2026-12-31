/** A title is a category: the work lines that follow belong to it. A work line before the first title is the payment ("Versement du mois"). Without a price, a work line keeps its quantity, which is optional. The yearly price of a quote is a "flat" line, always the last one. */
export type Line = { kind: 'title' | 'work'; text: string; priced?: boolean; flat?: boolean; unit: string; qty: string; price: string; vat: 10 | 20 };
/** Also gives the fields missing from clients saved by an earlier version. The place is the usual one of the client, empty when it is their address: a document keeps its own in "place". */
export const NO_CLIENT = { name: '', extraName: '', address: '', poBox: '', postalCode: '', city: '', phone: '', email: '', place: '' };
export const SAME_PLACE = 'Même adresse.';
export type Client = typeof NO_CLIENT;
/** An SVG path, its size and the day it was drawn. */
export type Signature = { path: string; width: number; height: number; date: string };
export type Invoice = {
  number: string;
  date: string;
  client: Client;
  subject: string;
  place: string;
  lines: Line[];
  deposit: string;
  /** Asked when a quote is accepted. It does not change the total. */
  advance?: string;
  /** Only on a quote signed by the client. */
  signature?: Signature;
};

/** Reads a French number such as "1 128,50" and returns hundredths, or null when it is empty or invalid. */
export const parse = (value: string) => {
  const clean = value.replace(/[\s€]/g, '').replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(clean) ? Math.round(Number(clean) * 100) : null;
};

export const money = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\s/g, ' ');

/** A quantity as printed: "3" gives "3,00" and a range such as "3 à 4" stays as typed. Null when it is empty or invalid. */
export const quantity = (value: string) => {
  const number = parse(value);
  if (number !== null) return money(number);
  const range = value.trim().match(/^(\d+(?:[.,]\d+)?)\s*(à|a|ou|-|\/)\s*(\d+(?:[.,]\d+)?)$/i);
  return range && `${range[1]} ${range[2].toLowerCase() === 'ou' ? 'ou' : 'à'} ${range[3]}`.replaceAll('.', ',');
};

/** Total before tax in cents, or null for a line without a price. */
export const lineTotal = (line: Line) => {
  const qty = parse(line.qty);
  const price = parse(line.price);
  return line.kind === 'title' || qty === null || price === null ? null : Math.round((qty * price) / 100);
};

export const totals = (invoice: Invoice) => {
  const rates = ([10, 20] as const).map((rate) => {
    const base = invoice.lines.filter((l) => l.vat === rate).reduce((sum, l) => sum + (lineTotal(l) ?? 0), 0);
    const vat = Math.round((base * rate) / 100);
    return { rate, base, vat, total: base + vat };
  });
  const sum = (key: 'base' | 'vat' | 'total') => rates.reduce((n, r) => n + r[key], 0);
  const deposit = parse(invoice.deposit) ?? 0;
  return { rates, base: sum('base'), vat: sum('vat'), total: sum('total'), deposit, due: sum('total') - deposit };
};

/** Adds "1) " before each category that has a name, replacing a number typed by hand. */
export const numbered = (lines: Line[]) => {
  let n = 0;
  return lines.map((line) => {
    const text = line.text.trim();
    if (line.kind === 'work' || !text) return { ...line, text };
    return { ...line, text: `${++n}) ${text.replace(/^\d+\s*[).]\s*/, '').toLocaleUpperCase('fr')}` };
  });
};

export const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/** 20.075.644 → 20.075.645. Only the last group of digits and dots changes, so F-2026-009 → F-2026-010. */
export const nextNumber = (number: string) =>
  number.trim().replace(/\d[\d.]*$/, (tail) => {
    const digits = tail.replaceAll('.', '');
    const next = [...String(Number(digits) + 1).padStart(digits.length, '0')];
    const out = [...tail].reverse().map((c) => (c === '.' ? c : next.pop()!));
    return next.join('') + out.reverse().join('');
  });

/** Numeric order of two numbers with the same shape. */
export const digitsOf = (number: string) => Number(number.replace(/\D/g, ''));
