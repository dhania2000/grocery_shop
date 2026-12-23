-- =====================================================================
--  004 – Uploaded photos and papers are kept in the database, in pieces, not in a folder:
--  some hosts replace the app's folder with every new version and the files went with it.
--  Only adds one table. The app also makes it by itself (lib/server/files.ts).
-- =====================================================================
CREATE TABLE IF NOT EXISTS attachment_data (
  attachment_id BIGINT UNSIGNED NOT NULL,
  part          SMALLINT UNSIGNED NOT NULL,
  data          MEDIUMTEXT CHARACTER SET ascii NOT NULL COMMENT 'base64',
  PRIMARY KEY (attachment_id, part)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
