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
let mail: ReturnType<typeof mailFor>;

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
}

/** Offers the last file made, and lets the client sign a quote: "keep" saves it once signed. From the list of old documents, there is nothing to correct or to start again. */
export function showFile(kind: Kind, invoice: Invoice, keep: (signed: Invoice) => void, old = false) {
  const words = WORDS[kind];
  const link = $<HTMLAnchorElement>('download');
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(files.keep);
  link.download = files.keep.name;
  mail = mailFor(kind, invoice);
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

$('share').addEventListener('click', () => {
  const content = { files: [files.send], title: mail.subject, text: mail.text };
  if (navigator.canShare?.(content)) {
    navigator.share(content).catch((error) => {
      if (error.name !== 'AbortError') $('done-text').textContent = 'Le mail n’a pas pu être préparé. Enregistrez le PDF à la place.';
    });
    return;
  }
  // Without sharing, a page can open a mail but cannot attach a file to it.
  const url = URL.createObjectURL(files.send);
  Object.assign(document.createElement('a'), { href: url, download: files.send.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  $('done-text').textContent = 'Le PDF est téléchargé. Ajoutez-le au mail qui vient de s’ouvrir.';
  location.href = `mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.text.replaceAll('\n', '\r\n'))}`;
});
// Touch points rather than the pointer: an iPad with a trackpad may count as a computer.
// On a tablet or a phone, the share sheet can save in a folder or run a shortcut that does it.
$('download').addEventListener('click', (e) => {
  const content = { files: [files.keep] };
  if (!navigator.maxTouchPoints || !navigator.canShare?.(content)) return;
  e.preventDefault();
  navigator.share(content).catch((error) => {
    if (error.name !== 'AbortError') $('done-text').textContent = 'Le PDF n’a pas pu être enregistré. Réessayez.';
  });
});
$('done-close').addEventListener('click', () => done.close());
