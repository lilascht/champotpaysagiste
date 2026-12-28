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

export async function draw(kind: Kind, invoice: Invoice) {
  const [image, regular, bold] = await Promise.all([logo, fonts.regular, fonts.bold].map(load));
  return drawInvoice(invoice, { logo: image, regular, bold }, kind);
}

export async function drawPages(kind: Kind, invoice: Invoice) {
  const { pages } = await draw(kind, invoice);
  return pages.map((shapes, i) => drawPage(shapes, logo, `Page ${i + 1} sur ${pages.length}`));
}

let file: File | undefined;
let mail: ReturnType<typeof mailFor>;

export async function makeFile(kind: Kind, invoice: Invoice) {
  const { pdf } = await draw(kind, invoice);
  const bytes = await pdf.save();
  const fileName = `${WORDS[kind].name} ${invoice.number} ${invoice.client.name}${invoice.signature ? ' signé' : ''}`.replace(/[\\/:*?"<>|]+/g, '-');
  file = new File([bytes as BlobPart], `${fileName}.pdf`, { type: 'application/pdf' });
}

/** Offers the last file made, and lets the client sign a quote: "keep" saves it once signed. From the list of old documents, there is nothing to correct or to start again. */
export function showFile(kind: Kind, invoice: Invoice, keep: (signed: Invoice) => void, old = false) {
  const words = WORDS[kind];
  const link = $<HTMLAnchorElement>('download');
  if (link.href) URL.revokeObjectURL(link.href);
  link.href = URL.createObjectURL(file!);
  link.download = file!.name;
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
  const content = { files: [file!], title: mail.subject, text: mail.text };
  if (navigator.canShare?.(content)) {
    navigator.share(content).catch((error) => {
      if (error.name !== 'AbortError') $('done-text').textContent = 'Le mail n’a pas pu être préparé. Téléchargez le PDF à la place.';
    });
    return;
  }
  // Without sharing, a page can open a mail but cannot attach a file to it.
  $('download').click();
  $('done-text').textContent = 'Le PDF est téléchargé. Ajoutez-le au mail qui vient de s’ouvrir.';
  location.href = `mailto:?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.text.replaceAll('\n', '\r\n'))}`;
});
$('done-close').addEventListener('click', () => done.close());
