import { Map } from "./models";
import { SvgExporter } from "./SvgExporter";

// PDF pages may be at most 14400pt (200 inches) on a side.
const MAX_PAGE_SIZE = 14400;

// TrueType versions of the map fonts (jsPDF cannot embed woff2), registered
// under the font-family names the SVG export uses.
const FONTS = [
  { file: 'roboto-v20-latin-regular.ttf', family: 'Roboto' },
  { file: 'danielbd.ttf', family: 'danielbd' }
];

//
// The PdfExporter exports the map to a vector PDF file. It draws the SVG
// export onto a PDF page the size of the map, so the PDF looks exactly like
// the SVG export. jsPDF and svg2pdf.js are loaded only when a PDF is made.
//
export class PdfExporter {
  private map: Map;

  public constructor(map: Map) {
    this.map = map;
  }

  public async export() {
    const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);

    // The map as SVG, without embedded web fonts (the PDF embeds its own).
    const svgText = await new SvgExporter(this.map).createSvg(false);
    const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
    const width = parseFloat(parsed.getAttribute('width'));
    const height = parseFloat(parsed.getAttribute('height'));

    // One SVG pixel is one PDF point, unless the map is too big for a page.
    const scale = Math.min(1, MAX_PAGE_SIZE / Math.max(width, height));
    const pageWidth = width * scale;
    const pageHeight = height * scale;

    const doc = new jsPDF({
      orientation: pageWidth > pageHeight ? 'landscape' : 'portrait',
      unit: 'pt',
      format: [pageWidth, pageHeight],
      compress: true
    });
    await this.addFonts(doc);

    // svg2pdf measures elements, so the SVG must be in the document while
    // it is converted; keep it out of sight.
    const holder = document.createElement('div');
    holder.style.cssText = 'position: absolute; left: -100000px; top: 0; visibility: hidden;';
    const svgElem = document.importNode(parsed, true) as unknown as SVGElement;
    holder.appendChild(svgElem);
    document.body.appendChild(holder);
    try {
      await svg2pdf(svgElem, doc, { x: 0, y: 0, width: pageWidth, height: pageHeight });
    } finally {
      document.body.removeChild(holder);
    }

    doc.save(`${this.map.title || 'untitled'}.pdf`);
  }

  //
  // Embed the map fonts. The fonts have no bold or italic variants, so the
  // regular font is registered for those styles too; otherwise jsPDF would
  // switch to Helvetica for bold or italic text.
  //
  private async addFonts(doc: any) {
    for (const font of FONTS) {
      const response = await fetch(`fonts/${font.file}`);
      if (!response.ok) {
        console.warn(`Could not load font for PDF: ${font.file}`);
        continue;
      }
      doc.addFileToVFS(font.file, this.toBase64(await response.arrayBuffer()));
      for (const style of ['normal', 'bold', 'italic', 'bolditalic']) {
        doc.addFont(font.file, font.family, style);
      }
    }
  }

  private toBase64(buffer: ArrayBuffer): string {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(binary);
  }
}
