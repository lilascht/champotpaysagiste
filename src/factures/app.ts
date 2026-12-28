import { digitsOf, lineTotal, money, nextNumber, NO_CLIENT, parse, totals, type Client, type Invoice, type Line } from './invoice';
import { mergeClients, plain, readClients, readText } from './clients';
import { drawInvoice } from './pdf';
import { drawPage } from './preview';

type Store = {
  /** Number and date of the last invoice created. */
  last?: { number: string; date: string };
  /** Most recent first. */
  clients: Client[];
  /** VAT proposed on a new line. */
  vat: 10 | 20;
  /** Invoice being written, kept if the app is closed. */
  draft?: Invoice;
  /** Number under which the draft was already created. */
  created?: string;
  /** Last invoices created, most recent first, to get a PDF again. */
  invoices: Invoice[];
};

const KEY = 'champot-factures';
const KEPT = 50;
const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('form');
const groups = $<HTMLDivElement>('groups');
const list = $<HTMLUListElement>('clients');
const nameInput = $('name');
const done = $<HTMLDialogElement>('done');

const read = (): Store => {
  const empty: Store = { clients: [], vat: 20, invoices: [] };
  try {
    // The first version kept a single invoice, under "previous".
    const { previous, ...saved } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const all: Store = { ...empty, ...(previous && { invoices: [previous] }), ...saved };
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
};
let store = read();
const save = (change: Partial<Store>) => {
  store = { ...store, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
    $('storage').hidden = true;
  } catch {
    $('storage').hidden = false;
  }
};

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const shortDate = (iso: string) => iso.split('-').reverse().join('/');

// --- Categories and their lines

const workItems = () => [...groups.querySelectorAll<HTMLLIElement>('li.work')];
const field = (li: Element, key: string) => li.querySelector<HTMLInputElement>(`[data-key=${key}]`)!;
const isPriced = (li: Element) => !li.querySelector<HTMLElement>('[data-price]')!.hidden;

const title = (text = ''): Line => ({ kind: 'title', text, unit: '', qty: '', price: '', vat: 20 });
const work = (): Line => {
  const last = workItems().map(readWork).findLast((l) => l.priced);
  return { kind: 'work', text: '', priced: true, unit: last?.unit ?? 'U', qty: '', price: '', vat: last?.vat ?? store.vat };
};

const readWork = (li: Element): Line => ({
  kind: 'work',
  text: field(li, 'text').value,
  priced: isPriced(li),
  unit: field(li, 'unit').value,
  qty: field(li, 'qty').value,
  price: field(li, 'price').value,
  vat: Number(field(li, 'vat').value) as Line['vat'],
});
const readLines = () => [...groups.children].flatMap((group) => [
  title(group.querySelector<HTMLInputElement>('[data-title]')!.value),
  ...[...group.querySelectorAll('li')].map(readWork),
]);

function setPriced(li: Element, priced: boolean) {
  li.querySelectorAll<HTMLElement>('[data-price], .foot p').forEach((part) => (part.hidden = !priced));
  li.querySelector('[data-priced]')!.textContent = priced ? 'Ligne sans prix' : 'Ajouter un prix';
}

const copy = (template: string) => $<HTMLTemplateElement>(template).content.firstElementChild!.cloneNode(true) as HTMLElement;
const link = (input: HTMLElement) => {
  input.id = `field-${crypto.randomUUID()}`;
  input.previousElementSibling!.setAttribute('for', input.id);
};

// The optional payment line has the same number fields as a work line.
const payment = $('payment');
const paymentOn = $('payment-on');
const periods = [...payment.querySelectorAll<HTMLInputElement>('[name=period]')];
{
  const li = copy('work');
  li.querySelector('.foot')!.replaceChildren(li.querySelector('.foot p')!);
  $('payment-fields').append(li.querySelector('.numbers')!, li.querySelector('.foot')!);
  payment.querySelectorAll<HTMLElement>('[data-key]').forEach(link);
}

const readPayment = (): Line => ({
  kind: 'work',
  text: periods.find((input) => input.checked)!.value,
  priced: true,
  unit: field(payment, 'unit').value,
  qty: field(payment, 'qty').value,
  price: field(payment, 'price').value,
  vat: Number(field(payment, 'vat').value) as Line['vat'],
});

function showPayment(line?: Line) {
  paymentOn.checked = !!line;
  $('payment-fields').hidden = !line;
  (periods.find((input) => input.value === line?.text) ?? periods[0]).checked = true;
  const { unit, qty, price, vat } = line ?? { unit: 'U', qty: '', price: '', vat: store.vat };
  Object.entries({ unit, qty, price, vat }).forEach(([key, value]) => (field(payment, key).value = String(value)));
}
paymentOn.addEventListener('change', () => ($('payment-fields').hidden = !paymentOn.checked));

function addLine(group: Element, line: Line) {
  const li = copy('work');
  li.querySelectorAll<HTMLInputElement>('[data-key]').forEach((input) => {
    link(input);
    input.value = String(line[input.dataset.key as keyof Line]);
  });
  setPriced(li, line.priced ?? !!(line.qty || line.price || !line.text));
  li.querySelector('[data-priced]')!.addEventListener('click', () => {
    const priced = !isPriced(li);
    field(li, 'price').value = '';
    li.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
    setPriced(li, priced);
    setError('lines');
    changed();
    field(li, priced && field(li, 'qty').value ? 'price' : 'qty').focus();
  });
  li.querySelector('[data-remove]')!.addEventListener('click', () => {
    const near = li.nextElementSibling ?? li.previousElementSibling;
    li.remove();
    setError('lines');
    changed();
    (near ? field(near, 'text') : group.querySelector<HTMLElement>('[data-add]')!).focus();
  });
  group.querySelector('ol')!.append(li);
  return li;
}

function addGroup(text = '') {
  const group = copy('group');
  const input = group.querySelector<HTMLInputElement>('[data-title]')!;
  link(input);
  input.value = text;
  group.querySelector('[data-add]')!.addEventListener('click', () => {
    const li = addLine(group, work());
    changed();
    field(li, 'text').focus();
  });
  group.querySelector('[data-remove-group]')!.addEventListener('click', () => {
    const filled = input.value.trim() || [...group.querySelectorAll('li')].map(readWork).some((l) => l.text.trim() || l.qty || l.price);
    if (filled && !confirm('Supprimer cette catégorie et toutes ses lignes ?')) return;
    group.remove();
    if (!groups.children.length) addLine(addGroup(), work());
    setError('lines');
    changed();
    groups.lastElementChild!.querySelector<HTMLElement>('[data-title]')!.focus();
  });
  groups.append(group);
  return group;
}

// --- Whole invoice

const readForm = (): Invoice => {
  const value = (id: string) => $(id).value.trim();
  return {
    number: value('number'),
    date: value('date'),
    client: Object.fromEntries(Object.keys(NO_CLIENT).map((key) => [key, value(key)])) as Client,
    subject: value('subject'),
    place: value('place'),
    lines: [...(paymentOn.checked ? [readPayment()] : []), ...readLines()],
    deposit: value('deposit'),
  };
};

const blank = (): Invoice => ({
  number: store.last ? nextNumber(store.last.number) : '',
  date: today(),
  client: NO_CLIENT,
  subject: 'Maintenance des espaces verts.',
  place: 'Même adresse.',
  lines: [title(), { ...work(), unit: 'U' }],
  deposit: '',
});

function show(invoice: Invoice) {
  const { client, lines: rows, ...rest } = invoice;
  Object.entries({ ...rest, ...client }).forEach(([id, value]) => ($(id).value = value));
  groups.replaceChildren();
  const paid = periods.some((input) => input.value === rows[0]?.text) ? rows[0] : undefined;
  showPayment(paid);
  let group: Element | undefined;
  for (const line of rows) {
    if (line === paid) continue;
    if (line.kind === 'title') group = addGroup(line.text);
    else addLine((group ??= addGroup()), line);
  }
  form.querySelectorAll('.error').forEach((p) => (p.textContent = ''));
  form.querySelectorAll('[aria-invalid]').forEach((input) => input.removeAttribute('aria-invalid'));
  changed();
}

function changed() {
  const invoice = readForm();
  save({ draft: invoice });

  [...groups.children].forEach((group, i) => {
    group.querySelector('label')!.textContent = `Catégorie ${i + 1}`;
    group.setAttribute('aria-label', `Catégorie ${i + 1}`);
    group.querySelectorAll('[data-name]').forEach((label, j) => (label.textContent = `Ligne ${j + 1}`));
  });
  workItems().forEach((li) => (li.querySelector('[data-total]')!.textContent = `${money(lineTotal(readWork(li)) ?? 0)} €`));
  if (paymentOn.checked) payment.querySelector('[data-total]')!.textContent = `${money(lineTotal(readPayment()) ?? 0)} €`;
  const sum = totals(invoice);
  const rows: [string, number][] = [
    ['Total H.T.', sum.base],
    ...sum.rates.filter((r) => r.base).map((r): [string, number] => [`T.V.A. ${r.rate} %`, r.vat]),
    ['Total T.T.C.', sum.total],
  ];
  $('totals').replaceChildren(...rows.flatMap(([label, value]) => [
    Object.assign(document.createElement('dt'), { textContent: label }),
    Object.assign(document.createElement('dd'), { textContent: `${money(value)} €` }),
  ]));
  $('due').textContent = `${money(sum.due)} €`;

  document.querySelector('h1')!.textContent = store.created ? `Facture ${store.created}` : 'Quoi de neuf ma bavette ?';
  $('number-hint').textContent = store.last
    ? `Dernière facture : ${store.last.number}, le ${shortDate(store.last.date)}`
    : 'Entrez le numéro de cette facture, par exemple 20.075.645. Les suivants se rempliront tout seuls.';
  $('open-history').hidden = !store.invoices.length;
  $('forget').hidden = !store.clients.some((c) => plain(c.name) === plain(invoice.client.name));
}

const start = () => {
  save({ created: undefined });
  show(blank());
  scrollTo(0, 0);
};

// --- Client suggestions

const describe = (c: Client) => [c.name, c.extraName, c.address, c.poBox, `${c.postalCode} ${c.city}`.trim()].filter(Boolean).join(', ');

let matches: Client[] = [];
let active = -1;

function closeList() {
  list.hidden = true;
  active = -1;
  nameInput.setAttribute('aria-expanded', 'false');
  nameInput.removeAttribute('aria-activedescendant');
}

function openList() {
  const words = plain(nameInput.value).split(/\s+/);
  matches = store.clients.filter((c) => {
    const text = plain(Object.values(c).join(' '));
    return words.every((word) => text.includes(word));
  }).slice(0, 30);
  closeList();
  if (!matches.length) return;
  list.replaceChildren(...matches.map((client, i) => {
    const li = Object.assign(document.createElement('li'), { id: `client-${i}`, role: 'option' });
    li.setAttribute('aria-selected', 'false');
    li.append(
      Object.assign(document.createElement('strong'), { textContent: client.name }),
      Object.assign(document.createElement('span'), { textContent: describe({ ...client, name: '' }) }),
    );
    li.addEventListener('click', () => pick(client));
    return li;
  }));
  list.hidden = false;
  nameInput.setAttribute('aria-expanded', 'true');
}

function pick(client: Client) {
  Object.entries(client).forEach(([id, value]) => ($(id).value = value));
  setError('name');
  closeList();
  changed();
}

nameInput.addEventListener('focus', openList);
nameInput.addEventListener('click', openList);
nameInput.addEventListener('input', openList);
nameInput.addEventListener('blur', closeList);
list.addEventListener('mousedown', (e) => e.preventDefault());
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeList();
  if (e.key === 'Enter' && active >= 0) {
    e.preventDefault();
    pick(matches[active]);
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  if (list.hidden) openList();
  if (list.hidden) return;
  list.children[active]?.setAttribute('aria-selected', 'false');
  active = (active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1) + matches.length) % matches.length;
  list.children[active].setAttribute('aria-selected', 'true');
  list.children[active].scrollIntoView({ block: 'nearest' });
  nameInput.setAttribute('aria-activedescendant', `client-${active}`);
});

$('forget').addEventListener('click', () => {
  save({ clients: store.clients.filter((c) => plain(c.name) !== plain(nameInput.value)) });
  changed();
  nameInput.focus();
});

// --- Client import

const importer = $<HTMLDialogElement>('import');
const importText = $<HTMLTextAreaElement>('import-text');

function previewImport(message = '') {
  const found = readClients(importText.value);
  const { added, updated } = mergeClients(store.clients, found);
  const count = (n: number, one: string, many: string) => (n ? `${n} ${n > 1 ? many : one}` : '');
  const summary = message
    || [count(added, 'nouveau client', 'nouveaux clients'), count(updated, 'client mis à jour', 'clients mis à jour')].filter(Boolean).join(', ');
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

$('open-import').addEventListener('click', () => {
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
  save({ clients: mergeClients(store.clients, readClients(importText.value)).clients });
  importer.close();
  changed();
  nameInput.focus();
});
$('import-close').addEventListener('click', () => importer.close());

// --- Checks

function setError(id: string, message = '') {
  $(`${id}-error`).textContent = message;
  if (id !== 'lines' && id !== 'payment') message ? $(id).setAttribute('aria-invalid', 'true') : $(id).removeAttribute('aria-invalid');
  return message;
}

function check(invoice: Invoice) {
  let first: HTMLElement | undefined;
  const test = (id: string, message: string) => {
    if (setError(id, message)) first ??= $(id === 'lines' ? 'lines-error' : id);
  };
  test('number', /\d/.test(invoice.number) ? '' : 'Entrez le numéro de la facture.');
  test('date', invoice.date ? '' : 'Choisissez une date.');
  test('name', invoice.client.name ? '' : 'Entrez le nom du client.');

  // Marks the wrong fields and returns the first one.
  const mark = (parent: Element, wrong: Record<string, boolean | undefined>) => {
    let found: HTMLElement | undefined;
    Object.entries(wrong).forEach(([key, isWrong]) => {
      const input = field(parent, key);
      isWrong ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid');
      if (isWrong) found ??= input;
    });
    return found;
  };
  const pay = readPayment();
  const missing = mark(payment, { qty: paymentOn.checked && parse(pay.qty) === null, price: paymentOn.checked && parse(pay.price) === null });
  if (setError('payment', missing ? 'Remplissez la quantité et le prix du versement, ou décochez-le.' : '')) first ??= missing;

  let bad: HTMLElement | undefined;
  workItems().forEach((li) => {
    const line = readWork(li);
    const used = !!(line.text.trim() || line.qty.trim() || line.price.trim());
    const wrong = { text: used && !line.text.trim(), qty: used && (line.priced || !!line.qty.trim()) && parse(line.qty) === null, price: used && line.priced && parse(line.price) === null };
    const found = mark(li, wrong);
    bad ??= found;
  });
  setError('lines', bad ? bad.dataset.key === 'text' ? 'Écrivez le texte de la ligne entourée en rouge, ou supprimez-la.' : 'Vérifiez la quantité ou le prix entouré en rouge.'
    : invoice.lines.some((l) => lineTotal(l) !== null) ? '' : 'Ajoutez un prix sur au moins une ligne.');
  if ($('lines-error').textContent) first ??= bad ?? $('lines-error');
  test('deposit', invoice.deposit && parse(invoice.deposit) === null ? 'Entrez un montant, par exemple 150,00.' : '');
  first?.focus();
  return !first;
}

// --- PDF

let file: File | undefined;

const logo = $<HTMLImageElement>('logo').src;
const load = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return response.arrayBuffer();
};
const fonts = $('pages').dataset as { regular: string; bold: string };

async function draw(invoice: Invoice) {
  const [image, regular, bold] = await Promise.all([logo, fonts.regular, fonts.bold].map(load));
  return drawInvoice(invoice, { logo: image, regular, bold });
}

// The preview uses the same font files as the PDF.
[['400', fonts.regular], ['700', fonts.bold]].forEach(([weight, url]) =>
  document.fonts.add(new FontFace('Facture', `url(${url})`, { weight })));

// The preview also works on an unfinished invoice.
$('preview').addEventListener('click', async () => {
  try {
    const { pages } = await draw(readForm());
    $('pages').replaceChildren(...pages.map((shapes, i) => drawPage(shapes, logo, `Page ${i + 1} sur ${pages.length}`)));
    $<HTMLDialogElement>('viewer').showModal();
    $('pages').scrollTop = 0;
  } catch (error) {
    console.error(error);
    alert('L’aperçu n’a pas pu s’afficher. Vos informations sont conservées : fermez puis rouvrez la page, et réessayez.');
  }
});
$('viewer-close').addEventListener('click', () => $<HTMLDialogElement>('viewer').close());

async function create() {
  const invoice = readForm();
  if (!check(invoice)) return;
  const { last } = store;
  if (last && invoice.number !== store.created && digitsOf(invoice.number) <= digitsOf(last.number)
    && !confirm(`Le numéro ${invoice.number} ne suit pas la dernière facture (${last.number}). Il a peut-être déjà servi. Créer la facture quand même ?`)) {
    $('number').focus();
    return;
  }

  await makeFile(invoice);

  const priced = invoice.lines.findLast((l) => lineTotal(l) !== null)!;
  const corrected = invoice.number === store.created ? store.invoices.findIndex((i) => i.number === invoice.number) : -1;
  save({
    // Correcting an older invoice does not change the next number.
    last: last && invoice.number === store.created && invoice.number !== last.number ? last : { number: invoice.number, date: invoice.date },
    clients: [invoice.client, ...store.clients.filter((c) => plain(c.name) !== plain(invoice.client.name))],
    vat: priced.vat,
    created: invoice.number,
    invoices: corrected < 0 ? [invoice, ...store.invoices].slice(0, KEPT) : store.invoices.with(corrected, invoice),
  });
  changed();
  // Asks the browser not to clear the saved data when space runs low.
  navigator.storage?.persist?.();
  showFile(invoice);
}

async function makeFile(invoice: Invoice) {
  const { pdf } = await draw(invoice);
  const bytes = await pdf.save();
  const fileName = `Facture ${invoice.number} ${invoice.client.name}`.replace(/[\\/:*?"<>|]+/g, '-');
  file = new File([bytes as BlobPart], `${fileName}.pdf`, { type: 'application/pdf' });
}

function showFile(invoice: Invoice, old = false) {
  const link = $<HTMLAnchorElement>('download');
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(file!);
  link.download = file!.name;
  const canShare = !!navigator.canShare?.({ files: [file!] });
  $('share').hidden = !canShare;
  $('next').hidden = $('edit').hidden = old;
  $('done-close').hidden = !old;
  $('done-title').textContent = `Facture ${invoice.number} prête`;
  $('done-text').textContent = `${invoice.client.name}, ${money(totals(invoice).due)} € à payer.`;
  done.showModal();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $<HTMLButtonElement>('create');
  button.disabled = true;
  try {
    await create();
  } catch (error) {
    console.error(error);
    alert('La facture n’a pas pu être créée. Vos informations sont conservées : fermez puis rouvrez la page, et réessayez.');
  } finally {
    button.disabled = false;
  }
});

$('share').addEventListener('click', () => {
  navigator.share({ files: [file!], title: file!.name }).catch((error) => {
    if (error.name !== 'AbortError') $('done-text').textContent = 'L’envoi n’a pas fonctionné. Téléchargez le PDF à la place.';
  });
});
$('next').addEventListener('click', () => {
  done.close();
  start();
});
$('edit').addEventListener('click', () => done.close());
$('done-close').addEventListener('click', () => done.close());

// --- Last invoices

const history = $<HTMLDialogElement>('history');

function reopen(invoice: Invoice) {
  const now = JSON.stringify(readForm());
  const kept = [blank(), ...store.invoices].some((i) => JSON.stringify(i) === now);
  if (!kept && !confirm(`La facture en cours n’est pas créée et sera effacée. Ouvrir la facture ${invoice.number} ?`)) return;
  history.close();
  save({ created: invoice.number });
  show(invoice);
  scrollTo(0, 0);
}

async function getAgain(invoice: Invoice) {
  try {
    await makeFile(invoice);
    showFile(invoice, true);
  } catch (error) {
    console.error(error);
    alert('Le PDF n’a pas pu être créé. La facture est conservée : fermez puis rouvrez la page, et réessayez.');
  }
}

$('open-history').addEventListener('click', () => {
  $('history-list').replaceChildren(...store.invoices.map((invoice) => {
    const li = copy('old-invoice');
    li.querySelector('strong')!.textContent = `${invoice.number}, ${invoice.client.name}`;
    li.querySelector('span')!.textContent = `${shortDate(invoice.date)}, ${money(totals(invoice).due)} €`;
    const [pdf, edit] = li.querySelectorAll('button');
    pdf.setAttribute('aria-label', `PDF de la facture ${invoice.number}`);
    edit.setAttribute('aria-label', `Corriger la facture ${invoice.number}`);
    pdf.addEventListener('click', () => getAgain(invoice));
    edit.addEventListener('click', () => reopen(invoice));
    return li;
  }));
  history.showModal();
});
$('history-close').addEventListener('click', () => history.close());

// --- Page

// Enter moves on instead of creating the invoice by accident.
form.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
});
form.addEventListener('input', (e) => {
  const input = e.target as HTMLElement;
  input.removeAttribute('aria-invalid');
  if (input.id && document.getElementById(`${input.id}-error`)) setError(input.id);
  if (groups.contains(input) || payment.contains(input)) setError('lines');
  if (payment.contains(input)) setError('payment');
  changed();
});
$('add-group').addEventListener('click', () => {
  const group = addGroup();
  addLine(group, work());
  changed();
  group.querySelector<HTMLElement>('[data-title]')!.focus();
});
$('reset').addEventListener('click', () => {
  if (store.created || confirm('Effacer cette facture et recommencer ? Les clients enregistrés sont conservés.')) start();
});

const network = () => ($('offline').hidden = navigator.onLine);
addEventListener('online', network);
addEventListener('offline', network);
network();

if (store.draft && !store.created) show({ ...store.draft, number: store.draft.number || blank().number });
else start();

if (import.meta.env.PROD) navigator.serviceWorker?.register('/factures-sw.js', { scope: '/factures' });
