'use strict';

/**
 * Collects parameterized WHERE conditions.
 * `add(sql, ...values)` replaces each `?` in `sql` with the next $n placeholder.
 *
 * @example
 *   const q = conditionBuilder();
 *   q.add('a.doctor_id = ?', 5);
 *   db.query(`SELECT ... ${q.where()}`, q.params);
 */
function conditionBuilder() {
  const conditions = [];
  const params = [];
  return {
    conditions,
    params,
    add(sql, ...values) {
      let out = sql;
      for (const v of values) {
        params.push(v);
        out = out.replace('?', `$${params.length}`);
      }
      conditions.push(out);
    },
    where() {
      return conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    },
  };
}

module.exports = { conditionBuilder };
