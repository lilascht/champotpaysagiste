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
let files: { keep: File; send: File };
/** The one to keep, as text for the shortcut. */
let encoded = '';
/** Name of the shortcut to install on the iPad. */
const SHORTCUT = 'Champot PDF';
/** When the shortcut did not open, the next press opens the share window instead. */
let shortcutFailed = false;
// Touch points tell an iPad from a Mac, even with a trackpad.
const isApple = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;

const base64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
let mail: ReturnType<typeof mailFor>;
let shown: { kind: Kind; number: string };

export async function makeFile(kind: Kind, invoice: Invoice) {
  const fileName = `${WORDS[kind].name} ${invoice.number} ${invoice.client.name}${invoice.signature ? ' signé' : ''}`.replace(/[\\/:*?"<>|]+/g, '-');
  const make = async (editable: boolean) => {
    const { pdf } = await draw(kind, invoice, editable);
    // The fields already look right: the library would draw them again with another font.
    const bytes = await pdf.save({ updateFieldAppearances: false });
    return new File([bytes as BlobPart], `${fileName}.pdf`, { type: 'application/pdf' });
  };
  const send = await make(false);
  // What the client signed must not change afterwards.
  files = { send, keep: invoice.signature ? send : await make(true) };
  // Ready before the button is pressed: Safari only opens another app right after a press.
  encoded = isApple ? await base64(files.keep) : '';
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
  $('next').hidden = $('edit').hidden = old;
  $('done-close').hidden = !old;
  $('done-title').textContent = `${words.name} ${invoice.number} ${invoice.signature ? 'signé' : words.ready}`;
  $('done-text').textContent = `${invoice.client.name}, ${money(totals(invoice).due)} €${words.toPay}.`;
  const sign = $<HTMLButtonElement>('sign');
  sign.hidden = kind !== 'devis';
  sign.querySelector('b')!.textContent = invoice.signature ? 'Refaire la signature' : 'Faire signer le client';
  sign.classList.toggle('primary', !invoice.signature);
  sign.onclick = async () => {
    try {
      const signature = await askSignature(`${words.name} ${invoice.number}, ${money(totals(invoice).due)} € T.T.C.`, await drawPages(kind, { ...invoice, signature: undefined }));
      if (!signature) return;
      const signed = { ...invoice, signature };
      keep(signed);
      await makeFile(kind, signed);
      showFile(kind, signed, keep, old);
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

/** Says in red what went wrong and what to do. Without a title, removes the message. */
function problem(title = '', advice = '') {
  const strong = document.createElement('strong');
  const p = document.createElement('p');
  strong.textContent = title;
  p.textContent = advice;
  $('done-problem').replaceChildren(...(title ? [strong, p] : []));
}

/** To call once this document is on screen again. */
export function askToPressAgain() {
  reopened = true;
  problem('Le PDF n’est pas parti', 'L’iPad a bloqué le partage. Appuyez encore une fois sur «\u00a0Enregistrer le PDF\u00a0» ou «\u00a0Préparer le mail\u00a0».');
}

const canShare = (content: ShareData) => !shareFailed && !!navigator.canShare?.(content);

async function share(content: ShareData) {
  if (sharingSince) {
    // A double tap must not close the window that is opening.
    if (Date.now() - sharingSince > 1500) reopen();
    return;
  }
  sharingSince = Date.now();
  problem();
  try {
    await navigator.share(content);
    reopened = false;
  } catch (error) {
    const { name } = error as Error;
    if (name === 'AbortError') return;
    console.error(error);
    if (!reopened) return reopen();
    shareFailed = true;
    problem('Le partage ne marche pas', `Appuyez encore une fois : le PDF sera téléchargé sur l’appareil, dans le dossier Téléchargements. Code de l’erreur : ${name}.`);
  } finally {
    sharingSince = 0;
  }
}

/** Gmail removes the line breaks of a shared text, but keeps those of a formatted text that is pasted. */
function copyMail() {
  const html = document.createElement('div');
  html.innerText = mail.text;
  try {
    navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([mail.text], { type: 'text/plain' }),
      'text/html': new Blob([html.innerHTML], { type: 'text/html' }),
    })]).catch(console.warn);
  } catch (error) {
    console.warn(error);
  }
}

$('share').addEventListener('click', () => {
  const content = { files: [files.send], title: mail.subject, text: mail.text };
  if (canShare(content)) {
    // Not on a second try, to leave nothing that could block the share.
    if (!reopened) copyMail();
    return void share(content);
  }
  // Without sharing, a page can open a mail but cannot attach a file to it.
  problem();
  const url = URL.createObjectURL(files.send);
  Object.assign(document.createElement('a'), { href: url, download: files.send.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  $('done-text').textContent = 'Le PDF est téléchargé. Ajoutez-le au mail qui vient de s’ouvrir.';
  location.href = `mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.text.replaceAll('\n', '\r\n'))}`;
});
// On an iPad or an iPhone, a shortcut saves the file in the right folder, without any window to go through.
// The link carries the whole file: with the clipboard, the iPad would ask to allow pasting every time.
$('download').addEventListener('click', (e) => {
  problem();
  if (!isApple || shortcutFailed) {
    const content = { files: [files.keep] };
    if (!navigator.maxTouchPoints || !canShare(content)) return;
    e.preventDefault();
    share(content);
    return;
  }
  e.preventDefault();
  // Nothing tells whether the shortcut opened, except that this page is no longer in front.
  let left = false;
  const leave = () => (left = true);
  document.addEventListener('visibilitychange', leave, { once: true });
  addEventListener('blur', leave, { once: true });
  setTimeout(() => {
    document.removeEventListener('visibilitychange', leave);
    removeEventListener('blur', leave);
    if (left) return;
    shortcutFailed = true;
    problem('Le PDF n’est pas enregistré', `Le raccourci «\u00a0${SHORTCUT}\u00a0» ne s’est pas ouvert. Appuyez encore une fois, puis choisissez où enregistrer le PDF.`);
  }, 5000);
  const input = JSON.stringify({ nom: files.keep.name, pdf: encoded });
  location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}&input=text&text=${encodeURIComponent(input)}`;
});
$('done-close').addEventListener('click', () => done.close());
