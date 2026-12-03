import moul from '@fontsource/moul/files/moul-khmer-400-normal.woff2';
import khmerOsMuol from '../../assets/fonts/KhmerOSMuol.ttf';
import siemreap from '@fontsource/siemreap/files/siemreap-khmer-400-normal.woff2';

// The faces of the accounting engine's tax invoice / disbursement: Khmer OS Muol for the Khmer
// company name and titles (bundled as "GS Muol", so every computer prints the same), Moul and
// Siemreap for the rest. Self-hosted (the CSP blocks Google Fonts) and registered for Khmer
// characters only; an installed "Khmer OS Muol" / "Khmer OS Siemreap" is used first.
const KHMER = 'U+1780-17FF, U+19E0-19FF, U+200B-200D, U+25CC';

/**
 * Registers the faces in a document. Script-added fonts aren't in the page's stylesheets, so
 * a print frame (Credit Note / Record Summary "Print" and "PDF File") needs its own copy.
 */
export function addPrintFonts(doc: Document): FontFace[] {
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  if (!win || typeof win.FontFace === 'undefined' || !doc.fonts) return [];
  return (
    [
      ['GS Muol', khmerOsMuol, 'truetype'],
      ['GS Moul', moul, 'woff2'],
      ['GS Siemreap', siemreap, 'woff2'],
    ] as const
  ).map(([family, url, format]) => {
    const face = new win.FontFace(
      family,
      `url(${new URL(url, window.location.href).href}) format('${format}')`,
      { unicodeRange: KHMER, display: 'swap' },
    );
    doc.fonts.add(face);
    return face;
  });
}

if (typeof document !== 'undefined') addPrintFonts(document);
