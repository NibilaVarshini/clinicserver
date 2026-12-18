'use strict';

const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { put, del, get } = require('@vercel/blob');
const env = require('../config/env');
const AppError = require('../utils/app-error');

/**
 * Thin wrapper over Vercel Blob. Everything that touches the store goes
 * through here, so the token, the access levels and the "is this ours" rule
 * live in one place.
 *
 * Medical documents are PRIVATE blobs: their URL is useless without the
 * server's token, and the bytes are streamed through the API after the
 * access check. Profile photos are PUBLIC: their URL is stored in
 * users.profile_image and loaded directly by the app.
 */

const ACCESS = Object.freeze({ DOCUMENT: 'private', AVATAR: 'public' });

const BLOB_HOST_SUFFIX = '.blob.vercel-storage.com';

/** Store id embedded in a read-write token: vercel_blob_rw_<storeId>_<secret>. */
function storeIdFromToken(token) {
  const [, , , storeId = ''] = String(token || '').split('_');
  return storeId.toLowerCase();
}

const isConfigured = () => env.blob.enabled;

/** @throws 503 when BLOB_READ_WRITE_TOKEN is not set. */
function assertConfigured() {
  if (!isConfigured()) throw new AppError('File storage is not configured', 503);
}

/**
 * Uploads a buffer under `pathname` (a random suffix is added).
 * @returns {Promise<{ url: string, pathname: string }>}
 */
async function upload(pathname, buffer, contentType, access) {
  assertConfigured();
  const result = await put(pathname, buffer, {
    access,
    contentType,
    addRandomSuffix: true,
    token: env.blob.token,
  });
  return { url: result.url, pathname: result.pathname };
}

/** True only for URLs on this deployment's own Blob store. External URLs are never touched. */
function isOwnBlobUrl(url) {
  if (!url || !isConfigured()) return false;
  try {
    const { protocol, hostname } = new URL(url);
    const host = hostname.toLowerCase();
    const storeId = storeIdFromToken(env.blob.token);
    return protocol === 'https:' && Boolean(storeId) && host.endsWith(BLOB_HOST_SUFFIX) && host.startsWith(`${storeId}.`);
  } catch {
    return false;
  }
}

/** Best-effort delete: failures are logged, never thrown (the database row is the source of truth). */
async function remove(urlOrPathname) {
  if (!urlOrPathname || !isConfigured()) return;
  try {
    await del(urlOrPathname, { token: env.blob.token });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`[${new Date().toISOString()}] Blob delete failed for ${urlOrPathname}:`, err.message);
  }
}

/**
 * Opens a blob for reading with the server token, so its URL never reaches
 * the client. Nothing is written to the response yet: the caller sets its
 * headers, then calls pipeTo().
 * @returns {Promise<{ stream: import('stream').Readable, size: number|null }>}
 * @throws 404 when the blob no longer exists in the store
 */
async function open(blobUrl, access) {
  assertConfigured();
  const result = await get(blobUrl, { access, token: env.blob.token, useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw AppError.notFound('Document file not found');
  }
  return { stream: Readable.fromWeb(result.stream), size: result.blob.size ?? null };
}

const pipeTo = (stream, res) => pipeline(stream, res);

module.exports = { ACCESS, isConfigured, assertConfigured, upload, isOwnBlobUrl, remove, open, pipeTo };
