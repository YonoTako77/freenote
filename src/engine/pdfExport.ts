/**
 * Minimal zero-dependency PDF 1.4 builder that embeds one or more JPEG images
 * as full-bleed 3:4 pages (595.28 x 793.7 pt, matching 1536x2048 aspect ratio).
 * Works 100% offline with zero external libraries.
 */

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  widthPx: number;
  heightPx: number;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export function buildPdfFromJpegPages(pages: PdfJpegPage[]): Blob {
  if (pages.length === 0) {
    throw new Error('PDFに変換するページがありません。');
  }

  const encoder = new TextEncoder();
  const enc = (str: string) => encoder.encode(str);

  // PDF Object numbering:
  // 1 = Catalog
  // 2 = Pages
  // For each page i (0..N-1):
  //   pageObjId    = 3 + i * 3
  //   imageObjId   = 3 + i * 3 + 1
  //   contentObjId = 3 + i * 3 + 2
  const objects: Array<{id: number; body: Uint8Array}> = [];
  const pageKidsRefs: string[] = [];

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageObjId = 3 + i * 3;
    const imageObjId = pageObjId + 1;
    const contentObjId = pageObjId + 2;

    // Preserve exact aspect ratio at ~595.28 pt width (A4 width)
    const ptW = p.widthPx >= p.heightPx ? 841.89 : 595.28;
    const ptH = Number(((ptW * p.heightPx) / Math.max(1, p.widthPx)).toFixed(2));

    pageKidsRefs.push(`${pageObjId} 0 R`);

    const contentStreamStr = `q\n${ptW.toFixed(2)} 0 0 ${ptH.toFixed(
      2
    )} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = enc(contentStreamStr);

    objects.push({
      id: pageObjId,
      body: enc(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(
          2
        )} ${ptH.toFixed(
          2
        )}] /Resources << /XObject << /Im0 ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>`
      ),
    });

    const imgHeader = enc(
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.byteLength} >>\nstream\n`
    );
    const imgFooter = enc('\nendstream');
    objects.push({
      id: imageObjId,
      body: concatUint8Arrays([imgHeader, p.jpegBytes, imgFooter]),
    });

    objects.push({
      id: contentObjId,
      body: concatUint8Arrays([
        enc(`<< /Length ${contentBytes.byteLength} >>\nstream\n`),
        contentBytes,
        enc('endstream'),
      ]),
    });
  }

  const catalogObj = {
    id: 1,
    body: enc('<< /Type /Catalog /Pages 2 0 R >>'),
  };
  const pagesObj = {
    id: 2,
    body: enc(
      `<< /Type /Pages /Kids [${pageKidsRefs.join(' ')}] /Count ${
        pages.length
      } >>`
    ),
  };

  const allObjects = [catalogObj, pagesObj, ...objects];
  allObjects.sort((a, b) => a.id - b.id);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = new Array(allObjects.length + 1).fill(0);
  let byteOffset = 0;

  const pushChunk = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.byteLength;
  };

  // Header + binary comment
  pushChunk(enc('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n'));

  for (const obj of allObjects) {
    offsets[obj.id] = byteOffset;
    pushChunk(enc(`${obj.id} 0 obj\n`));
    pushChunk(obj.body);
    pushChunk(enc('\nendobj\n'));
  }

  const xrefOffset = byteOffset;
  const totalCount = allObjects.length + 1;
  let xrefStr = `xref\n0 ${totalCount}\n0000000000 65535 f \n`;
  for (let id = 1; id < totalCount; id++) {
    xrefStr += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pushChunk(enc(xrefStr));
  pushChunk(
    enc(
      `trailer\n<< /Size ${totalCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    )
  );

  const pdfBytes = concatUint8Arrays(chunks);
  return new Blob([pdfBytes.buffer as ArrayBuffer], {type: 'application/pdf'});
}

export async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.9
): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
  );
  if (!blob) {
    throw new Error('JPEG変換に失敗しました。');
  }
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}
