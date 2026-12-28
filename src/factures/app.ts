import { digitsOf, lineTotal, money, nextNumber, NO_CLIENT, parse, quantity, totals, type Client, type Invoice, type Line } from './invoice';
import { mergeClients, plain, readClients, readText } from './clients';
import { reopenFile, showHome } from './home';
import { askToPressAgain, drawPages, makeFile, showFile, takeReopened } from './output';
import { CLIENTS_KEY, readStore, writeStore, type Store } from './store';
import { KINDS, WORDS, type Kind } from './words';

const KEPT = 200;
const address = new URLSearchParams(location.search);
/** The document in the address, such as ?doc=devis. Without one, the page shows the home screen. */
const chosen = KINDS.find((name) => name === address.get('doc'));
const kind: Kind = chosen ?? 'facture';
const words = WORDS[kind];
const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T;
const form = $<HTMLFormElement>('form');
const groups = $<HTMLDivElement>('groups');
const list = $<HTMLUListElement>('clients');
const nameInput = $('name');
const done = $<HTMLDialogElement>('done');

let store = readStore(kind);
const save = (change: Partial<Store>) => {
  store = { ...store, ...change };
  try {
    writeStore(kind, store, !!change.clients);
    $('storage').hidden = true;
  } catch {
    $('storage').hidden = false;
  }
};

// The texts that name the document, such as "Envoyer {the}".
const say = (text: string) => text.replace(/\{(\w+)\}/g, (_, key: keyof typeof words) => words[key]);
document.querySelectorAll<HTMLElement>('[data-say]').forEach((part) => (part.textContent = say(part.dataset.say!)));
document.querySelectorAll<HTMLElement>('[data-label]').forEach((part) => part.setAttribute('aria-label', say(part.dataset.label!)));
document.querySelectorAll<HTMLElement>('[data-for]').forEach((part) => (part.hidden = part.dataset.for !== kind));

// Another tab may have changed the clients while this one stayed open.
const syncClients = () => (store.clients = readStore(kind).clients);
addEventListener('storage', (e) => e.key === CLIENTS_KEY && syncClients());
addEventListener('pageshow', (e) => e.persisted && syncClients());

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
  return { kind: 'work', text: '', priced: !yearlyOn.checked, unit: last?.unit ?? 'U', qty: '', price: '', vat: last?.vat ?? store.vat };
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
  // A line without a price also accepts "3 à 4", which the number keyboard cannot type.
  field(li, 'qty').inputMode = priced ? 'decimal' : 'text';
  li.querySelector('[data-priced] b')!.textContent = priced ? 'Ligne sans prix' : 'Ajouter un prix';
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
  payment.querySelectorAll<HTMLElement>('[data-key]').forEach((input) => {
    link(input);
    input.setAttribute('aria-describedby', 'payment-error');
  });
  payment.querySelector('.numbers')!.setAttribute('aria-label', 'Versement');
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

// A yearly quote has one price for the whole year, so its lines usually have none.
const yearlyOn = $('yearly');
const flat = $('flat');
const readFlat = (): Line => ({
  kind: 'work', flat: true, text: 'Forfait annuel', priced: true, unit: 'Fft', qty: '1',
  price: $('flat-price').value.trim(), vat: Number($('flat-vat').value) as Line['vat'],
});
function showFlat(line?: Line) {
  (line ? yearlyOn : $('once')).checked = true;
  flat.hidden = !line;
  $('advance-field').hidden = !!line;
  $('flat-price').value = line?.price ?? '';
  $('flat-vat').value = String(line?.vat ?? store.vat);
}
form.querySelectorAll('[name=plan]').forEach((input) => input.addEventListener('change', () => {
  const yearly = yearlyOn.checked;
  flat.hidden = !yearly;
  $('advance-field').hidden = yearly;
  workItems().forEach((li) => {
    const { text, price } = readWork(li);
    if (!price.trim() && (yearly || !text.trim())) setPriced(li, !yearly);
  });
  // The form saved the draft just before this, with the previous fields.
  changed();
}));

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
    lines: [...(paymentOn.checked ? [readPayment()] : []), ...readLines(), ...(kind === 'devis' && yearlyOn.checked ? [readFlat()] : [])],
    deposit: value('deposit'),
    advance: yearlyOn.checked ? '' : value('advance'),
  };
};

const blank = (): Invoice => ({
  number: store.last ? nextNumber(store.last.number) : '',
  date: today(),
  client: NO_CLIENT,
  subject: kind === 'facture' ? 'Maintenance des espaces verts.' : '',
  place: 'Même adresse.',
  lines: [title(), { ...work(), priced: true, unit: 'U' }],
  deposit: '',
  advance: '',
});

function show(invoice: Invoice) {
  const { client, lines, number, date, subject, place, deposit, advance = '' } = invoice;
  const rows = lines.filter((line) => !line.flat);
  Object.entries({ number, date, subject, place, deposit, advance, ...client }).forEach(([id, value]) => ($(id).value = value));
  groups.replaceChildren();
  const paid = periods.some((input) => input.value === rows[0]?.text) ? rows[0] : undefined;
  showPayment(paid);
  showFlat(lines.find((line) => line.flat));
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
    group.querySelector('[data-add]')!.setAttribute('aria-label', `Ajouter une ligne à la catégorie ${i + 1}`);
    group.querySelector('[data-remove-group]')!.setAttribute('aria-label', `Supprimer la catégorie ${i + 1}`);
    // Several lines have the same buttons and fields: a screen reader needs to know which line they are about.
    group.querySelectorAll('li').forEach((li, j) => {
      const name = `Ligne ${j + 1}`;
      li.querySelector('[data-name]')!.textContent = name;
      li.querySelector('.numbers')!.setAttribute('aria-label', name);
      li.querySelector('[data-remove]')!.setAttribute('aria-label', `Supprimer la ligne ${j + 1}`);
      const priced = li.querySelector('[data-priced]')!;
      priced.setAttribute('aria-label', `${priced.textContent!.trim()}, ligne ${j + 1}`);
    });
  });
  workItems().forEach((li) => (li.querySelector('[data-total]')!.textContent = `${money(lineTotal(readWork(li)) ?? 0)} €`));
  if (paymentOn.checked) payment.querySelector('[data-total]')!.textContent = `${money(lineTotal(readPayment()) ?? 0)} €`;
  $('flat-month').textContent = `${money(Math.round(totals(invoice).total / 12))} €`;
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

  document.title = `${chosen ? words.name : 'Factures'} | Champot Paysagiste`;
  $('title').textContent = store.created ? `${words.name} ${store.created}` : words.fresh;
  $('number-hint').textContent = store.last
    ? `${words.last} : ${store.last.number}, le ${shortDate(store.last.date)}`
    : `Entrez le numéro de ${words.this}, par exemple ${words.example}. Les suivants se rempliront tout seuls.`;
  $('forget').hidden = !store.clients.some((c) => plain(c.name) === plain(invoice.client.name));
}

const start = () => {
  // A new document is no longer the one being corrected.
  window.history.replaceState(null, '', `?doc=${kind}`);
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
  test('number', /\d/.test(invoice.number) ? '' : `Entrez le numéro ${words.of}.`);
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

  test('flat-price', kind === 'devis' && yearlyOn.checked && parse($('flat-price').value) === null ? 'Entrez le total H.T. du forfait, par exemple 1600,00.' : '');

  let bad: HTMLElement | undefined;
  let ranged = false;
  workItems().forEach((li) => {
    const line = readWork(li);
    const used = !!(line.text.trim() || line.qty.trim() || line.price.trim());
    const wrong = { text: used && !line.text.trim(), qty: used && (line.priced ? parse(line.qty) === null : !!line.qty.trim() && quantity(line.qty) === null), price: used && line.priced && parse(line.price) === null };
    const found = mark(li, wrong);
    bad ??= found;
    if (wrong.qty && line.priced && quantity(line.qty) !== null) ranged = true;
  });
  setError('lines', bad ? bad.dataset.key === 'text' ? 'Écrivez le texte de la ligne entourée en rouge, ou supprimez-la.' : ranged ? 'Avec un prix, la quantité doit être un seul nombre. Pour écrire « 3 à 4 », appuyez sur « Ligne sans prix ».' : 'Vérifiez la quantité ou le prix entouré en rouge.'
    : invoice.lines.some((l) => l.flat || lineTotal(l) !== null) ? '' : 'Ajoutez un prix sur au moins une ligne.');
  if ($('lines-error').textContent) first ??= bad ?? $('lines-error');
  test('advance', invoice.advance && parse(invoice.advance) === null ? 'Entrez un montant, par exemple 150,00.' : '');
  test('deposit', invoice.deposit && parse(invoice.deposit) === null ? 'Entrez un montant, par exemple 150,00.' : '');
  first?.focus();
  return !first;
}

// --- PDF

// The preview also works on an unfinished invoice.
$('preview').addEventListener('click', async () => {
  try {
    $('pages').replaceChildren(...await drawPages(kind, readForm()));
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
    && !confirm(`Le numéro ${invoice.number} ne suit pas ${words.theLast} (${last.number}). Il a peut-être déjà servi. Créer ${words.the} quand même ?`)) {
    $('number').focus();
    return;
  }

  // Creating it again without any change keeps the signature. With a change, the client must sign again.
  const before = invoice.number === store.created ? store.invoices.find((i) => i.number === invoice.number) : undefined;
  if (before?.signature) {
    const { signature, ...unsigned } = before;
    if (JSON.stringify(unsigned) === JSON.stringify(invoice)) invoice.signature = signature;
    else if (!confirm('Ce devis est déjà signé. Vos changements effacent la signature : le client devra signer à nouveau. Continuer ?')) return;
  }

  await makeFile(kind, invoice);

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
  offer(invoice);
}

const offer = (invoice: Invoice) =>
  showFile(kind, invoice, (signed) => save({ invoices: store.invoices.map((i) => (i.number === signed.number ? signed : i)) }));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $<HTMLButtonElement>('create');
  button.disabled = true;
  try {
    await create();
  } catch (error) {
    console.error(error);
    alert(`${words.The} ${words.failed}. Vos informations sont conservées : fermez puis rouvrez la page, et réessayez.`);
  } finally {
    button.disabled = false;
  }
});

$('next').addEventListener('click', () => {
  done.close();
  start();
});
$('edit').addEventListener('click', () => done.close());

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
  if (store.created || confirm(`Effacer ${words.this} et recommencer ? Les clients enregistrés sont conservés.`)) start();
});

const network = () => ($('offline').hidden = navigator.onLine);
addEventListener('online', network);
addEventListener('offline', network);
network();

// Reloading, for an update for example, keeps what is on screen, even a document being corrected.
const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
const keep = address.has('corriger') || visit?.type === 'reload';
if (!chosen) {
  showHome();
  reopenFile();
  // Coming back with the browser's button can show an old list.
  addEventListener('pageshow', (e) => e.persisted && showHome());
} else if (store.draft && (!store.created || keep)) show({ ...store.draft, number: store.draft.number || blank().number });
else start();

// The page was reloaded to share again: the document that was just created comes back.
if (chosen) {
  const last = takeReopened();
  const invoice = last?.kind === kind && store.invoices.find(({ number }) => number === last.number);
  if (invoice) makeFile(kind, invoice).then(() => {
    offer(invoice);
    askToPressAgain();
  }, console.error);
}

