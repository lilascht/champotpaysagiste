import type { ImageMetadata } from 'astro';

const files = import.meta.glob<{ default: ImageMetadata }>('../assets/photos/*.webp', { eager: true });

export const photo = (name: string) => files[`../assets/photos/${name}.webp`].default;

export const filters = {
  selection: 'Sélection',
  plantations: 'Plantations',
  allees: 'Allées et terrasses',
  murets: 'Murets et bordures',
  parcs: 'Parcs et bassins',
  toutes: 'Toutes les photos',
};

type Tag = Exclude<keyof typeof filters, 'toutes'>;
type Photo = { name: string; alt: string; tags: Tag[]; arch?: boolean };

export const photos: Photo[] = [
  { name: 'escalier-sous-le-pin', alt: 'Escalier, muret blanc et massif de buis sous un pin', tags: ['selection', 'allees', 'murets'] },
  { name: 'chemin-fleuri', alt: 'Chemin bordé de pavés entre des massifs fleuris', tags: ['selection', 'plantations', 'allees'], arch: true },
  { name: 'terrasse-sous-les-arbres', alt: 'Entretien d’une cour de gravier avec banc et massif circulaire', tags: ['selection', 'parcs'] },
  { name: 'muret-en-schiste', alt: 'Muret en schiste et rocaille plantée', tags: ['selection', 'murets'] },
  { name: 'jardin-sous-les-pins', alt: 'Pelouse et bordure de rondins le long d’un sous-bois', tags: ['selection', 'murets'] },
  { name: 'olivier-terrasse-bois', alt: 'Olivier entouré de rochers sur une terrasse en bois', tags: ['selection', 'allees'], arch: true },
  { name: 'bassin-de-jardin', alt: 'Bassin de jardin bordé de galets', tags: ['selection', 'parcs'] },
  { name: 'cour-pavee-enrochement', alt: 'Cour pavée et escalier dans un enrochement', tags: ['selection', 'allees', 'murets'] },
  { name: 'potager-surleve', alt: 'Potager en bacs de bois surélevés', tags: ['selection', 'plantations'] },
  { name: 'pelouse-et-puits', alt: 'Puits en pierre au milieu d’une pelouse sous les pins', tags: ['selection', 'parcs'] },
  { name: 'chemin-massifs-vivaces', alt: 'Allée courbe le long d’un massif de vivaces', tags: ['plantations', 'allees'], arch: true },
  { name: 'allees-fleuries', alt: 'Croisement d’allées entre des massifs fleuris', tags: ['plantations', 'parcs'] },
  { name: 'arbustes-taluses', alt: 'Buis taillés et rochers plantés sur un talus', tags: ['plantations'] },
  { name: 'marches-en-pierre', alt: 'Marches en pierre naturelle à flanc de talus', tags: ['allees'], arch: true },
  { name: 'graminees-et-roche', alt: 'Graminées et arbustes dans une rocaille claire', tags: ['plantations'] },
  { name: 'jardin-en-fleurs', alt: 'Cyprès, haie basse et rosiers en fleurs', tags: ['plantations'] },
  { name: 'jardin-structure', alt: 'Jardin structuré par des allées bordées de pavés', tags: ['allees', 'parcs'] },
  { name: 'vigne-et-jeunes-plantations', alt: 'Vigne palissée et jeunes plantations dans un parc', tags: ['plantations', 'parcs'] },
  { name: 'oliviers-et-palissade', alt: 'Oliviers plantés devant une palissade de brande', tags: ['plantations', 'parcs'] },
  { name: 'bancs-au-jardin', alt: 'Bancs le long d’une allée sablée et d’un massif', tags: ['allees', 'parcs'] },
  { name: 'pergola-bois', alt: 'Pergolas en bois et rosiers grimpants', tags: ['parcs'] },
  { name: 'allee-de-cypres', alt: 'Grande allée bordée de cyprès et de haies basses', tags: ['allees', 'parcs'], arch: true },
  { name: 'allee-plantee', alt: 'Plantations alignées devant une galerie à colonnes', tags: ['plantations'] },
  { name: 'vigne-palissee', alt: 'Vigne palissée sur une clôture en rondins', tags: ['plantations'] },
  { name: 'cour-de-gravier', alt: 'Cour de gravier et de pavés entourée d’arbres', tags: ['allees'] },
  { name: 'eclairage-du-bassin', alt: 'Bornes d’éclairage au bord d’un bassin', tags: ['parcs'] },
  { name: 'muret-et-rocaille', alt: 'Muret en schiste devant une rocaille d’ardoise', tags: ['murets'], arch: true },
  { name: 'banquette-en-schiste', alt: 'Banquette en schiste le long d’une cour de gravier', tags: ['murets'] },
  { name: 'bordure-de-rondins', alt: 'Bordure en rondins de bois retenant un talus', tags: ['murets'] },
];
