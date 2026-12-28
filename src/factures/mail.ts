import { business } from '../data/business';
import { money, totals, type Invoice } from './invoice';
import { WORDS, type Kind } from './words';

/** The subject and text proposed when a document is sent. Both can still be changed in the mail app. */
export function mailFor(kind: Kind, invoice: Invoice) {
  const amount = `${money(totals(invoice).due)} €`;
  const text = {
    facture: [`Veuillez trouver ci-joint la facture n° ${invoice.number}. Le montant à régler est de ${amount} T.T.C., à réception.`],
    avoir: [`Veuillez trouver ci-joint l’avoir n° ${invoice.number}, d’un montant de ${amount} T.T.C.`],
    devis: invoice.signature
      ? [`Veuillez trouver ci-joint le devis n° ${invoice.number} que vous avez signé, d’un montant de ${amount} T.T.C.`, 'Merci de votre confiance.']
      : [`Veuillez trouver ci-joint le devis n° ${invoice.number}, d’un montant de ${amount} T.T.C. Il est valable un mois.`, 'Pour l’accepter, il vous suffit de nous le renvoyer daté et signé.'],
  }[kind];
  return {
    to: invoice.client.email,
    subject: `${WORDS[kind].name} ${invoice.number} - Champot Paysagiste`,
    text: [
      'Bonjour,',
      ...text,
      'Nous restons à votre disposition pour toute question.',
      `Cordialement,\n\nChampot Paysagiste\nTél. : ${business.phone.label}\nMobile : ${business.mobile.label}`,
    ].join('\n\n'),
  };
}
