import { describe, mergeClients, plain, readClients, readText, surname } from './clients';
import { NO_CLIENT, type Client } from './invoice';
import { readStore, writeStore } from './store';

const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
const STEP = 30;
const FIELDS = Object.keys(NO_CLIENT) as (keyof Client)[];

const clients = () => readStore('facture').clients;
const count = (n: number, one: string, many: string) => (n ? `${n} ${n > 1 ? many : one}` : '');
const same = (name: string) => (client: Client) => plain(client.name) === plain(name);

/** Always starts from what is saved now: another tab may have changed it. */
function save(change: (saved: Client[]) => Client[]) {
  const store = readStore('facture');
  try {
    writeStore('facture', { ...store, clients: change(store.clients) });
    return true;
  } catch (error) {
    console.error(error);
    alert('Les clients n’ont pas pu être enregistrés : cet appareil n’a plus assez de place pour l’application.');
    return false;
  }
}

// --- List

let shown = STEP;

function row(client: Client) {
  const li = $<HTMLTemplateElement>('person-row').content.firstElementChild!.cloneNode(true) as HTMLElement;
  li.querySelector('strong')!.textContent = client.name;
  const [details, place] = li.querySelectorAll('span');
  details.textContent = describe({ ...client, name: '', place: '' });
  place.textContent = client.place && `Lieu des travaux : ${client.place}`;
  const [edit, bin] = li.querySelectorAll('button');
  edit.setAttribute('aria-label', `Modifier ${client.name}`);
  edit.addEventListener('click', () => open(client));
  bin.setAttribute('aria-label', `Supprimer ${client.name}`);
  bin.addEventListener('click', () => {
    if (!confirm(`Supprimer la fiche de ${client.name} ?\n\nSes factures, devis et avoirs sont conservés.`)) return;
    if (!save((saved) => saved.filter((c) => !same(client.name)(c)))) return;
    fill(`La fiche de ${client.name} est supprimée.`);
    $('people-search').focus();
  });
  return li;
}

function fill(message = '') {
  const all = clients().map((client) => ({ client, key: plain(surname(client.name)), text: plain(Object.values(client).join(' ')) }))
    .sort((a, b) => a.key.localeCompare(b.key) || a.text.localeCompare(b.text));
  const words = plain($('people-search').value).split(/\s+/).filter(Boolean);
  const found = all.filter(({ text }) => words.every((word) => text.includes(word)));
  $('people-list').replaceChildren(...found.slice(0, shown).map(({ client }) => row(client)));
  $('people-more').hidden = found.length <= shown;
  $('people-tools').hidden = !all.length;
  $('people-count').textContent = [message, !all.length ? 'Aucun client enregistré sur cet appareil.'
    : !words.length ? count(all.length, 'client', 'clients')
    : count(found.length, 'client trouvé', 'clients trouvés') || (message ? '' : 'Aucun client trouvé.')].filter(Boolean).join(' ');
}

$('people-search').addEventListener('input', () => {
  shown = STEP;
  fill();
});
$('people-more').addEventListener('click', () => {
  const first = shown;
  shown += STEP;
  fill();
  $('people-list').children[first].querySelector('button')!.focus();
});

// --- One client

const dialog = $<HTMLDialogElement>('person');
/** Name of the client being changed, empty for a new one. */
let editing = '';

const personError = (message = '') => {
  $('person-name-error').textContent = message;
  message ? $('person-name').setAttribute('aria-invalid', 'true') : $('person-name').removeAttribute('aria-invalid');
};

function open(client?: Client) {
  editing = client?.name ?? '';
  FIELDS.forEach((key) => ($(`person-${key}`).value = client?.[key] ?? ''));
  $('person-title').textContent = client ? 'Modifier le client' : 'Nouveau client';
  personError();
  dialog.showModal();
}

$('person-add').addEventListener('click', () => open());
$('person-close').addEventListener('click', () => dialog.close());
$('person-name').addEventListener('input', () => personError());
$<HTMLFormElement>('person-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const client = Object.fromEntries(FIELDS.map((key) => [key, $(`person-${key}`).value.trim()])) as Client;
  const taken = !same(editing)(client) && clients().some(same(client.name));
  if (!client.name || taken) {
    personError(client.name ? 'Un autre client porte déjà ce nom. Ajoutez par exemple le prénom.' : 'Entrez le nom du client.');
    $('person-name').focus();
    return;
  }
  const done = save((saved) => {
    const i = editing ? saved.findIndex(same(editing)) : -1;
    return i < 0 ? [client, ...saved] : saved.with(i, client);
  });
  if (!done) return;
  dialog.close();
  fill(`La fiche de ${client.name} est enregistrée.`);
});

// --- Import

const importer = $<HTMLDialogElement>('import');
const importText = $<HTMLTextAreaElement>('import-text');

/** Adds the imported clients to the list, or keeps only them. */
function combine(saved: Client[], found: Client[]) {
  const merged = mergeClients(saved, found);
  if (!$('import-replace').checked || !found.length) return { ...merged, removed: 0 };
  return { ...merged, clients: found, removed: merged.clients.length - found.length };
}

function previewImport(message = '') {
  const found = readClients(importText.value);
  const { added, updated, removed } = combine(clients(), found);
  const summary = message
    || [count(added, 'nouveau client', 'nouveaux clients'), count(updated, 'client mis à jour', 'clients mis à jour'),
      count(removed, 'fiche absente du fichier sera supprimée', 'fiches absentes du fichier seront supprimées')].filter(Boolean).join(', ');
  const items = found.slice(0, 3).map(describe);
  if (found.length > 3) items.push(`et ${found.length - 3} de plus`);
  const ul = document.createElement('ul');
  ul.append(...items.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  $('import-preview').replaceChildren(
    ...(summary ? [Object.assign(document.createElement('p'), { textContent: summary })] : []),
    ...(items.length ? [ul] : []),
  );
  $<HTMLButtonElement>('import-save').disabled = !found.length;
}

$('import-replace').addEventListener('change', () => previewImport());
$('open-import').addEventListener('click', () => {
  $('import-replace').checked = false;
  importText.value = '';
  previewImport();
  importer.showModal();
});
importText.addEventListener('input', () => previewImport());
$('import-pick').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async () => {
  const input = $('import-file');
  const [chosen] = input.files!;
  input.value = '';
  if (!chosen) return;
  const text = await readText(chosen);
  // An Excel workbook is a ZIP file, not text.
  const readable = !text.includes('\0') && !text.startsWith('PK');
  importText.value = readable ? text : '';
  previewImport(readable ? '' : 'Ce fichier n’est pas un CSV. Dans Excel, copiez les cellules et collez-les ici, ou enregistrez le fichier au format CSV.');
});
$('import-save').addEventListener('click', () => {
  const found = readClients(importText.value);
  const { added, updated } = combine(clients(), found);
  if (!save((saved) => combine(saved, found).clients)) return;
  importer.close();
  $('people-search').value = '';
  shown = STEP;
  fill(`Import terminé : ${[count(added, 'nouveau', 'nouveaux'), updated && `${updated} mis à jour`].filter(Boolean).join(', ')}.`);
  navigator.storage?.persist?.();
});
$('import-close').addEventListener('click', () => importer.close());

export function showPeople() {
  document.title = 'Mes clients | Champot Paysagiste';
  fill();
}
