import { describe, expect, it } from 'vitest';
import { buildSingleImagePdf } from './export';

describe('buildSingleImagePdf', () => {
  it('embeds a JPEG byte stream in a valid PDF 1.4 structure with accurate xref offsets', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const pdf = buildSingleImagePdf(fakeJpeg, 1080, 1350);
    const text = new TextDecoder('latin1').decode(pdf);

    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('/Width 1080');
    expect(text).toContain('/Height 1350');
    expect(text).toContain('/MediaBox [0 0 476.22 595.28]');

    const xrefMatch = text.match(/xref\n0 6\n([\s\S]*?)trailer/);
    expect(xrefMatch).not.toBeNull();
    const lines = xrefMatch![1].trim().split('\n');
    expect(lines).toHaveLength(6);

    for (let i = 1; i < lines.length; i++) {
      const offset = Number(lines[i].slice(0, 10));
      const slice = text.slice(offset, offset + 7);
      expect(slice).toBe(`${i} 0 obj`);
    }

    const startXrefMatch = text.match(/startxref\n(\d+)\n%%EOF/);
    expect(startXrefMatch).not.toBeNull();
    const xrefOffset = Number(startXrefMatch![1]);
    expect(text.slice(xrefOffset, xrefOffset + 4)).toBe('xref');

    const streamMarker = 'stream\n';
    const imageObjPos = text.indexOf('4 0 obj');
    const streamStart = text.indexOf(streamMarker, imageObjPos) + streamMarker.length;
    const embedded = pdf.slice(streamStart, streamStart + fakeJpeg.length);
    expect(Array.from(embedded)).toEqual(Array.from(fakeJpeg));
  });
});
