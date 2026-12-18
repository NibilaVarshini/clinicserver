'use strict';

/**
 * File type detection from the file's first bytes ("magic numbers"). The
 * client-sent MIME type and file extension are never trusted.
 */

const FILE_TYPES = Object.freeze({
  JPEG: 'image/jpeg',
  PNG: 'image/png',
  WEBP: 'image/webp',
  PDF: 'application/pdf',
});

const EXTENSIONS = Object.freeze({
  [FILE_TYPES.JPEG]: 'jpg',
  [FILE_TYPES.PNG]: 'png',
  [FILE_TYPES.WEBP]: 'webp',
  [FILE_TYPES.PDF]: 'pdf',
});

/** Medical documents: photos and PDFs. */
const DOCUMENT_TYPES = Object.freeze([FILE_TYPES.JPEG, FILE_TYPES.PNG, FILE_TYPES.WEBP, FILE_TYPES.PDF]);
/** Profile photos: images only. */
const IMAGE_TYPES = Object.freeze([FILE_TYPES.JPEG, FILE_TYPES.PNG, FILE_TYPES.WEBP]);

const startsWith = (buffer, bytes, offset = 0) =>
  buffer.length >= offset + bytes.length && bytes.every((b, i) => buffer[offset + i] === b);

/** Detected MIME type of `buffer`, or null when it is not one of the known types. */
function sniff(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return FILE_TYPES.JPEG;
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47])) return FILE_TYPES.PNG;
  // RIFF....WEBP: bytes 4-7 are the chunk size.
  if (startsWith(buffer, [0x52, 0x49, 0x46, 0x46]) && startsWith(buffer, [0x57, 0x45, 0x42, 0x50], 8)) {
    return FILE_TYPES.WEBP;
  }
  if (startsWith(buffer, [0x25, 0x50, 0x44, 0x46])) return FILE_TYPES.PDF; // %PDF
  return null;
}

/** The detected type when it is in `allowed`, otherwise null. */
function detectFileType(buffer, allowed) {
  const type = sniff(buffer);
  return type && allowed.includes(type) ? type : null;
}

/**
 * Lower-case, [a-z0-9._-] only, no leading dots, at most `max` characters.
 * Falls back to `fallback` when nothing usable is left.
 */
function sanitiseName(name, { max = 80, fallback = 'file' } = {}) {
  const clean = String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, max)
    .replace(/[.-]+$/g, '');
  return clean || fallback;
}

/** File name with the extension of the detected type, e.g. "mri-report.jpg". */
function fileNameFor(name, contentType, fallback = 'document') {
  const ext = EXTENSIONS[contentType];
  const base = sanitiseName(name, { fallback })
    .replace(/\.[a-z0-9]{1,5}$/, '')
    .replace(/[.-]+$/, '') || fallback;
  return ext ? `${base}.${ext}` : base;
}

module.exports = { FILE_TYPES, DOCUMENT_TYPES, IMAGE_TYPES, detectFileType, sanitiseName, fileNameFor };
