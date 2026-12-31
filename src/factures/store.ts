import { NO_CLIENT, type Client, type Invoice } from './invoice';
import type { Kind } from './words';

/** What was typed and not created yet. Its number and date are empty when they were only proposed, to be proposed again when it is opened. */
export type Draft = {
  invoice: Invoice;
  /** The client as the form was filled with, so that only what is changed since goes to the saved client. */
  card?: Client;
  /** Number of the document it corrects. */
  created?: string;
};
export type Store = {
  /** Number and date of the last document created. */
  last?: { number: string; date: string };
  /** Most recent first. */
  clients: Client[];
  /** VAT proposed on a new line. */
  vat: 10 | 20;
  /** Documents put aside, most recent first. */
  drafts: Draft[];
  /** What the form holds. Without anything to create, there is no draft. */
  draft?: Invoice;
  card?: Draft['card'];
  created?: Draft['created'];
  /** Last documents created, most recent first, to get a PDF again. */
  invoices: Invoice[];
};

// Each kind has its own numbers and drafts, but they share the clients, kept with the invoices.
const KEYS: Record<Kind, string> = { facture: 'champot-factures', avoir: 'champot-avoirs', devis: 'champot-devis' };
const CLIENTS_KEY = KEYS.facture;

const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? '{}');

export function readStore(kind: Kind): Store {
  const empty: Store = { clients: [], vat: 20, drafts: [], invoices: [] };
  try {
    // The first version kept a single invoice, under "previous".
    const { previous, ...saved } = stored(KEYS[kind]);
    const all: Store = { ...empty, ...(previous && { invoices: [previous] }), ...saved, clients: stored(CLIENTS_KEY).clients ?? [] };
    const complete = (invoice: Invoice): Invoice => ({ ...invoice, client: { ...NO_CLIENT, ...invoice.client } });
    const draft = all.draft && complete(all.draft);
    // Without a list of drafts, it comes from a version that saved the form even when it was blank or already created.
    const isDraft = saved.drafts || (!all.created && (Object.values(draft?.client ?? {}).some(Boolean) || draft?.lines.some((l) => l.text || l.qty || l.price)));
    return {
      ...all,
      clients: all.clients.map((client) => ({ ...NO_CLIENT, ...client })),
      invoices: all.invoices.map(complete),
      drafts: all.drafts.map((draft) => ({ ...draft, invoice: complete(draft.invoice) })),
      draft: isDraft ? draft : undefined,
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

/** Empties the form. What was not created yet goes with the drafts. */
export const park = ({ draft: invoice, card, created, ...store }: Store): Store =>
  invoice ? { ...store, drafts: [{ invoice, card, created }, ...store.drafts] } : store;
