import { NO_CLIENT, type Client, type Invoice } from './invoice';

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export const describe = (c: Client) => [c.name, c.extraName, c.address, c.poBox, `${c.postalCode} ${c.city}`.trim(), c.phone, c.email, c.place && `lieu des travaux : ${c.place}`].filter(Boolean).join(', ');

/** The client of a document with the place of its works, empty when it is their address. */
export const cardOf = ({ client, place }: Invoice): Client => ({ ...client, place: /^(meme adresse\W*)?$/.test(plain(place)) ? '' : place });

/** Saves what a document changed in its client, first in the list. An unchanged client that was deleted stays deleted. */
export function keepClient(saved: Client[], card: Client | undefined, now: Client) {
  const isSame = (client?: Client) => !!client && plain(client.name) === plain(now.name);
  // With the name of another client, the whole form is about that other client.
  const before = isSame(card) ? card! : NO_CLIENT;
  const changes = Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== before[key as keyof Client]));
  const known = saved.find(isSame);
  if (!known && !Object.keys(changes).length) return saved;
  return [{ ...(known ?? now), ...changes }, ...saved.filter((client) => client !== known)];
}

/** What to sort by: the part in capitals, as in "Mr & Mme Jean DUPONT", or else the last word. */
export function surname(name: string) {
  const words = name.split(/\s+/).filter((word) => !/^(m|mr|mrs|mme|mlle|et|&|ou)\.?$/i.test(word));
  const first = words.findIndex((word) => /\p{Lu}{2}/u.test(word) && word === word.toUpperCase());
  return first < 0 ? `${words.at(-1) ?? ''} ${name}` : words.slice(first).join(' ');
}

/** Splits a table copied from a spreadsheet or read from a CSV file, quotes included. */
function table(text: string) {
  const mark = ['\t', ';', ','].find((c) => text.includes(c)) ?? '\t';
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    rows[rows.length - 1].push(cell.replace(/\s+/g, ' ').trim());
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === mark) endCell();
    else if (c === '\n') {
      endCell();
      rows.push([]);
    } else cell += c;
  }
  endCell();
  return rows.filter((row) => row.some(Boolean));
}

const HEADERS: [keyof Client | 'firstName', RegExp][] = [
  ['firstName', /^prenoms?$/],
  ['postalCode', /^(code ?postal|cp|c\.p\.?)$/],
  ['city', /^(ville|commune|localite)s?$/],
  ['address', /^(adresse|rue|voie)s?( postale| 1| de facturation| ?\(facturation\))?$/],
  ['phone', /^(numero( de)? )?(tel(ephone)?|mobile|portable)s?\.?$/],
  ['email', /^(adresse )?(e-?mail|mail|courriel)s?$/],
  ['place', /^(lieux?|adresse)( des)? (travaux|chantier)$/],
  ['extraName', /^(entreprise|nom complementaire)$/],
  ['poBox', /^(boite postale|b\.?p\.?)$/],
  ['name', /^(noms?|clients?|raison sociale|societe)( du client| complet| de famille)?$/],
];

/** 0612345678 → 06 12 34 56 78. Spreadsheets also drop the first zero. */
const phone = (text: string) => {
  const digits = text.replace(/[\s.]/g, '').replace(/^(?=[1-9]\d{8}$)/, '0');
  return /^0\d{9}$/.test(digits) ? digits.replace(/(?=(..)+$)\B/g, ' ') : text;
};

/** Reads clients in the order name, address, postal code, city, or in any order when the first row has headers. */
export function readClients(text: string): Client[] {
  const rows = table(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  if (!rows.length) return [];
  const headers = rows[0].map((cell) => HEADERS.find(([, pattern]) => pattern.test(plain(cell)))?.[0]);
  const hasHeaders = headers.includes('name') && (rows[0].length === 1 || headers.filter(Boolean).length > 1);
  const columns = hasHeaders ? headers : (['name', 'address', 'postalCode', 'city'] as const);

  const clients = new Map<string, Client>();
  for (const row of hasHeaders ? rows.slice(1) : rows) {
    const get = (key: (typeof HEADERS)[number][0]) => row[columns.indexOf(key as never)] ?? '';
    let { name, address, postalCode, city } = { name: get('name'), address: get('address'), postalCode: get('postalCode'), city: get('city') };
    if (get('firstName')) name = `${get('firstName')} ${name}`.trim();
    // "85160 Saint-Jean-de-Monts" in a single column.
    const joined = /^(\d{5})\s+(\D.*)$/.exec(postalCode || city);
    if (joined && !(postalCode && city)) [, postalCode, city] = joined;
    // Spreadsheets drop the first zero of 01000.
    if (/^\d{4}$/.test(postalCode)) postalCode = `0${postalCode}`;
    if (name) clients.set(plain(name), { ...NO_CLIENT, name, extraName: get('extraName'), address, poBox: get('poBox'), postalCode, city, phone: phone(get('phone')), email: get('email'), place: get('place') });
  }
  return [...clients.values()];
}

/** Updates known clients without erasing what the import leaves empty, then adds the new ones. */
export function mergeClients(saved: Client[], imported: Client[]) {
  const incoming = new Map(imported.map((client) => [plain(client.name), client]));
  const updated = saved.map((client) => {
    const change = incoming.get(plain(client.name));
    if (!change) return client;
    incoming.delete(plain(client.name));
    return { ...client, ...Object.fromEntries(Object.entries(change).filter(([, value]) => value)) };
  });
  return { clients: [...updated, ...incoming.values()], added: incoming.size, updated: imported.length - incoming.size };
}

/** Excel often saves French CSV files in Windows-1252 instead of UTF-8. */
export async function readText(file: Blob) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
