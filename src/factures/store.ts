import { NO_CLIENT, type Client, type Invoice } from './invoice';
import type { Kind } from './words';

export type Store = {
  /** Number and date of the last document created. */
  last?: { number: string; date: string };
  /** Most recent first. */
  clients: Client[];
  /** VAT proposed on a new line. */
  vat: 10 | 20;
  /** Document being written, kept if the app is closed. */
  draft?: Invoice;
  /** Number under which the draft was already created. */
  created?: string;
  /** The client as the draft was filled with, so that only what is changed since goes to the saved client. */
  card?: Client;
  /** Last documents created, most recent first, to get a PDF again. */
  invoices: Invoice[];
};

// Each kind has its own numbers and drafts, but they share the clients, kept with the invoices.
const KEYS: Record<Kind, string> = { facture: 'champot-factures', avoir: 'champot-avoirs', devis: 'champot-devis' };
export const CLIENTS_KEY = KEYS.facture;

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');

export function readStore(kind: Kind): Store {
  const empty: Store = { clients: [], vat: 20, invoices: [] };
  try {
    // The first version kept a single invoice, under "previous".
    const { previous, ...saved } = stored(KEYS[kind]);
    const all: Store = { ...empty, ...(previous && { invoices: [previous] }), ...saved, clients: stored(CLIENTS_KEY).clients ?? [] };
    const complete = (invoice: Invoice): Invoice => ({ ...invoice, client: { ...NO_CLIENT, ...invoice.client } });
    return {
      ...all,
      clients: all.clients.map((client) => ({ ...NO_CLIENT, ...client })),
      invoices: all.invoices.map(complete),
      draft: all.draft && complete(all.draft),
    };
  } catch {
    return empty;
  }
}

export function writeStore(kind: Kind, store: Store, withClients = false) {
  if (KEYS[kind] === CLIENTS_KEY) return localStorage.setItem(CLIENTS_KEY, JSON.stringify(store));
  const { clients, ...own } = store;
  localStorage.setItem(KEYS[kind], JSON.stringify(own));
  if (withClients) localStorage.setItem(CLIENTS_KEY, JSON.stringify({ ...stored(CLIENTS_KEY), clients }));
}

/** A draft worth keeping: something was typed and the document was not created. */
export const unfinished = ({ draft, created }: Store) =>
  !!draft && !created && !!(draft.client.name || draft.lines.some((l) => l.text.trim() || l.qty || l.price));
