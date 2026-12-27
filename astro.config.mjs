import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  site: 'https://champotpaysagiste.fr',
  build: { inlineStylesheets: 'always' },
  fonts: [
    {
      name: 'Fraunces',
      cssVariable: '--display',
      provider: fontProviders.local(),
      fallbacks: ['serif'],
      options: {
        variants: [
          { src: ['./src/assets/fonts/fraunces.woff2'], weight: 400, style: 'normal' },
          { src: ['./src/assets/fonts/fraunces-italic.woff2'], weight: 400, style: 'italic' },
        ],
      },
    },
    {
      name: 'Manrope',
      cssVariable: '--text',
      provider: fontProviders.local(),
      fallbacks: ['sans-serif'],
      options: {
        variants: [{ src: ['./src/assets/fonts/manrope.woff2'], weight: '200 800', style: 'normal' }],
      },
    },
  ],
});
