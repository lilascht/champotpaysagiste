export const KINDS = ['facture', 'devis', 'avoir'] as const;
export type Kind = (typeof KINDS)[number];

/** Everything the page says differently for an invoice, a credit note and a quote. */
export const WORDS = {
  facture: {
    name: 'Facture', fresh: 'Nouvelle facture', number: 'Numéro de facture', the: 'la facture', The: 'La facture', of: 'de la facture', this: 'cette facture', another: 'une autre facture',
    last: 'Dernière facture', theLast: 'la dernière facture', ready: 'prête', failed: 'n’a pas pu être créée', saved: 'est conservée',
    unsaved: 'La facture en cours n’est pas créée et sera effacée.', example: '20.075.645', due: 'Net à payer', toPay: ' à payer',
  },
  avoir: {
    name: 'Avoir', fresh: 'Nouvel avoir', number: 'Numéro d’avoir', the: 'l’avoir', The: 'L’avoir', of: 'de l’avoir', this: 'cet avoir', another: 'un autre avoir',
    last: 'Dernier avoir', theLast: 'le dernier avoir', ready: 'prêt', failed: 'n’a pas pu être créé', saved: 'est conservé',
    unsaved: 'L’avoir en cours n’est pas créé et sera effacé.', example: '0028', due: 'Avoir T.T.C.', toPay: '',
  },
  devis: {
    name: 'Devis', fresh: 'Nouveau devis', number: 'Numéro de devis', the: 'le devis', The: 'Le devis', of: 'du devis', this: 'ce devis', another: 'un autre devis',
    last: 'Dernier devis', theLast: 'le dernier devis', ready: 'prêt', failed: 'n’a pas pu être créé', saved: 'est conservé',
    unsaved: 'Le devis en cours n’est pas créé et sera effacé.', example: '20.071.273', due: 'Total T.T.C.', toPay: '',
  },
} satisfies Record<Kind, Record<string, string>>;
