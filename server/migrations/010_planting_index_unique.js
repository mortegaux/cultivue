'use strict';

// Enforce one row per (crop name, zone_group) in planting_index (#26).
// Existing databases may contain duplicates from before this constraint,
// so dedupe first (keep the earliest row for each pair) and then create
// the unique index.
exports.up = function (db) {
  db.exec(`
    DELETE FROM planting_index
    WHERE rowid NOT IN (
      SELECT MIN(rowid) FROM planting_index GROUP BY name, zone_group
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_planting_index_name_zone
      ON planting_index(name, zone_group);
  `);
};

exports.down = function (db) {
  db.exec('DROP INDEX IF EXISTS idx_planting_index_name_zone;');
};