import { plain } from './clients';
import { money, nextNumber, totals, type Invoice } from './invoice';
import { askToPressAgain, makeFile, showFile, takeReopened } from './output';
import { readStore, unfinished, writeStore } from './store';
import { KINDS, WORDS, type Kind } from './words';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STEP = 10;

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

/** Shows again the document that was open when the page had to be reloaded to share. */
export async function reopenFile() {
  const last = takeReopened();
  const invoice = last && readStore(last.kind).invoices.find(({ number }) => number === last.number);
  if (!invoice) return;
  await getAgain(last.kind, invoice);
  askToPressAgain();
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
  li.querySelector('small')!.textContent = `${invoice.date.split('-').reverse().join('/')}, ${`${money(totals(invoice).due)} €`.replaceAll(' ', '\u00a0')}${invoice.signature ? ', signé' : ''}`;
  const [pdf, edit] = li.querySelectorAll('button');
  pdf.setAttribute('aria-label', `PDF, ${name}`);
  edit.setAttribute('aria-label', `Corriger, ${name}`);
  pdf.addEventListener('click', () => getAgain(kind, invoice));
  edit.addEventListener('click', () => correct(kind, invoice));
  return li;
}

/** Everything written in a document, to search in it. */
function textOf(kind: Kind, invoice: Invoice) {
  const { number, date, client, subject, place, lines, signature } = invoice;
  const [y, m, d] = date.split('-').map(Number);
  const month = date && new Date(y, m - 1, d).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return plain([
    WORDS[kind].name, number, date.split('-').reverse().join('/'), month, ...Object.values(client), subject, place,
    ...lines.map((line) => line.text), money(totals(invoice).due), signature ? 'signé' : '',
  ].join(' '));
}

export function showHome() {
  const stores = KINDS.map((kind) => ({ kind, ...readStore(kind) }));
  stores.forEach((store) => {
    $(`card-${store.kind}`).textContent = unfinished(store)
      ? `En cours : ${store.draft!.client.name || 'sans client'}`
      : store.last ? `Prochain numéro : ${nextNumber(store.last.number)}` : '';
  });

  // Newest date first. Documents of the same day and kind stay in the order they were created.
  const rows = stores
    .flatMap(({ kind, invoices }) => invoices.map((invoice) => ({ kind, invoice })))
    .sort((a, b) => b.invoice.date.localeCompare(a.invoice.date));
  const search = $<HTMLInputElement>('search');
  const texts = rows.map(({ kind, invoice }) => textOf(kind, invoice));
  let shown = STEP;
  const fill = () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    const found = rows.filter((_, i) => words.every((word) => texts[i].includes(word)));
    $('history-list').replaceChildren(...found.slice(0, shown).map(({ kind, invoice }) => row(kind, invoice)));
    $('history-more').hidden = found.length <= shown;
    $('search-count').textContent = !words.length ? '' : !found.length ? 'Aucun document trouvé.' : `${found.length} document${found.length > 1 ? 's' : ''} trouvé${found.length > 1 ? 's' : ''}`;
  };
  $('history').hidden = !rows.length;
  search.oninput = () => {
    shown = STEP;
    fill();
  };
  $('history-more').onclick = () => {
    const first = shown;
    shown += STEP;
    fill();
    $('history-list').children[first].querySelector('button')!.focus();
  };
  fill();
}
