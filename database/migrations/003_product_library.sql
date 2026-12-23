-- =====================================================================
--  003 – Product library: category > parent product > type > sellable variant.
--  `products` stays the sellable variant, so bills, stock, purchases, prices and accounts are untouched.
--  Only adds tables and empty columns; changes and deletes nothing that exists.
--  The app runs this file by itself on its first start after an update (lib/server/library.ts) and then
--  fills the shared master library from lib/server/library-seed.json. `pnpm db:migrate` works too.
-- =====================================================================

-- Parent products and their types. shop_id NULL = shared master library, seen by every shop and changed by none.
-- master_id = this shop's own wording or photo for a shared row; it never travels under its own uuid.
CREATE TABLE IF NOT EXISTS catalog_groups (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid        CHAR(36) NOT NULL,
  shop_id     BIGINT UNSIGNED NULL,
  master_id   BIGINT UNSIGNED NULL,
  parent_id   BIGINT UNSIGNED NULL,
  level       ENUM('parent','type') NOT NULL,
  category    VARCHAR(100) NOT NULL,
  name_hi     VARCHAR(150) NOT NULL,
  name_en     VARCHAR(150) NULL,
  name_roman  VARCHAR(150) NULL,
  aliases     TEXT NULL,
  description VARCHAR(500) NULL,
  image       VARCHAR(500) NULL,
  sell_mode   ENUM('loose_weight','loose_volume','packed') NOT NULL DEFAULT 'packed',
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  seed_rev    CHAR(12) NULL,
  created_by  BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cg_uuid (uuid),
  UNIQUE KEY uq_cg_own (shop_id, master_id),
  KEY idx_cg_parent (parent_id),
  KEY idx_cg_seed (seed_rev),
  CONSTRAINT fk_lib_cg_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_lib_cg_master FOREIGN KEY (master_id) REFERENCES catalog_groups(id),
  CONSTRAINT fk_lib_cg_parent FOREIGN KEY (parent_id) REFERENCES catalog_groups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Shared sellable variants. They carry no price and no stock: those belong to a shop.
CREATE TABLE IF NOT EXISTS catalog_variants (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid        CHAR(36) NOT NULL,
  group_id    BIGINT UNSIGNED NOT NULL,
  sell_mode   ENUM('loose_weight','loose_volume','packed') NOT NULL,
  net_qty     DECIMAL(14,3) NULL,
  net_unit    VARCHAR(4) NULL,
  brand       VARCHAR(100) NULL,
  attributes  TEXT NULL,
  image       VARCHAR(500) NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  seed_rev    CHAR(12) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cv_uuid (uuid),
  KEY idx_cv_group (group_id),
  CONSTRAINT fk_lib_cv_group FOREIGN KEY (group_id) REFERENCES catalog_groups(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- group_id: the type, or the parent itself when it has no types. NULL = not placed yet; it sells as before.
-- net_qty / net_unit: what is inside one packet (1000 g). attributes: quality, flavour, packaging, colour… as JSON.
ALTER TABLE products
  ADD COLUMN group_id BIGINT UNSIGNED NULL,
  ADD COLUMN master_variant_id BIGINT UNSIGNED NULL,
  ADD COLUMN net_qty DECIMAL(14,3) NULL,
  ADD COLUMN net_unit VARCHAR(4) NULL,
  ADD COLUMN attributes TEXT NULL,
  ADD KEY idx_prod_group (group_id),
  ADD CONSTRAINT fk_lib_prod_group FOREIGN KEY (group_id) REFERENCES catalog_groups(id),
  ADD CONSTRAINT fk_lib_prod_mvar FOREIGN KEY (master_variant_id) REFERENCES catalog_variants(id);

-- A shop may offer something it made to the shared library. The first shop's owner says yes or no.
CREATE TABLE IF NOT EXISTS catalog_reviews (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NOT NULL,
  group_id     BIGINT UNSIGNED NULL,
  product_id   BIGINT UNSIGNED NULL,
  status       ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  note         VARCHAR(255) NULL,
  requested_by BIGINT UNSIGNED NULL,
  decided_by   BIGINT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at   DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_cr_status (status, id),
  CONSTRAINT fk_lib_cr_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_lib_cr_group FOREIGN KEY (group_id) REFERENCES catalog_groups(id),
  CONSTRAINT fk_lib_cr_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
