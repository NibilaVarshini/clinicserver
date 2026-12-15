'use strict';

/**
 * Builds the revision history of a versioned record (consultation or
 * prescription).
 *
 * Storage model: the main row always holds the latest version. When a
 * completed record is edited, the content being replaced is saved in a
 * *_versions row (`version` = the replaced version) together with who
 * replaced it, when and why. So the author/reason of version k is stored on
 * the *_versions row of version k - 1.
 *
 * @param {object} p
 * @param {number} p.currentVersion
 * @param {object} p.currentData        content of the current version
 * @param {{user_id: number|null, full_name: string|null}} p.createdBy
 * @param {Date} p.createdAt
 * @param {Array<{version: number, snapshot: object, revision_reason: string|null,
 *   changed_by: number|null, changed_by_name: string|null, created_at: Date}>} p.versionRows
 * @returns {Array<object>} newest version first
 */
function buildVersionHistory({ currentVersion, currentData, createdBy, createdAt, versionRows }) {
  const byVersion = new Map(versionRows.map((r) => [r.version, r]));
  const history = [];

  for (let k = currentVersion; k >= 1; k -= 1) {
    const data = k === currentVersion ? currentData : byVersion.get(k)?.snapshot;
    if (!data) continue; // version saved before history tracking existed

    const replacedPrevious = byVersion.get(k - 1);
    history.push({
      version: k,
      is_current: k === currentVersion,
      revision_reason: replacedPrevious ? replacedPrevious.revision_reason : null,
      revised_by: replacedPrevious
        ? { user_id: replacedPrevious.changed_by, full_name: replacedPrevious.changed_by_name }
        : k === 1
          ? createdBy
          : null,
      revised_at: replacedPrevious ? replacedPrevious.created_at : k === 1 ? createdAt : null,
      data,
    });
  }
  return history;
}

module.exports = { buildVersionHistory };
