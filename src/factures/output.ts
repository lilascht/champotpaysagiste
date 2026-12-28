import { toInvoice } from './convert';
import { money, totals, type Invoice } from './invoice';
import { mailFor } from './mail';
import { drawInvoice } from './pdf';
import { drawPage } from './preview';
import { askSignature } from './sign';
import { WORDS, type Kind } from './words';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const done = $<HTMLDialogElement>('done');
export const logo = $<HTMLImageElement>('logo').src;
const fonts = $('pages').dataset as { regular: string; bold: string };

// The preview uses the same font files as the PDF.
[['400', fonts.regular], ['700', fonts.bold]].forEach(([weight, url]) =>
  document.fonts.add(new FontFace('Facture', `url(${url})`, { weight })));

const load = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} ${response.status}`);
  return response.arrayBuffer();
};

export async function draw(kind: Kind, invoice: Invoice, editable = false) {
  const [image, regular, bold] = await Promise.all([logo, fonts.regular, fonts.bold].map(load));
  return drawInvoice(invoice, { logo: image, regular, bold }, kind, editable);
}

export async function drawPages(kind: Kind, invoice: Invoice) {
  const { pages } = await draw(kind, invoice);
  return pages.map((shapes, i) => drawPage(shapes, logo, `Page ${i + 1} sur ${pages.length}`));
}

/** The one to keep, with fields that can be changed, and the one to send, which cannot. */
let files: { keep: File; send: File; pages: Element[] };
/** The PDF on screen was not saved yet. */
let unsaved = false;
// Touch points tell an iPad from a Mac, even with a trackpad.
const isApple = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
let mail: ReturnType<typeof mailFor>;
let shown: { kind: Kind; number: string };
let fromList = false;

export async function makeFile(kind: Kind, invoice: Invoice) {
  const fileName = `${WORDS[kind].name} ${invoice.number} ${invoice.client.name}${invoice.signature ? ' signé' : ''}`.replace(/[\\/:*?"<>|]+/g, '-');
  const make = async (editable: boolean) => {
    const { pdf, pages } = await draw(kind, invoice, editable);
    // The fields already look right: the library would draw them again with another font.
    const bytes = await pdf.save({ updateFieldAppearances: false });
    return { file: new File([bytes as BlobPart], `${fileName}.pdf`, { type: 'application/pdf' }), pages };
  };
  const { file: send, pages } = await make(false);
  // What the client signed must not change afterwards.
  files = {
    send,
    keep: invoice.signature ? send : (await make(true)).file,
    pages: pages.map((shapes, i) => drawPage(shapes, logo, `Page ${i + 1} sur ${pages.length}`)),
  };
}

/** Offers the last file made, and lets the client sign a quote: "keep" saves it once signed. From the list of old documents, there is nothing to correct or to start again. */
export function showFile(kind: Kind, invoice: Invoice, keep: (signed: Invoice) => void, old = false) {
  const words = WORDS[kind];
  const link = $<HTMLAnchorElement>('download');
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(files.keep);
  link.download = files.keep.name;
  mail = mailFor(kind, invoice);
  shown = { kind, number: invoice.number };
  problem();
  say('done-mail');
  saved();
  unsaved = !old;
  fromList = old;
  $('done-pages').replaceChildren(...files.pages);
  $('done-pages').scrollTop = $('done-side').scrollTop = 0;
  $('done-pages').setAttribute('aria-label', `Pages ${words.of}`);
  $('next').hidden = $('edit').hidden = old;
  $('finish').querySelector('b')!.textContent = old ? 'Fermer' : `Fermer et enregistrer ${words.the}`;
  $('finish').classList.toggle('end', !old);
  const toSign = kind === 'devis' && !invoice.signature;
  $('sign-step').hidden = !toSign;
  $('sign-again').hidden = !invoice.signature;
  $('save-title').textContent = toSign ? 'Étape 2 : enregistrez le PDF' : `Étape 1 : enregistrez le PDF${invoice.signature ? ' signé' : ''}`;
  $('convert').hidden = kind !== 'devis';
  $('convert').onclick = () => canLeave() && toInvoice(invoice);
  $('done-title').textContent = `${words.name} ${invoice.number} ${invoice.signature ? 'signé' : words.ready}`;
  const { name, email } = invoice.client;
  $('done-text').textContent = `${name}, ${money(totals(invoice).due)} €${words.toPay}.${email ? ` Email : ${email}` : ''}`;
  $('sign').onclick = $('sign-again').onclick = async () => {
    try {
      const signature = await askSignature(`${words.name} ${invoice.number}, ${money(totals(invoice).due)} € T.T.C.`, await drawPages(kind, { ...invoice, signature: undefined }));
      if (!signature) return;
      const signed = { ...invoice, signature };
      keep(signed);
      await makeFile(kind, signed);
      showFile(kind, signed, keep, old);
      unsaved = true;
      // The signature is at the bottom of the document.
      $('done-pages').scrollTop = $('done-pages').scrollHeight;
      $('done-title').focus();
    } catch (error) {
      console.error(error);
      alert('Le devis signé n’a pas pu être créé. Fermez puis rouvrez la page, et réessayez.');
    }
  };
  if (!done.open) done.showModal();
}

// Safari can believe that a share never ended, and refuses all the next ones until the page is loaded again.
// The page is then reloaded and shows the same document. If sharing still fails, the file is downloaded.
const REOPEN = 'champot-reopen';
let sharingSince = 0;
let reopened = false;
let shareFailed = false;

function reopen() {
  sessionStorage.setItem(REOPEN, JSON.stringify(shown));
  location.reload();
}

/** The document that was on screen before the page was reloaded to share again. */
export function takeReopened(): typeof shown | undefined {
  const saved = sessionStorage.getItem(REOPEN);
  sessionStorage.removeItem(REOPEN);
  return saved ? JSON.parse(saved) : undefined;
}

/** Says in red what went wrong and what to do. Without a title, removes the messages. */
function problem(title = '', advice = '') {
  say('done-problem', title, advice);
}

/** Says in green that the PDF is saved. Without a title, the PDF is still to save. */
function saved(title = '', name = '') {
  say('done-saved', title, name);
  $('download').classList.toggle('primary', !title);
  if (title) unsaved = false;
}

/** The PDF must not be forgotten: asks before leaving without it. */
export const canLeave = () => !unsaved
  || confirm(`Le PDF n’est pas encore enregistré dans vos dossiers. ${WORDS[shown.kind].The} ${WORDS[shown.kind].saved} dans l’application. Continuer sans enregistrer le PDF ?`);

function say(id: string, title = '', text = '') {
  const strong = document.createElement('strong');
  const p = document.createElement('p');
  strong.textContent = title;
  p.textContent = text;
  $(id).replaceChildren(...(title ? [strong, p] : []));
}

/** To call once this document is on screen again. */
export function askToPressAgain() {
  reopened = true;
  problem('Le PDF n’est pas parti', 'L’iPad a bloqué le partage. Appuyez encore une fois sur «\u00a0Enregistrer le PDF\u00a0» ou «\u00a0Envoyer par mail\u00a0».');
}

// The iPad opens the share window where it last saw the trackpad pointer, counted from the top of the page, even for a finger.
// Once the page has scrolled, that place can be above the screen. So for a finger, the page behind is scrolled to bring it back.
// The place kept when the pointer goes away is not documented: if the window was closed without saving, the next press tries the other one.
const POINTER = 'champot-pointer';
const PLACE = 'champot-share-place';
const PLACE_WORKS = 'champot-share-place-works';
let pointer: { scroll: number; y: number } | null = JSON.parse(sessionStorage.getItem(POINTER) ?? 'null');
let byFinger = false;
for (const type of ['pointermove', 'pointerdown'] as const) {
  addEventListener(type, (e) => {
    if (type === 'pointerdown') byFinger = e.pointerType !== 'mouse';
    if (e.pointerType === 'mouse') pointer = { scroll: scrollY, y: e.clientY };
  }, { capture: true, passive: true });
}
addEventListener('keydown', () => (byFinger = false), true);
addEventListener('pagehide', () => pointer && sessionStorage.setItem(POINTER, JSON.stringify(pointer)));

const hiddenWindow = () => isApple && byFinger && !!pointer;

async function bringWindowBack() {
  const top = localStorage.getItem(PLACE) === 'top';
  scrollTo({ top: top ? 0 : Math.max(0, pointer!.scroll - (innerHeight - pointer!.y) / 2), behavior: 'instant' });
  // Lets the iPad move the page before it places the window.
  await new Promise((resolve) => setTimeout(resolve, 120));
}

const canShare = (content: ShareData) => !shareFailed && !!navigator.canShare?.(content);

/** "after" runs once the window is closed, unless it was cancelled. */
async function share(content: ShareData, after?: () => void) {
  if (sharingSince) {
    // A double tap must not close the window that is opening.
    if (Date.now() - sharingSince > 1500) reopen();
    return;
  }
  sharingSince = Date.now();
  problem();
  const place = scrollY;
  const hidden = hiddenWindow();
  try {
    if (hidden) await bringWindowBack();
    await navigator.share(content);
    reopened = false;
    if (hidden) localStorage.setItem(PLACE_WORKS, '1');
    after?.();
  } catch (error) {
    const { name } = error as Error;
    if (name === 'AbortError') {
      if (!hidden || localStorage.getItem(PLACE_WORKS)) return;
      localStorage.setItem(PLACE, localStorage.getItem(PLACE) === 'top' ? 'pointer' : 'top');
      return problem('Vous n’avez pas vu la fenêtre de l’iPad ?', 'Appuyez encore une fois : elle s’ouvrira à un autre endroit. Sinon, cliquez sur le bouton avec le trackpad.');
    }
    console.error(error);
    if (!reopened) return reopen();
    shareFailed = true;
    problem('Le partage ne marche pas', `Appuyez encore une fois : le PDF sera téléchargé sur l’appareil, dans le dossier Téléchargements. Code de l’erreur : ${name}.`);
  } finally {
    sharingSince = 0;
    if (hidden) scrollTo({ top: place, behavior: 'instant' });
  }
}

/** A shared file cannot come with a recipient, so the address is copied, ready to paste in the mail app. */
function copyAddress() {
  const show = (title: string, advice: string) => say('done-mail', title, `${mail.to}. ${advice}`);
  if (!mail.to) return;
  navigator.clipboard.writeText(mail.to).then(
    () => show('Adresse copiée', 'Dans Gmail, appuyez longtemps sur la case «\u00a0À\u00a0», puis Coller.'),
    () => show('Adresse du client', 'À écrire dans la case «\u00a0À\u00a0» de Gmail.'),
  );
}

$('share').addEventListener('click', () => {
  const content = { files: [files.send], title: mail.subject, text: mail.text };
  if (canShare(content)) {
    // Not on a second try, to leave nothing that could block the share.
    if (!reopened) copyAddress();
    return void share(content);
  }
  // Without sharing, a page can open a mail but cannot attach a file to it.
  problem();
  const url = URL.createObjectURL(files.send);
  Object.assign(document.createElement('a'), { href: url, download: files.send.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  $('done-text').textContent = 'Le PDF est téléchargé. Ajoutez-le au mail qui vient de s’ouvrir.';
  location.href = `mailto:${encodeURIComponent(mail.to)}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.text.replaceAll('\n', '\r\n'))}`;
});
// Touch points rather than the pointer: an iPad with a trackpad may count as a computer.
// On a tablet or a phone, the share window lets choose the folder. A computer downloads the file.
$('download').addEventListener('click', (e) => {
  const content = { files: [files.keep] };
  problem();
  saved();
  const { name } = files.keep;
  if (!navigator.maxTouchPoints || !canShare(content)) return saved('PDF téléchargé', name);
  e.preventDefault();
  // The iPad does not say which button of the window was used, only that it was not cancelled.
  share(content, () => {
    saved('PDF enregistré', name);
    if (isApple) $('done-saved').append(folderLink());
  });
});

/** Opens the app Files on the folder for this kind of document. The iPad does not say where the file really went. */
function folderLink() {
  const folder = { facture: 'Factures', devis: 'Devis', avoir: 'Avoirs' }[shown.kind];
  const link = document.createElement('a');
  link.className = 'link';
  link.textContent = `Ouvrir le dossier ${folder}`;
  link.href = `shareddocuments://${encodeURI(`/private/var/mobile/Library/Mobile Documents/com~apple~CloudDocs/Champot Paysagiste/${folder}`)}`;
  return link;
}
$('finish').addEventListener('click', () => {
  if (!canLeave()) return;
  // The home screen lists the document that was just created.
  if (fromList) done.close();
  else location.href = location.pathname;
});
