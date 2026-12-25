/**
 * Removing what a photograph says about where and how it was taken (M12.2 stage D). A phone writes the place, the time and the device
 * into the file; a photograph kept in a pregnancy must not carry them out of her control. This keeps the picture and the colour
 * information and drops the rest: JPEG application segments (EXIF, XMP and the like) and comments, PNG text, time and EXIF chunks, and WebP
 * EXIF and XMP chunks. It reads the structure only; it never decodes the picture. A file whose structure cannot be followed is refused.
 */
export type ImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export class ImageStructureError extends Error {
  constructor(message = 'The image could not be read') {
    super(message);
    this.name = 'ImageStructureError';
  }
}

/** The type of an image from its first bytes, or null when it is none of the three accepted. */
export function sniffImage(bytes: Buffer): ImageMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

export function stripImageMetadata(bytes: Buffer, mimeType: ImageMimeType): Buffer {
  if (mimeType === 'image/jpeg') return stripJpeg(bytes);
  if (mimeType === 'image/png') return stripPng(bytes);
  return stripWebp(bytes);
}

// ---- JPEG: segments are FF marker, then (unless standalone) a two-byte length that counts itself

/** Kept: JFIF (E0), the colour profile (E2) and the Adobe colour flag (EE). Dropped: EXIF and XMP (E1), the other application segments and comments. */
const KEEP_APP = new Set([0xe0, 0xe2, 0xee]);

function stripJpeg(bytes: Buffer): Buffer {
  const out: Buffer[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw new ImageStructureError();
    let marker = bytes[at + 1];
    while (marker === 0xff) {
      // fill bytes before a marker
      at += 1;
      marker = bytes[at + 1];
    }
    if (marker === undefined) throw new ImageStructureError();
    if (marker === 0xd9) {
      out.push(bytes.subarray(at, at + 2));
      return Buffer.concat(out);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      out.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }
    if (at + 4 > bytes.length) throw new ImageStructureError();
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > bytes.length) throw new ImageStructureError();
    const end = at + 2 + length;
    const dropped = (marker >= 0xe1 && marker <= 0xef && !KEEP_APP.has(marker)) || marker === 0xfe;
    if (!dropped) out.push(bytes.subarray(at, end));
    at = end;
    if (marker === 0xda) {
      // the scan: entropy-coded bytes follow until the next real marker (FF00 is a stuffed byte, FFD0 to FFD7 restart the scan)
      const start = at;
      while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0x00 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7) && bytes[at + 1] !== 0xff)) at += 1;
      if (at + 1 >= bytes.length) throw new ImageStructureError();
      out.push(bytes.subarray(start, at));
    }
  }
  throw new ImageStructureError();
}

// ---- PNG: signature, then chunks of length (4), type (4), data, CRC (4)

const PNG_DROPPED = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

function stripPng(bytes: Buffer): Buffer {
  const out: Buffer[] = [bytes.subarray(0, 8)];
  let at = 8;
  let ended = false;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw new ImageStructureError();
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString('latin1');
    const end = at + 12 + length;
    if (end > bytes.length) throw new ImageStructureError();
    if (!PNG_DROPPED.has(type)) out.push(bytes.subarray(at, end));
    at = end;
    if (type === 'IEND') {
      ended = true;
      break;
    }
  }
  if (!ended) throw new ImageStructureError();
  return Buffer.concat(out);
}

// ---- WebP: RIFF size, "WEBP", then chunks of type (4), little-endian size (4), data padded to an even length

function stripWebp(bytes: Buffer): Buffer {
  const riffEnd = 8 + bytes.readUInt32LE(4);
  if (riffEnd > bytes.length || riffEnd < 12) throw new ImageStructureError();
  const chunks: Buffer[] = [];
  let at = 12;
  while (at < riffEnd) {
    if (at + 8 > riffEnd) throw new ImageStructureError();
    const type = bytes.subarray(at, at + 4).toString('latin1');
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size + (size % 2);
    if (end > riffEnd) throw new ImageStructureError();
    if (type === 'EXIF' || type === 'XMP ') {
      at = end;
      continue;
    }
    const chunk = Buffer.from(bytes.subarray(at, end));
    // the extended header says which optional chunks follow: clear the EXIF (8) and XMP (4) flags
    if (type === 'VP8X' && size >= 1) chunk[8] &= ~0x0c;
    chunks.push(chunk);
    at = end;
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}
