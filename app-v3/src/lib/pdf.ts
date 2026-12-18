/* PDF minimal sans bibliothèque : pages A4, police Helvetica (WinAnsi, accents français), texte et traits.
   Suffit pour les relevés mensuels ; aucune donnée ne quitte le téléphone. */

const W = 595.28, H = 841.89;
// Caractères hors Latin-1 présents dans WinAnsi (le reste devient « ? »).
const WIN: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '−': 0x2d, '\u202f': 0x20, '\u00a0': 0x20 };
function octets(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    const b = WIN[ch] ?? (c < 256 ? c : 0x3f);
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c);
    out.push(b);
  }
  return out;
}
// Largeurs Helvetica (1/1000 em) pour aligner les montants à droite ; approximation pour les lettres accentuées.
const LARG = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500'.split(',').map(Number);
export function largeur(s: string, taille: number, gras = false) {
  let w = 0;
  for (const ch of s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')) { const c = ch.charCodeAt(0); w += c >= 32 && c < 32 + LARG.length ? LARG[c - 32] : 556; }
  return w * taille / 1000 * (gras ? 1.05 : 1);
}

export class Pdf {
  private pages: string[] = [];
  private cur = '';
  y = H - 50;
  readonly marge = 42;
  readonly largeurUtile = W - 84;
  constructor() { this.page(); }
  page() { if (this.cur) this.pages.push(this.cur); this.cur = ''; this.y = H - 50; }
  /** Passe à la page suivante s'il reste moins de h points. */
  place(h: number) { if (this.y - h < 50) this.page(); }
  texte(s: string, x: number, y: number, taille = 10, gras = false, gris = false) {
    const t = octets(s).map(b => String.fromCharCode(b)).join('');
    this.cur += `${gris ? '0.42 g' : '0 g'} BT /${gras ? 'F2' : 'F1'} ${taille} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${t}) Tj ET\n`;
  }
  droite(s: string, xFin: number, y: number, taille = 10, gras = false, gris = false) { this.texte(s, xFin - largeur(s, taille, gras), y, taille, gras, gris); }
  trait(y: number, gris = 0.82) { this.cur += `${gris} G 0.6 w ${this.marge} ${y.toFixed(1)} m ${(W - this.marge).toFixed(1)} ${y.toFixed(1)} l S\n`; }
  fond(y: number, h: number, gris = 0.95) { this.cur += `${gris} g ${this.marge} ${y.toFixed(1)} ${this.largeurUtile.toFixed(1)} ${h.toFixed(1)} re f\n`; }
  /** Fichier PDF complet (octets). */
  fin(pied = ''): Uint8Array {
    this.pages.push(this.cur); this.cur = '';
    const n = this.pages.length;
    const objs: string[] = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    const kids = this.pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
    objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`;
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pages.forEach((c, i) => {
      const bas = octets(`${pied}${pied ? ' · ' : ''}page ${i + 1}/${n}`).map(b => String.fromCharCode(b)).join('');
      const contenu = c + `0.42 g BT /F1 8 Tf ${this.marge} 28 Td (${bas}) Tj ET\n`;
      objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
      objs[6 + i * 2] = `<< /Length ${contenu.length} >>\nstream\n${contenu}endstream`;
    });
    let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
    const pos: number[] = [];
    for (let i = 1; i < objs.length; i++) { pos[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const b = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) b[i] = out.charCodeAt(i) & 0xff;
    return b;
  }
}

/** Partage le fichier : feuille de partage Android (APK avec les modules Share + Filesystem), partage du navigateur,
 *  sinon téléchargement. Renvoie un message pour l'écran. */
export async function partagerFichier(octetsPdf: Uint8Array, nom: string, titre: string, type = 'application/pdf'): Promise<string> {
  const cap = (window as any).Capacitor;
  const P = cap?.isNativePlatform?.() ? cap.Plugins : null;
  if (P?.Filesystem && P?.Share) {
    let bin = ''; for (let i = 0; i < octetsPdf.length; i += 0x8000) bin += String.fromCharCode(...octetsPdf.subarray(i, i + 0x8000));
    const r = await P.Filesystem.writeFile({ path: nom, data: btoa(bin), directory: 'CACHE' });
    await P.Share.share({ title: titre, files: [r.uri], dialogTitle: 'Partager le relevé' });
    return '';
  }
  const fichier = new File([octetsPdf as BlobPart], nom, { type });
  const nav = navigator as any;
  if (nav.canShare?.({ files: [fichier] })) {
    try { await nav.share({ files: [fichier], title: titre }); return ''; } catch (e) { if ((e as Error)?.name === 'AbortError') return ''; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(fichier); a.download = nom; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return cap?.isNativePlatform?.() ? 'PDF créé. Si rien ne s’ouvre, installez la dernière version de l’app Moby (partage des fichiers).' : '';
}
