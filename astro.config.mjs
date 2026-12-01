import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://stoicpeaktech.com',
  output: 'static',
  vite: {
    build: {
      // Keep classic @media (max-width) syntax for browsers older than 2023.
      cssTarget: ['chrome90', 'safari14', 'firefox90'],
    },
  },
});
