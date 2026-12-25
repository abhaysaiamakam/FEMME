import { describe, expect, it } from 'vitest';

import { ImageStructureError, sniffImage, stripImageMetadata } from '../image-metadata.js';

const u16 = (value: number) => Buffer.from([value >> 8, value & 0xff]);
const segment = (marker: number, payload: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), u16(payload.length + 2), payload]);

const SCAN = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]);
const jpeg = (...segments: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...segments, segment(0xda, Buffer.from([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])), SCAN, Buffer.from([0xff, 0xd9])]);
const JFIF = segment(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1'));
const EXIF = segment(0xe1, Buffer.from('Exif\0\0GPS-SECRET-LOCATION', 'latin1'));
const XMP = segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0SECRET-XMP', 'latin1'));
const COMMENT = segment(0xfe, Buffer.from('SECRET comment', 'latin1'));
const ICC = segment(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01colour', 'latin1'));
const MAKER = segment(0xed, Buffer.from('Photoshop 3.0\0SECRET-IRB', 'latin1'));

describe('removing what a photograph says about where it was taken (M12.2 stage D)', () => {
  it('knows the three accepted kinds by their first bytes, and nothing else', () => {
    expect(sniffImage(jpeg())).toBe('image/jpeg');
    expect(sniffImage(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)]))).toBe('image/png');
    expect(sniffImage(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))).toBe('image/webp');
    for (const other of [Buffer.from('%PDF-1.7 not an image'), Buffer.from('GIF89a'), Buffer.from('plain text'), Buffer.alloc(0), Buffer.from([0xff, 0xd8])]) expect(sniffImage(other)).toBeNull();
  });

  describe('JPEG', () => {
    it('drops EXIF, XMP, comments and other application segments, and keeps the picture, JFIF and the colour profile', () => {
      const stripped = stripImageMetadata(jpeg(JFIF, EXIF, XMP, ICC, COMMENT, MAKER), 'image/jpeg');
      expect(stripped.toString('latin1')).not.toMatch(/SECRET|GPS|Exif/);
      expect(stripped.equals(jpeg(JFIF, ICC))).toBe(true);
    });

    it('keeps the stuffed bytes and restart markers of the scan exactly, and the end', () => {
      const stripped = stripImageMetadata(jpeg(EXIF), 'image/jpeg');
      expect(stripped.includes(SCAN)).toBe(true);
      expect(stripped.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
    });

    it('follows a picture made of several scans, dropping metadata between them', () => {
      const second = Buffer.concat([EXIF, segment(0xda, Buffer.from([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])), Buffer.from([0xaa, 0xbb])]);
      const two = Buffer.concat([Buffer.from([0xff, 0xd8]), JFIF, segment(0xda, Buffer.from([0x01, 0x01, 0x00, 0x00, 0x3f, 0x00])), Buffer.from([0x01, 0x02]), second, Buffer.from([0xff, 0xd9])]);
      const stripped = stripImageMetadata(two, 'image/jpeg');
      expect(stripped.toString('latin1')).not.toMatch(/GPS/);
      expect(stripped.includes(Buffer.from([0x01, 0x02]))).toBe(true);
      expect(stripped.includes(Buffer.from([0xaa, 0xbb]))).toBe(true);
    });

    it('refuses a file whose structure cannot be followed', () => {
      expect(() => stripImageMetadata(jpeg(EXIF).subarray(0, 20), 'image/jpeg')).toThrow(ImageStructureError);
      expect(() => stripImageMetadata(Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from('not a marker')]), 'image/jpeg')).toThrow(ImageStructureError);
      expect(() => stripImageMetadata(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), Buffer.alloc(4)]), 'image/jpeg')).toThrow(ImageStructureError);
    });
  });

  describe('PNG', () => {
    const chunk = (type: string, data: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, data.length]), Buffer.from(type, 'latin1'), data, Buffer.alloc(4, 7)]);
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const IHDR = chunk('IHDR', Buffer.alloc(13, 1));
    const IDAT = chunk('IDAT', Buffer.from([1, 2, 3, 4]));
    const IEND = chunk('IEND', Buffer.alloc(0));
    const png = (...middle: Buffer[]) => Buffer.concat([signature, IHDR, ...middle, IDAT, IEND]);

    it('drops text, time and EXIF chunks and keeps the rest, colour profile included', () => {
      const profile = chunk('iCCP', Buffer.from('profile'));
      const stripped = stripImageMetadata(png(chunk('tEXt', Buffer.from('Comment\0SECRET')), chunk('eXIf', Buffer.from('GPS')), chunk('tIME', Buffer.alloc(7)), chunk('iTXt', Buffer.from('SECRET')), chunk('zTXt', Buffer.from('SECRET')), profile), 'image/png');
      expect(stripped.toString('latin1')).not.toMatch(/SECRET|GPS|tEXt|eXIf|tIME|iTXt|zTXt/);
      expect(stripped.equals(png(profile))).toBe(true);
    });

    it('refuses a file with no end, or a chunk that runs past it', () => {
      expect(() => stripImageMetadata(Buffer.concat([signature, IHDR, IDAT]), 'image/png')).toThrow(ImageStructureError);
      expect(() => stripImageMetadata(Buffer.concat([signature, IHDR, Buffer.from([0, 0, 1, 0]), Buffer.from('IDAT')]), 'image/png')).toThrow(ImageStructureError);
    });
  });

  describe('WebP', () => {
    const chunk = (type: string, data: Buffer) => Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from([data.length & 0xff, (data.length >> 8) & 0xff, 0, 0]), data, data.length % 2 ? Buffer.from([0]) : Buffer.alloc(0)]);
    const riff = (...chunks: Buffer[]) => {
      const body = Buffer.concat(chunks);
      const header = Buffer.alloc(12);
      header.write('RIFF', 0, 'ascii');
      header.writeUInt32LE(4 + body.length, 4);
      header.write('WEBP', 8, 'ascii');
      return Buffer.concat([header, body]);
    };
    const flags = (value: number) => chunk('VP8X', Buffer.from([value, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    const PICTURE = chunk('VP8 ', Buffer.from([9, 8, 7, 6, 5]));

    it('drops EXIF and XMP, clears their flags, fixes the size and keeps the picture', () => {
      const file = riff(flags(0x2c), PICTURE, chunk('EXIF', Buffer.from('GPS-SECRET')), chunk('XMP ', Buffer.from('SECRET-XMP')));
      const stripped = stripImageMetadata(file, 'image/webp');
      expect(stripped.toString('latin1')).not.toMatch(/SECRET|EXIF|XMP/);
      expect(stripped.equals(riff(flags(0x20), PICTURE))).toBe(true);
      expect(stripped.readUInt32LE(4)).toBe(stripped.length - 8);
    });

    it('leaves a plain picture as it was', () => {
      const file = riff(PICTURE);
      expect(stripImageMetadata(file, 'image/webp').equals(file)).toBe(true);
    });

    it('refuses a size that runs past the file', () => {
      const file = riff(PICTURE);
      file.writeUInt32LE(9999, 4);
      expect(() => stripImageMetadata(file, 'image/webp')).toThrow(ImageStructureError);
    });
  });
});
