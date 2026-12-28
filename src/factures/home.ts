import { money, nextNumber, totals, type Invoice } from './invoice';
import { makeFile, showFile } from './output';
import { readStore, unfinished, writeStore } from './store';
import { KINDS, WORDS, type Kind } from './words';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SHOWN = 5;

async function getAgain(kind: Kind, invoice: Invoice) {
  try {
    await makeFile(kind, invoice);
    showFile(kind, invoice, (signed) => {
      const store = readStore(kind);
      writeStore(kind, { ...store, invoices: store.invoices.map((i) => (i.number === signed.number ? signed : i)) });
      showHome();
    }, true);
  } catch (error) {
    console.error(error);
    alert(`Le PDF n’a pas pu être créé. ${WORDS[kind].The} ${WORDS[kind].saved} : fermez puis rouvrez la page, et réessayez.`);
  }
}

function correct(kind: Kind, invoice: Invoice) {
  const store = readStore(kind);
  if (unfinished(store) && !confirm(`${WORDS[kind].unsaved} Ouvrir ${WORDS[kind].the} ${invoice.number} ?`)) return;
  writeStore(kind, { ...store, draft: invoice, created: invoice.number });
  location.href = `?doc=${kind}&corriger`;
}

function row(kind: Kind, invoice: Invoice) {
  const li = $<HTMLTemplateElement>('old-invoice').content.firstElementChild!.cloneNode(true) as HTMLElement;
  const name = `${WORDS[kind].name} ${invoice.number}`;
  li.querySelector('strong')!.textContent = name;
  li.querySelector('span')!.textContent = invoice.client.name;
  li.querySelector('small')!.textContent = `${invoice.date.split('-').reverse().join('/')}, ${money(totals(invoice).due)} €${invoice.signature ? ', signé' : ''}`;
  const [pdf, edit] = li.querySelectorAll('button');
  pdf.setAttribute('aria-label', `PDF, ${name}`);
  edit.setAttribute('aria-label', `Corriger, ${name}`);
  pdf.addEventListener('click', () => getAgain(kind, invoice));
  edit.addEventListener('click', () => correct(kind, invoice));
  return li;
}

export function showHome() {
  const stores = KINDS.map((kind) => ({ kind, ...readStore(kind) }));
  stores.forEach((store) => {
    $(`card-${store.kind}`).textContent = unfinished(store)
      ? `En cours : ${store.draft!.client.name || 'sans client'}`
      : store.last ? `Prochain numéro : ${nextNumber(store.last.number)}` : 'Aucun pour le moment';
  });

  // Newest date first. Documents of the same day and kind stay in the order they were created.
  const rows = stores
    .flatMap(({ kind, invoices }) => invoices.map((invoice) => ({ kind, invoice })))
    .sort((a, b) => b.invoice.date.localeCompare(a.invoice.date));
  const fill = (count: number) => {
    $('history-list').replaceChildren(...rows.slice(0, count).map(({ kind, invoice }) => row(kind, invoice)));
    $('history-more').hidden = rows.length <= count;
  };
  $('history').hidden = !rows.length;
  $('history-more').onclick = () => {
    fill(rows.length);
    $('history-list').children[SHOWN].querySelector('button')!.focus();
  };
  fill(SHOWN);
}
