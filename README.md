# LBC Universal Exporter

Userscript Tampermonkey qui exporte n'importe quelle annonce Leboncoin en **PDF** (fiche technique nettoyee + liens utiles + description + photos HD) et/ou **JSON**, ranges automatiquement dans Telechargements/LBC_Exporter/<Categorie>/.

## Developpement

- npm install
- npm run build : genere dist/lbc-universal-exporter.user.js
- npm run watch : rebuild automatique a chaque modification dans src/

## Installation dans Tampermonkey

1. Importer dist/lbc-universal-exporter.user.js (ou ouvrir son lien Raw sur GitHub).
2. Activer le rangement en sous-dossiers : Tampermonkey -> Parametres -> Telechargements -> Mode de telechargement : API du navigateur (Browser API).
