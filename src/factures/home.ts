import { cardOf, plain } from './clients';
import { money, nextNumber, totals, type Invoice } from './invoice';
import { askToPressAgain, makeFile, showFile, takeReopened } from './output';
import { park, readStore, writeStore, type Draft } from './store';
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
  writeStore(kind, { ...park(readStore(kind)), created: invoice.number, card: cardOf(invoice) });
  location.href = `?doc=${kind}&ouvert`;
}

/** Everything saved, without this draft. */
function without(kind: Kind, draft: Draft) {
  const store = park(readStore(kind));
  const position = store.drafts.findIndex((other) => JSON.stringify(other) === JSON.stringify(draft));
  return { ...store, drafts: store.drafts.filter((_, i) => i !== position) };
}

function draftRow(kind: Kind, draft: Draft) {
  const li = $<HTMLTemplateElement>('draft-row').content.firstElementChild!.cloneNode(true) as HTMLElement;
  const { invoice, card, created } = draft;
  const name = `${WORDS[kind].name} ${created ?? invoice.number}`.trim();
  const client = invoice.client.name || 'Sans client';
  li.querySelector('strong')!.textContent = name;
  li.querySelector('span')!.textContent = client;
  li.querySelector('small')!.textContent = `${created ? 'Correction, ' : ''}${`${money(totals(invoice).due)} €`.replaceAll(' ', '\u00a0')}`;
  const [resume, bin] = li.querySelectorAll('button');
  resume.setAttribute('aria-label', `Reprendre, ${name}, ${client}`);
  resume.addEventListener('click', () => {
    writeStore(kind, { ...without(kind, draft), draft: invoice, card, created });
    location.href = `?doc=${kind}&ouvert`;
  });
  bin.setAttribute('aria-label', `Supprimer le brouillon, ${name}, ${client}`);
  bin.addEventListener('click', () => {
    if (!confirm(`Supprimer ce brouillon pour toujours ? ${name}, ${client}.`)) return;
    writeStore(kind, without(kind, draft));
    showHome();
    (document.querySelector<HTMLElement>('#drafts-list button') ?? document.querySelector<HTMLElement>('#home a')!).focus();
  });
  return li;
}

function remove(kind: Kind, invoice: Invoice) {
  const { name, The } = WORDS[kind];
  if (!confirm(`Supprimer pour toujours ? ${name} ${invoice.number}, ${invoice.client.name}, ${money(totals(invoice).due)} €.\n\n${The} disparaîtra de cet appareil. Le PDF déjà rangé dans vos dossiers n’est pas supprimé.`)) return;
  const store = park(readStore(kind));
  const invoices = store.invoices.filter(({ number }) => number !== invoice.number);
  // Without the last document, its number can be used again.
  const last = store.last?.number === invoice.number ? invoices[0] && { number: invoices[0].number, date: invoices[0].date } : store.last;
  writeStore(kind, { ...store, invoices, last, drafts: store.drafts.filter(({ created }) => created !== invoice.number) });
  showHome();
  $('search').focus();
}

const eraseDialog = $<HTMLDialogElement>('erase-dialog');
$('erase').addEventListener('click', () => {
  $<HTMLInputElement>('erase-clients').checked = false;
  $('erase-clients-label').hidden = !readStore('facture').clients.length;
  eraseDialog.showModal();
});
$('erase-close').addEventListener('click', () => eraseDialog.close());
$('erase-confirm').addEventListener('click', () => {
  const withClients = $<HTMLInputElement>('erase-clients').checked;
  KINDS.forEach((kind) => writeStore(kind, { clients: withClients ? [] : readStore(kind).clients, vat: 20, drafts: [], invoices: [] }));
  $<HTMLInputElement>('search').value = '';
  eraseDialog.close();
  showHome();
});

function row(kind: Kind, invoice: Invoice) {
  const li = $<HTMLTemplateElement>('old-invoice').content.firstElementChild!.cloneNode(true) as HTMLElement;
  const name = `${WORDS[kind].name} ${invoice.number}`;
  li.querySelector('strong')!.textContent = name;
  li.querySelector('span')!.textContent = invoice.client.name;
  li.querySelector('small')!.textContent = `${invoice.date.split('-').reverse().join('/')}, ${`${money(totals(invoice).due)} €`.replaceAll(' ', '\u00a0')}${invoice.signature ? ', signé' : ''}`;
  const [pdf, edit, bin] = li.querySelectorAll('button');
  pdf.setAttribute('aria-label', `PDF, ${name}`);
  edit.setAttribute('aria-label', `Corriger, ${name}`);
  pdf.addEventListener('click', () => getAgain(kind, invoice));
  edit.addEventListener('click', () => correct(kind, invoice));
  bin.setAttribute('aria-label', `Supprimer, ${name}`);
  bin.addEventListener('click', () => remove(kind, invoice));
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
  const stores = KINDS.map((kind) => ({ kind, ...park(readStore(kind)) }));
  stores.forEach((store) => {
    $(`card-${store.kind}`).textContent = store.last ? `Prochain numéro : ${nextNumber(store.last.number)}` : '';
  });
  const drafts = stores.flatMap(({ kind, drafts }) => drafts.map((draft) => draftRow(kind, draft)));
  $('drafts-list').replaceChildren(...drafts);
  $('drafts').hidden = !drafts.length;

  // No total here: the home screen can be shown to a client.
  $('card-clients').textContent = 'Ajouter, modifier, importer';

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
  $('erase').hidden = !stores.some((store) => store.invoices.length || store.last || store.clients.length || store.drafts.length);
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
