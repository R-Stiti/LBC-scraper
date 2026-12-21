import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('./package.json', 'utf8'));
const isWatch = process.argv.includes('--watch');
const RAW_URL = 'https://raw.githubusercontent.com/R-Stiti/LBC-scraper/main/dist/lbc-universal-exporter.user.js';

const banner = `// ==UserScript==
// @name         LBC Universal Exporter (PDF + JSON par catégorie)
// @namespace    https://www.leboncoin.fr/
// @version      ${pkg.version}
// @description  Exporte les annonces Leboncoin et Vinted en PDF (fiche + historique + description + photos HD) et/ou JSON, rangés par site, catégorie et date.
// @updateURL    ${RAW_URL}
// @downloadURL  ${RAW_URL}
// @match        https://www.leboncoin.fr/*
// @match        https://www.vinted.fr/*
// @require      https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_download
// @connect      www.leboncoin.fr
// @connect      img.leboncoin.fr
// @connect      autoviza.fr
// @connect      www.vinted.fr
// @connect      vinted.net
// @connect      images1.vinted.net
// @connect      images.vinted.net
// @run-at       document-idle
// ==/UserScript==
`;

const buildOptions = {
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  outfile: 'dist/lbc-universal-exporter.user.js',
  loader: { '.css': 'text' },
  banner: { js: banner },
  charset: 'utf8',
  logLevel: 'info'
};

if (isWatch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log('Mode watch actif sur src/...');
} else {
  await esbuild.build(buildOptions);
}