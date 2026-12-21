import { sanitizeForPdf, buildRelativePath, formatEur } from '../utils/format.js';
import { downloadBlobToPath } from '../utils/download.js';
import { downloadAllPhotos } from './images.js';

export async function exportPdf(ad, onStatus) {
  const JsPDFCtor =
    (window.jspdf && window.jspdf.jsPDF) ||
    (typeof jspdf !== 'undefined' && jspdf.jsPDF);

  if (!JsPDFCtor) {
    throw new Error('Librairie jsPDF introuvable.');
  }

  const doc = new JsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = margin;

  const [r, g, b] = ad.plateforme?.couleur_rgb || [236, 90, 19];
  const siteName = sanitizeForPdf(ad.plateforme?.nom || 'LEBONCOIN');

  const ensureSpace = (neededHeight) => {
    if (y + neededHeight > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  // --- Bandeau dynamique (Orange LBC / Teal Vinted) ---
  const catHeader = sanitizeForPdf((ad.categorie?.nom || 'ANNONCE').toUpperCase());
  doc.setFillColor(r, g, b);
  doc.rect(0, 0, pageW, 12, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`${siteName} - ${catHeader}`, margin, 8);
  doc.setFont('helvetica', 'normal');
  doc.text(`ID ${sanitizeForPdf(ad.id)}`, pageW - margin, 8, { align: 'right' });

  // --- Titre + Prix ---
  y = 20;
  doc.setTextColor(20, 20, 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  const titleLines = doc.splitTextToSize(sanitizeForPdf(ad.titre || 'Annonce'), contentW - 40);
  doc.text(titleLines, margin, y);

  if (ad.prix_eur != null) {
    doc.setTextColor(r, g, b);
    doc.setFontSize(16);
    doc.text(sanitizeForPdf(formatEur(ad.prix_eur)), pageW - margin, y, { align: 'right' });
  }
  y += Math.max(titleLines.length * 6, 8) + 1;

  // --- Sous-titre alternatif (original ou traduit si différent) ---
  const origTitle = (ad.textes?.titre_original || '').trim();
  const tradTitle = (ad.textes?.titre_traduit || '').trim();
  if (
    origTitle &&
    tradTitle &&
    origTitle.replace(/\s+/g, ' ').toLowerCase() !== tradTitle.replace(/\s+/g, ' ').toLowerCase()
  ) {
    const showingTrad = (ad.titre || '').trim() === tradTitle;
    const altLabel = showingTrad ? `Titre original : ${origTitle}` : `Titre traduit : ${tradTitle}`;
    doc.setTextColor(95, 95, 95);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9.5);
    const altLines = doc.splitTextToSize(sanitizeForPdf(altLabel), contentW);
    doc.text(altLines, margin, y);
    y += altLines.length * 4.4 + 1;
  } else {
    y += 1;
  }

  // --- Sous-infos (Lieu, Vendeur + Note/Badges, Date) ---
  doc.setTextColor(80, 80, 80);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const locParts = [
    ...new Set(
      [
        ad.localisation?.ville,
        ad.localisation?.code_postal,
        ad.localisation?.departement,
        ad.localisation?.pays
      ].filter(Boolean)
    )
  ];

  const sellerExtra = [
    ad.vendeur?.nom,
    ad.vendeur?.note ? `Note ${ad.vendeur.note}` : null,
    ad.vendeur?.nb_avis != null ? `${ad.vendeur.nb_avis} avis` : null,
    ad.vendeur?.derniere_connexion || null,
    Array.isArray(ad.vendeur?.badges) && ad.vendeur.badges.length
      ? ad.vendeur.badges.join(', ')
      : null
  ]
    .filter(Boolean)
    .join(', ');

  const metaLine = [
    locParts.length ? `Lieu : ${locParts.join(', ')}` : null,
    `Vendeur : ${ad.vendeur?.type || 'Particulier'}${sellerExtra ? ` (${sellerExtra})` : ''}`,
    ad.date_publication ? `Publiee : ${ad.date_publication.slice(0, 16).replace('T', ' ')}` : null
  ]
    .filter(Boolean)
    .join('  |  ');

  const metaLines = doc.splitTextToSize(sanitizeForPdf(metaLine), contentW);
  doc.text(metaLines, margin, y);
  y += metaLines.length * 4.5 + 1;

  // --- Indicateurs de prix ---
  const pi = ad.indicateurs_prix || {};
  const priceInsightParts = [
    pi.prix_protection_incluse_eur != null
      ? `Total protection incluse : ${formatEur(pi.prix_protection_incluse_eur)}`
      : null,
    pi.frais_protection_eur != null
      ? `Frais protection : ${formatEur(pi.frais_protection_eur)}`
      : null,
    pi.frais_port_min_eur != null
      ? `Livraison des : ${formatEur(pi.frais_port_min_eur)}`
      : null,
    pi.reduction_lots ? `Lots : ${pi.reduction_lots}` : null,
    pi.ancien_prix_eur ? `Ancien prix : ${formatEur(pi.ancien_prix_eur)}` : null,
    pi.estimation_min_eur && pi.estimation_max_eur
      ? `Estimation LBC : ${pi.estimation_min_eur} - ${pi.estimation_max_eur} EUR`
      : null,
    pi.positionnement_prix ? `Positionnement : ${pi.positionnement_prix}` : null
  ].filter(Boolean);

  if (priceInsightParts.length > 0) {
    doc.setTextColor(r, g, b);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const piLines = doc.splitTextToSize(sanitizeForPdf(priceInsightParts.join('  |  ')), contentW);
    doc.text(piLines, margin, y);
    y += piLines.length * 4.5;
  }

  doc.setTextColor(37, 99, 235);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const urlLines = doc.splitTextToSize(sanitizeForPdf(ad.url), contentW);
  doc.text(urlLines, margin, y);
  y += urlLines.length * 4 + 2;

  // --- Caractéristiques ---
  const allSpecs = Object.entries(ad.caracteristiques || {});
  const shortSpecs = allSpecs.filter(([, v]) => String(v).length <= 32);
  const longSpecs = allSpecs.filter(([, v]) => String(v).length > 32);

  if (allSpecs.length > 0) {
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text('Caracteristiques', margin, y);
    y += 4;

    const colW = (contentW - 4) / 2;
    doc.setFontSize(9);

    for (let i = 0; i < shortSpecs.length; i += 2) {
      const left = shortSpecs[i];
      const right = shortSpecs[i + 1];
      const rowH = 6.5;
      ensureSpace(rowH + 2);

      if ((i / 2) % 2 === 0) {
        doc.setFillColor(246, 246, 248);
        doc.rect(margin, y, contentW, rowH, 'F');
      }

      const drawCell = (entry, xStart) => {
        if (!entry) return;
        const [k, v] = entry;
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(70, 70, 70);
        doc.text(sanitizeForPdf(`${k} :`).slice(0, 30), xStart + 2, y + 4.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(20, 20, 20);
        doc.text(sanitizeForPdf(String(v)).slice(0, 34), xStart + colW - 2, y + 4.5, {
          align: 'right'
        });
      };

      drawCell(left, margin);
      drawCell(right, margin + colW + 4);
      y += rowH;
    }

    if (longSpecs.length > 0) {
      y += 3;
      longSpecs.forEach(([k, v]) => {
        const text = sanitizeForPdf(`${k} : ${v}`);
        const lines = doc.splitTextToSize(text, contentW - 4);
        ensureSpace(lines.length * 4.5 + 3);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(40, 40, 40);
        doc.text(lines, margin + 2, y);
        y += lines.length * 4.3 + 2;
      });
    }
    y += 4;
  }

  // --- Historique Autoviza (LBC Voitures) ---
  const av = ad.historique_autoviza;
  if (av) {
    ensureSpace(18);
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    const ownerCount = av.nb_proprietaires_detectes || ad.resume_historique_lbc?.owners;
    const avTitle = ownerCount
      ? `Historique Autoviza (${ownerCount} proprietaire(s) detecte(s))`
      : 'Historique Autoviza';
    doc.text(sanitizeForPdf(avTitle), margin, y);
    y += 5;

    if (av.statut === 'indisponible') {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.8);
      doc.setTextColor(120, 120, 120);
      doc.text(sanitizeForPdf(`Rapport non recupere automatiquement (${av.erreur || 'voir lien'}).`), margin, y);
      y += 5;
    } else {
      if (av.alertes && av.alertes.length > 0) {
        const alertLines = av.alertes.flatMap((a) =>
          doc.splitTextToSize(sanitizeForPdf(`! ${a}`), contentW - 6)
        );
        const boxH = alertLines.length * 4.2 + 4;
        ensureSpace(boxH + 3);
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(220, 38, 38);
        doc.rect(margin, y, contentW, boxH, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(185, 28, 28);
        doc.text(alertLines, margin + 3, y + 4.5);
        y += boxH + 3;
      }

      if (av.evenements && av.evenements.length > 0) {
        doc.setFontSize(8.5);
        av.evenements.forEach((ev, idx) => {
          const parts = [
            ev.date || 'Date ?',
            ev.km != null ? `${ev.km.toLocaleString('fr-FR').replace(/\s/g, ' ')} km` : null,
            ev.proprietaire != null ? `Prop. #${ev.proprietaire}` : null,
            ev.evenement,
            ev.detail
          ].filter(Boolean);

          const lineText = sanitizeForPdf(parts.join('  |  '));
          const wrapped = doc.splitTextToSize(lineText, contentW - 4);
          const rowH = wrapped.length * 4 + 2;
          ensureSpace(rowH + 1);

          if (idx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
            doc.rect(margin, y, contentW, rowH, 'F');
          }
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(35, 35, 35);
          doc.text(wrapped, margin + 2, y + 3.6);
          y += rowH;
        });
        y += 3;
      }
    }
  }

  // --- Liens utiles ---
  const linkEntries = Object.entries(ad.liens_utiles || {});
  if (linkEntries.length > 0) {
    ensureSpace(12);
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Liens utiles', margin, y);
    y += 4.5;

    linkEntries.forEach(([k, url]) => {
      const lines = doc.splitTextToSize(sanitizeForPdf(`${k} : ${url}`), contentW);
      ensureSpace(lines.length * 4.2 + 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(37, 99, 235);
      doc.text(lines, margin, y);
      y += lines.length * 4.2 + 1.5;
    });
    y += 3;
  }

  // --- Description (bilingue pour Vinted si disponible) ---
  const drawTextSection = (heading, badge, bodyText, noteText, bgRgb, borderRgb) => {
    ensureSpace(20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.text(sanitizeForPdf(badge ? `${heading} (${badge})` : heading), margin, y);
    y += 1.8;
    doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
    doc.setLineWidth(0.5);
    doc.line(margin, y, margin + contentW, y);
    doc.setLineWidth(0.2);
    y += 4.5;

    const lines = doc.splitTextToSize(sanitizeForPdf(bodyText || 'Aucune description.'), contentW - 4);
    const lineH = 4.6;
    lines.forEach((line) => {
      ensureSpace(lineH + 1);
      if (bgRgb) {
        doc.setFillColor(bgRgb[0], bgRgb[1], bgRgb[2]);
        doc.rect(margin, y - 3.3, contentW, lineH, 'F');
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.4);
      doc.setTextColor(30, 30, 30);
      doc.text(line, margin + 2, y);
      y += lineH;
    });

    if (noteText) {
      y += 1;
      const nLines = doc.splitTextToSize(sanitizeForPdf(noteText), contentW);
      ensureSpace(nLines.length * 4 + 1);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8.2);
      doc.setTextColor(120, 120, 120);
      doc.text(nLines, margin, y);
      y += nLines.length * 4;
    }
    y += 4;
  };

  const tx = ad.textes;
  const origDesc = (tx?.description_originale || '').trim();
  const tradDesc = (tx?.description_traduite || '').trim();
  const hasBothDesc =
    origDesc &&
    tradDesc &&
    origDesc.replace(/\s+/g, ' ').toLowerCase() !== tradDesc.replace(/\s+/g, ' ').toLowerCase();

  if (hasBothDesc) {
    drawTextSection(
      'Description originale',
      tx.langue_source ? tx.langue_source.toUpperCase() : 'texte source',
      origDesc,
      null,
      [240, 249, 250],
      [0, 119, 130]
    );
    drawTextSection(
      'Traduction automatique (Vinted)',
      tx.source_traduction || 'auto',
      tradDesc,
      'Traduction fournie par Vinted - se fier au texte original ci-dessus pour les details techniques.',
      [248, 250, 252],
      [75, 85, 99]
    );
  } else if (tx && tradDesc && !origDesc) {
    drawTextSection(
      'Description (traduction Vinted)',
      tx.langue_source ? tx.langue_source.toUpperCase() : 'auto',
      tradDesc,
      'Texte original non recupere (ouvre la fiche produit ou verifie le bouton Voir l original).',
      [248, 250, 252],
      [75, 85, 99]
    );
  } else if (tx && origDesc) {
    const hint =
      tx.source_traduction === 'hors_fiche'
        ? 'Export depuis la grille : ouvre la fiche pour activer la bascule original/traduction.'
        : 'Aucune traduction distincte detectee (article deja en francais ou bascule absente).';
    drawTextSection(
      'Description originale',
      tx.langue_source ? tx.langue_source.toUpperCase() : null,
      origDesc,
      hint,
      null,
      [20, 20, 20]
    );
  } else {
    ensureSpace(16);
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text('Description du vendeur', margin, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(35, 35, 35);
    const descLines = doc.splitTextToSize(
      sanitizeForPdf(ad.description || 'Aucune description.'),
      contentW
    );
    const lineH = 4.6;

    for (const line of descLines) {
      ensureSpace(lineH);
      doc.text(line, margin, y);
      y += lineH;
    }
  }

  // --- Photos HD (2 par page A4) ---
  const photoUrls = ad.photos?.urls_hd || [];
  if (photoUrls.length > 0) {
    if (onStatus) onStatus(`Photos 0/${photoUrls.length}...`);
    const images = await downloadAllPhotos(photoUrls, (done, total) => {
      if (onStatus) onStatus(`Photos ${done}/${total}...`);
    });

    const slotH = (pageH - margin * 2 - 14) / 2;
    const maxImgW = contentW;
    const maxImgH = slotH - 6;

    images.forEach((img, index) => {
      const slotIndex = index % 2;
      if (slotIndex === 0) doc.addPage();
      const slotTop = margin + slotIndex * (slotH + 10);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(100, 100, 100);
      doc.text(`Photo ${index + 1} / ${images.length}`, margin, slotTop + 3);

      const scale = Math.min(maxImgW / img.width, maxImgH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const xCentered = margin + (maxImgW - drawW) / 2;

      doc.addImage(img.dataUrl, 'JPEG', xCentered, slotTop + 5, drawW, drawH, undefined, 'FAST');
    });
  }

  const pdfBlob = doc.output('blob');
  const relPath = buildRelativePath(ad, 'pdf');
  return downloadBlobToPath(pdfBlob, relPath);
}