import { cardOf } from './clients';
import { money, parse, type Invoice, type Line } from './invoice';
import { park, readStore, writeStore } from './store';

const NOTE = 'champot-from-quote';

/** Prepares an invoice from a quote and opens it, to be checked before it is created. */
export function toInvoice(quote: Invoice) {
  const { signature, advance = '', ...rest } = quote;
  const flat = quote.lines.find((line) => line.flat);
  // A yearly quote is paid in twelve parts, on the payment line of the invoices.
  const month: Line[] = flat ? [{
    kind: 'work', text: 'Versement du mois', priced: true, unit: 'U', qty: '1', vat: flat.vat,
    price: money(Math.round((parse(flat.price) ?? 0) / 12)),
  }] : [];
  const draft: Invoice = {
    ...rest,
    number: '',
    date: '',
    lines: [...month, ...quote.lines.filter((line) => !line.flat)],
    deposit: flat ? '' : advance,
    advance: '',
  };
  writeStore('facture', { ...park(readStore('facture')), draft, card: cardOf(quote) });
  sessionStorage.setItem(NOTE, [
    `Facture préparée à partir du devis ${quote.number}. Vérifiez-la, puis appuyez sur «\u00a0Créer la facture\u00a0».`,
    flat ? 'Le prix est celui d’un mois : le forfait annuel divisé par 12.' : '',
    draft.deposit ? `L’acompte de ${draft.deposit} € est déjà déduit : effacez-le s’il n’a pas été payé.` : '',
  ].filter(Boolean).join(' '));
  location.href = '?doc=facture&ouvert';
}

/** What to check on the invoice that was just prepared. */
export function takeNote() {
  const note = sessionStorage.getItem(NOTE) ?? '';
  sessionStorage.removeItem(NOTE);
  return note;
}
