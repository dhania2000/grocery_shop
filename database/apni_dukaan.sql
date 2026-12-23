-- =====================================================================
--  Apni Dukaan – Smart Shop Management System
--  Database schema for MySQL 8.0+ / MariaDB 10.6+ (Hostinger compatible)
--
--  HOW TO IMPORT ON HOSTINGER
--    1. hPanel -> Databases -> MySQL Databases -> create a database + user.
--    2. hPanel -> Databases -> phpMyAdmin -> open that database.
--    3. Import tab -> choose this file -> Go.
--  (This file does NOT run CREATE DATABASE, because shared Hostinger
--   accounts must create the database from hPanel.)
--
--  CONVENTIONS
--    * All money columns are BIGINT in PAISE  (₹1 = 100).  Never FLOAT.
--    * All stock quantities are DECIMAL(14,3) in the product's BASE unit
--      (gram / ml / piece).
--    * Timestamps are stored in UTC; display in Asia/Kolkata.
--    * Every business row carries shop_id (tenant ownership).
--    * Transactional rows carry a `uuid` so offline devices can create
--      records and sync them later without id collisions.
--    * Financial rows are never hard-deleted: they are reversed.
--      Master rows (products, customers, suppliers) use deleted_at.
--    * `version` columns are for optimistic concurrency control.
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;
SET time_zone = '+00:00';

-- =====================================================================
-- 1. ORGANISATION, SHOPS, USERS, ROLES
-- =====================================================================

CREATE TABLE organizations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name          VARCHAR(150) NOT NULL,
  owner_name    VARCHAR(150) NULL,
  mobile        VARCHAR(15)  NULL,
  status        ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shops (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  organization_id  BIGINT UNSIGNED NOT NULL,
  name             VARCHAR(150) NOT NULL,
  name_hi          VARCHAR(150) NULL,
  address          VARCHAR(300) NULL,
  village          VARCHAR(120) NULL,
  district         VARCHAR(120) NULL,
  state            VARCHAR(80)  NULL DEFAULT 'Rajasthan',
  pincode          VARCHAR(10)  NULL,
  mobile           VARCHAR(15)  NULL,
  gstin            VARCHAR(15)  NULL,
  csc_id           VARCHAR(40)  NULL,
  emitra_kiosk_code VARCHAR(40) NULL,
  timezone         VARCHAR(40)  NOT NULL DEFAULT 'Asia/Kolkata',
  status           ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_shops_org (organization_id),
  CONSTRAINT fk_shops_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  organization_id  BIGINT UNSIGNED NOT NULL,
  name             VARCHAR(150) NOT NULL,
  mobile           VARCHAR(15)  NOT NULL,
  email            VARCHAR(190) NULL,
  password_hash    VARCHAR(255) NULL COMMENT 'argon2id / bcrypt hash only',
  pin_hash         VARCHAR(255) NULL COMMENT 'hashed 4-6 digit quick PIN',
  photo_url        VARCHAR(500) NULL,
  preferred_language ENUM('hi','en') NOT NULL DEFAULT 'hi',
  ui_mode          ENUM('simple','advanced') NOT NULL DEFAULT 'simple',
  failed_login_count INT UNSIGNED NOT NULL DEFAULT 0,
  locked_until     DATETIME NULL,
  last_login_at    DATETIME NULL,
  status           ENUM('active','inactive','locked') NOT NULL DEFAULT 'active',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at       DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_mobile (organization_id, mobile),
  UNIQUE KEY uq_users_email (email),
  CONSTRAINT fk_users_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE employees (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NULL,
  name          VARCHAR(150) NOT NULL,
  mobile        VARCHAR(15)  NULL,
  designation   VARCHAR(80)  NULL,
  joining_date  DATE NULL,
  monthly_salary_paise BIGINT NOT NULL DEFAULT 0,
  status        ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at    DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_emp_shop (shop_id),
  CONSTRAINT fk_emp_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_emp_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE roles (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NULL COMMENT 'NULL = system role',
  code        VARCHAR(40)  NOT NULL,
  name        VARCHAR(80)  NOT NULL,
  name_hi     VARCHAR(80)  NULL,
  is_system   TINYINT(1)   NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_roles_code (shop_id, code),
  CONSTRAINT fk_roles_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE permissions (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(80)  NOT NULL,
  module      VARCHAR(40)  NOT NULL,
  name        VARCHAR(120) NOT NULL,
  name_hi     VARCHAR(120) NULL,
  is_sensitive TINYINT(1)  NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_perm_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_permissions (
  role_id        BIGINT UNSIGNED NOT NULL,
  permission_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE role_assignments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  shop_id     BIGINT UNSIGNED NOT NULL,
  role_id     BIGINT UNSIGNED NOT NULL,
  assigned_by BIGINT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ra (user_id, shop_id, role_id),
  CONSTRAINT fk_ra_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_ra_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_ra_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_permission_overrides (
  user_id        BIGINT UNSIGNED NOT NULL,
  shop_id        BIGINT UNSIGNED NOT NULL,
  permission_id  BIGINT UNSIGNED NOT NULL,
  effect         ENUM('allow','deny') NOT NULL,
  PRIMARY KEY (user_id, shop_id, permission_id),
  CONSTRAINT fk_upo_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_upo_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_upo_perm FOREIGN KEY (permission_id) REFERENCES permissions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE devices (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id        BIGINT UNSIGNED NOT NULL,
  user_id        BIGINT UNSIGNED NULL,
  device_uuid    CHAR(36) NOT NULL,
  label          VARCHAR(100) NULL,
  user_agent     VARCHAR(300) NULL,
  is_trusted     TINYINT(1) NOT NULL DEFAULT 0,
  last_seen_at   DATETIME NULL,
  last_sync_at   DATETIME NULL,
  revoked_at     DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_device_uuid (device_uuid),
  CONSTRAINT fk_dev_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_dev_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        BIGINT UNSIGNED NOT NULL,
  shop_id        BIGINT UNSIGNED NULL,
  device_id      BIGINT UNSIGNED NULL,
  token_hash     CHAR(64) NOT NULL COMMENT 'SHA-256 of session token',
  ip_address     VARCHAR(45) NULL,
  user_agent     VARCHAR(300) NULL,
  expires_at     DATETIME NOT NULL,
  revoked_at     DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sess_token (token_hash),
  KEY idx_sess_user (user_id),
  CONSTRAINT fk_sess_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_sess_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sess_dev  FOREIGN KEY (device_id) REFERENCES devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE shop_settings (
  shop_id        BIGINT UNSIGNED NOT NULL,
  setting_key    VARCHAR(80) NOT NULL,
  setting_value  TEXT NULL,
  updated_by     BIGINT UNSIGNED NULL,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (shop_id, setting_key),
  CONSTRAINT fk_ss_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 2. PRODUCTS & CATALOG  (no barcode columns – by design)
-- =====================================================================

CREATE TABLE product_units (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NULL COMMENT 'NULL = system unit',
  code          VARCHAR(20) NOT NULL,
  name          VARCHAR(40) NOT NULL,
  name_hi       VARCHAR(40) NOT NULL,
  unit_type     ENUM('weight','volume','count') NOT NULL,
  base_code     VARCHAR(20) NOT NULL COMMENT 'g, ml or pc',
  to_base_factor DECIMAL(14,4) NOT NULL DEFAULT 1 COMMENT '1 of this unit = N base units',
  PRIMARY KEY (id),
  UNIQUE KEY uq_unit_code (shop_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_categories (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  parent_id     BIGINT UNSIGNED NULL,
  name_hi       VARCHAR(100) NOT NULL,
  name_en       VARCHAR(100) NULL,
  icon          VARCHAR(60)  NULL,
  sort_order    INT NOT NULL DEFAULT 0,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at    DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_pc_shop (shop_id),
  CONSTRAINT fk_pc_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_pc_parent FOREIGN KEY (parent_id) REFERENCES product_categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tax_configurations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(60) NOT NULL,
  gst_rate_bp   INT NOT NULL DEFAULT 0 COMMENT 'basis points: 500 = 5%',
  cess_rate_bp  INT NOT NULL DEFAULT 0,
  is_inclusive  TINYINT(1) NOT NULL DEFAULT 1,
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tax_name (shop_id, name),
  CONSTRAINT fk_tax_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid               CHAR(36) NOT NULL,
  shop_id            BIGINT UNSIGNED NOT NULL,
  category_id        BIGINT UNSIGNED NULL,
  subcategory_id     BIGINT UNSIGNED NULL,
  name_hi            VARCHAR(150) NOT NULL,
  name_en            VARCHAR(150) NULL,
  brand              VARCHAR(100) NULL,
  description        VARCHAR(500) NULL,
  sale_unit_id       BIGINT UNSIGNED NOT NULL COMMENT 'unit the price is quoted in, e.g. kg',
  base_unit_code     VARCHAR(20) NOT NULL COMMENT 'g, ml or pc – stock is kept in this',
  sell_mode          ENUM('loose_weight','loose_volume','packed') NOT NULL DEFAULT 'packed',
  purchase_price_paise BIGINT NOT NULL DEFAULT 0 COMMENT 'per sale_unit',
  selling_price_paise  BIGINT NOT NULL DEFAULT 0 COMMENT 'per sale_unit',
  mrp_paise          BIGINT NULL,
  wholesale_price_paise BIGINT NULL,
  weighing_precision DECIMAL(10,3) NOT NULL DEFAULT 5 COMMENT 'round loose qty to N base units',
  opening_stock      DECIMAL(14,3) NOT NULL DEFAULT 0,
  min_stock          DECIMAL(14,3) NOT NULL DEFAULT 0,
  reorder_qty        DECIMAL(14,3) NOT NULL DEFAULT 0,
  tax_config_id      BIGINT UNSIGNED NULL,
  hsn_code           VARCHAR(10) NULL,
  track_expiry       TINYINT(1) NOT NULL DEFAULT 0,
  track_batch        TINYINT(1) NOT NULL DEFAULT 0,
  costing_method     ENUM('weighted_average','fifo') NOT NULL DEFAULT 'weighted_average',
  default_supplier_id BIGINT UNSIGNED NULL,
  is_favorite        TINYINT(1) NOT NULL DEFAULT 0,
  is_active          TINYINT(1) NOT NULL DEFAULT 1,
  version            INT UNSIGNED NOT NULL DEFAULT 1,
  created_by         BIGINT UNSIGNED NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at         DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prod_uuid (uuid),
  KEY idx_prod_shop_cat (shop_id, category_id),
  KEY idx_prod_fav (shop_id, is_favorite),
  FULLTEXT KEY ft_prod_name (name_hi, name_en, brand),
  CONSTRAINT fk_prod_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_prod_cat  FOREIGN KEY (category_id) REFERENCES product_categories(id),
  CONSTRAINT fk_prod_sub  FOREIGN KEY (subcategory_id) REFERENCES product_categories(id),
  CONSTRAINT fk_prod_unit FOREIGN KEY (sale_unit_id) REFERENCES product_units(id),
  CONSTRAINT fk_prod_tax  FOREIGN KEY (tax_config_id) REFERENCES tax_configurations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_aliases (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id  BIGINT UNSIGNED NOT NULL,
  alias       VARCHAR(120) NOT NULL,
  is_voice    TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_alias (product_id, alias),
  KEY idx_alias (alias),
  CONSTRAINT fk_pa_prod FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_images (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id  BIGINT UNSIGNED NOT NULL,
  url         VARCHAR(500) NOT NULL,
  is_primary  TINYINT(1) NOT NULL DEFAULT 1,
  source      ENUM('camera','upload','illustration') NOT NULL DEFAULT 'upload',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pi_prod (product_id),
  CONSTRAINT fk_pi_prod FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE unit_conversions (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id    BIGINT UNSIGNED NOT NULL COMMENT 'product-specific: 1 box = 24 pc, 1 sack = 50 kg',
  from_unit_id  BIGINT UNSIGNED NOT NULL,
  base_qty      DECIMAL(14,3) NOT NULL COMMENT 'how many base units in 1 from_unit',
  PRIMARY KEY (id),
  UNIQUE KEY uq_uc (product_id, from_unit_id),
  CONSTRAINT fk_uc_prod FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_uc_unit FOREIGN KEY (from_unit_id) REFERENCES product_units(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_prices (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id   BIGINT UNSIGNED NOT NULL,
  price_type   ENUM('retail','wholesale','customer','offer') NOT NULL,
  customer_id  BIGINT UNSIGNED NULL,
  price_paise  BIGINT NOT NULL,
  valid_from   DATETIME NULL,
  valid_to     DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_pp (product_id, price_type, customer_id),
  CONSTRAINT fk_pp_prod FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE price_history (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id       BIGINT UNSIGNED NOT NULL,
  field            ENUM('purchase','selling','mrp','wholesale') NOT NULL,
  old_price_paise  BIGINT NULL,
  new_price_paise  BIGINT NOT NULL,
  changed_by       BIGINT UNSIGNED NULL,
  reason           VARCHAR(200) NULL,
  changed_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ph_prod (product_id, changed_at),
  CONSTRAINT fk_ph_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 3. INVENTORY
-- =====================================================================

CREATE TABLE product_batches (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id      BIGINT UNSIGNED NOT NULL,
  batch_no        VARCHAR(60) NULL,
  mfg_date        DATE NULL,
  expiry_date     DATE NULL,
  qty_received    DECIMAL(14,3) NOT NULL,
  qty_remaining   DECIMAL(14,3) NOT NULL,
  unit_cost_paise BIGINT NOT NULL COMMENT 'per base unit x 1000 not used; per sale unit',
  purchase_invoice_item_id BIGINT UNSIGNED NULL,
  status          ENUM('active','expired','blocked','exhausted') NOT NULL DEFAULT 'active',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pb_expiry (product_id, expiry_date),
  CONSTRAINT fk_pb_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE inventory_balances (
  product_id          BIGINT UNSIGNED NOT NULL,
  shop_id             BIGINT UNSIGNED NOT NULL,
  qty_on_hand         DECIMAL(14,3) NOT NULL DEFAULT 0 COMMENT 'base units',
  avg_cost_paise_per_sale_unit BIGINT NOT NULL DEFAULT 0,
  version             INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (product_id),
  KEY idx_ib_shop (shop_id),
  CONSTRAINT fk_ib_prod FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_ib_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE inventory_movements (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid           CHAR(36) NOT NULL,
  shop_id        BIGINT UNSIGNED NOT NULL,
  product_id     BIGINT UNSIGNED NOT NULL,
  batch_id       BIGINT UNSIGNED NULL,
  movement_type  ENUM('opening','purchase','sale','sale_return','purchase_return',
                      'adjustment','damage','expiry','theft','own_use','transfer','stock_count') NOT NULL,
  qty_change     DECIMAL(14,3) NOT NULL COMMENT '+ in / - out, base units',
  unit_cost_paise BIGINT NULL,
  ref_type       VARCHAR(40) NULL,
  ref_id         BIGINT UNSIGNED NULL,
  note           VARCHAR(255) NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_im_uuid (uuid),
  KEY idx_im_prod (product_id, created_at),
  KEY idx_im_ref (ref_type, ref_id),
  CONSTRAINT fk_im_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_im_prod FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_im_batch FOREIGN KEY (batch_id) REFERENCES product_batches(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_counts (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NOT NULL,
  status       ENUM('draft','submitted','approved','cancelled') NOT NULL DEFAULT 'draft',
  counted_by   BIGINT UNSIGNED NULL,
  approved_by  BIGINT UNSIGNED NULL,
  note         VARCHAR(255) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  approved_at  DATETIME NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_sc_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_count_items (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  stock_count_id  BIGINT UNSIGNED NOT NULL,
  product_id      BIGINT UNSIGNED NOT NULL,
  system_qty      DECIMAL(14,3) NOT NULL,
  counted_qty     DECIMAL(14,3) NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_sci_sc FOREIGN KEY (stock_count_id) REFERENCES stock_counts(id) ON DELETE CASCADE,
  CONSTRAINT fk_sci_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_adjustments (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid          CHAR(36) NOT NULL,
  shop_id       BIGINT UNSIGNED NOT NULL,
  product_id    BIGINT UNSIGNED NOT NULL,
  reason        ENUM('damage','expiry','theft','own_use','count_difference','correction','other') NOT NULL,
  qty_change    DECIMAL(14,3) NOT NULL,
  value_paise   BIGINT NOT NULL DEFAULT 0,
  note          VARCHAR(255) NULL,
  status        ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by  BIGINT UNSIGNED NULL,
  approved_by   BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sa_uuid (uuid),
  CONSTRAINT fk_sa_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sa_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 4. CUSTOMERS, CREDIT (उधार) & MONTHLY ACCOUNTS (महीने का खाता)
-- =====================================================================

CREATE TABLE customer_account_types (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(30) NOT NULL,
  name_hi     VARCHAR(60) NOT NULL,
  name_en     VARCHAR(60) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cat_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customers (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                CHAR(36) NOT NULL,
  shop_id             BIGINT UNSIGNED NOT NULL,
  account_type_id     BIGINT UNSIGNED NOT NULL,
  name                VARCHAR(150) NOT NULL,
  name_hi             VARCHAR(150) NULL,
  nickname            VARCHAR(80)  NULL,
  photo_url           VARCHAR(500) NULL,
  mobile              VARCHAR(15)  NULL,
  address             VARCHAR(300) NULL,
  village             VARCHAR(120) NULL,
  credit_limit_paise  BIGINT NOT NULL DEFAULT 0,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0 COMMENT '+ customer owes shop',
  balance_paise       BIGINT NOT NULL DEFAULT 0 COMMENT 'cached; + = लेना बाकी, - = advance',
  preferred_language  ENUM('hi','en') NOT NULL DEFAULT 'hi',
  payment_cycle       ENUM('none','weekly','monthly','harvest','custom') NOT NULL DEFAULT 'none',
  billing_day         TINYINT UNSIGNED NULL COMMENT 'day of month for monthly accounts',
  reminder_enabled    TINYINT(1) NOT NULL DEFAULT 1,
  notes               VARCHAR(500) NULL,
  is_active           TINYINT(1) NOT NULL DEFAULT 1,
  version             INT UNSIGNED NOT NULL DEFAULT 1,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at          DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cust_uuid (uuid),
  KEY idx_cust_shop (shop_id),
  KEY idx_cust_mobile (shop_id, mobile),
  FULLTEXT KEY ft_cust_name (name, name_hi, nickname, village),
  CONSTRAINT fk_cust_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_cust_type FOREIGN KEY (account_type_id) REFERENCES customer_account_types(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customer_aliases (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id  BIGINT UNSIGNED NOT NULL,
  alias        VARCHAR(120) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ca (customer_id, alias),
  CONSTRAINT fk_ca_cust FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE communication_consent (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_id   BIGINT UNSIGNED NOT NULL,
  channel       ENUM('sms','whatsapp','voice_call') NOT NULL,
  consented     TINYINT(1) NOT NULL,
  recorded_by   BIGINT UNSIGNED NULL,
  recorded_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_cc (customer_id, channel),
  CONSTRAINT fk_cc_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only ledger: every debit (उधार) and credit (जमा) for a customer.
CREATE TABLE customer_credit_transactions (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36) NOT NULL,
  shop_id         BIGINT UNSIGNED NOT NULL,
  customer_id     BIGINT UNSIGNED NOT NULL,
  txn_type        ENUM('opening','credit_sale','quick_credit','payment','advance',
                       'sale_return','adjustment','interest','write_off','reversal') NOT NULL,
  amount_paise    BIGINT NOT NULL COMMENT '+ increases customer dues, - reduces',
  balance_after_paise BIGINT NOT NULL,
  due_date        DATE NULL,
  ref_type        VARCHAR(40) NULL,
  ref_id          BIGINT UNSIGNED NULL,
  note            VARCHAR(255) NULL,
  voice_note_url  VARCHAR(500) NULL,
  reverses_id     BIGINT UNSIGNED NULL,
  created_by      BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cct_uuid (uuid),
  KEY idx_cct_cust (customer_id, created_at),
  CONSTRAINT fk_cct_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_cct_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_cct_rev  FOREIGN KEY (reverses_id) REFERENCES customer_credit_transactions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customer_payments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36) NOT NULL,
  shop_id         BIGINT UNSIGNED NOT NULL,
  customer_id     BIGINT UNSIGNED NOT NULL,
  amount_paise    BIGINT NOT NULL,
  method          ENUM('cash','upi','bank','cheque','other') NOT NULL,
  bank_account_id BIGINT UNSIGNED NULL,
  reference_no    VARCHAR(80) NULL,
  note            VARCHAR(255) NULL,
  status          ENUM('posted','reversed') NOT NULL DEFAULT 'posted',
  received_by     BIGINT UNSIGNED NULL,
  received_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cp_uuid (uuid),
  KEY idx_cp_cust (customer_id, received_at),
  CONSTRAINT fk_cp_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_cp_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE payment_allocations (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  customer_payment_id BIGINT UNSIGNED NOT NULL,
  credit_txn_id      BIGINT UNSIGNED NOT NULL COMMENT 'the उधार entry being settled',
  amount_paise       BIGINT NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_pal_pay FOREIGN KEY (customer_payment_id) REFERENCES customer_payments(id),
  CONSTRAINT fk_pal_txn FOREIGN KEY (credit_txn_id) REFERENCES customer_credit_transactions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customer_statements (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id            BIGINT UNSIGNED NOT NULL,
  customer_id        BIGINT UNSIGNED NOT NULL,
  period_start       DATE NOT NULL,
  period_end         DATE NOT NULL,
  opening_paise      BIGINT NOT NULL,
  purchases_paise    BIGINT NOT NULL,
  payments_paise     BIGINT NOT NULL,
  adjustments_paise  BIGINT NOT NULL DEFAULT 0,
  closing_paise      BIGINT NOT NULL,
  pdf_url            VARCHAR(500) NULL,
  status             ENUM('draft','final','sent') NOT NULL DEFAULT 'draft',
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cs_period (customer_id, period_start, period_end),
  CONSTRAINT fk_cs_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_cs_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 5. SUPPLIERS & PURCHASES (माल खरीदें)
-- =====================================================================

CREATE TABLE suppliers (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid              CHAR(36) NOT NULL,
  shop_id           BIGINT UNSIGNED NOT NULL,
  name              VARCHAR(150) NOT NULL,
  contact_person    VARCHAR(120) NULL,
  mobile            VARCHAR(15)  NULL,
  address           VARCHAR(300) NULL,
  gstin             VARCHAR(15)  NULL,
  payment_terms_days INT NOT NULL DEFAULT 0,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0 COMMENT '+ shop owes supplier',
  balance_paise     BIGINT NOT NULL DEFAULT 0 COMMENT 'cached देना बाकी',
  notes             VARCHAR(500) NULL,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  version           INT UNSIGNED NOT NULL DEFAULT 1,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at        DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sup_uuid (uuid),
  KEY idx_sup_shop (shop_id),
  CONSTRAINT fk_sup_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE products
  ADD CONSTRAINT fk_prod_supplier FOREIGN KEY (default_supplier_id) REFERENCES suppliers(id);

CREATE TABLE purchase_orders (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid          CHAR(36) NOT NULL,
  shop_id       BIGINT UNSIGNED NOT NULL,
  supplier_id   BIGINT UNSIGNED NOT NULL,
  po_number     VARCHAR(30) NOT NULL,
  status        ENUM('draft','sent','partial','received','cancelled') NOT NULL DEFAULT 'draft',
  expected_date DATE NULL,
  total_paise   BIGINT NOT NULL DEFAULT 0,
  note          VARCHAR(255) NULL,
  created_by    BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_po_uuid (uuid),
  UNIQUE KEY uq_po_no (shop_id, po_number),
  CONSTRAINT fk_po_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_po_sup FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_order_items (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_order_id BIGINT UNSIGNED NOT NULL,
  product_id        BIGINT UNSIGNED NOT NULL,
  unit_id           BIGINT UNSIGNED NOT NULL,
  qty               DECIMAL(14,3) NOT NULL,
  rate_paise        BIGINT NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_poi_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_poi_prod FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_poi_unit FOREIGN KEY (unit_id) REFERENCES product_units(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_invoices (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid              CHAR(36) NOT NULL,
  shop_id           BIGINT UNSIGNED NOT NULL,
  supplier_id       BIGINT UNSIGNED NOT NULL,
  purchase_order_id BIGINT UNSIGNED NULL,
  supplier_invoice_no VARCHAR(60) NULL,
  invoice_date      DATE NOT NULL,
  due_date          DATE NULL,
  subtotal_paise    BIGINT NOT NULL DEFAULT 0,
  discount_paise    BIGINT NOT NULL DEFAULT 0,
  tax_paise         BIGINT NOT NULL DEFAULT 0,
  freight_paise     BIGINT NOT NULL DEFAULT 0,
  other_charges_paise BIGINT NOT NULL DEFAULT 0,
  round_off_paise   BIGINT NOT NULL DEFAULT 0,
  total_paise       BIGINT NOT NULL DEFAULT 0,
  paid_paise        BIGINT NOT NULL DEFAULT 0,
  status            ENUM('draft','posted','partially_paid','paid','cancelled') NOT NULL DEFAULT 'draft',
  bill_image_url    VARCHAR(500) NULL,
  ocr_text          TEXT NULL,
  note              VARCHAR(255) NULL,
  created_by        BIGINT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pi_uuid (uuid),
  UNIQUE KEY uq_pi_supplier_no (supplier_id, supplier_invoice_no),
  KEY idx_pi_date (shop_id, invoice_date),
  CONSTRAINT fk_pinv_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_pinv_sup FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  CONSTRAINT fk_pinv_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_invoice_items (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  purchase_invoice_id BIGINT UNSIGNED NOT NULL,
  product_id          BIGINT UNSIGNED NOT NULL,
  unit_id             BIGINT UNSIGNED NOT NULL COMMENT 'bought in e.g. sack',
  qty                 DECIMAL(14,3) NOT NULL,
  base_qty            DECIMAL(14,3) NOT NULL COMMENT 'converted to base units',
  rate_paise          BIGINT NOT NULL,
  discount_paise      BIGINT NOT NULL DEFAULT 0,
  tax_paise           BIGINT NOT NULL DEFAULT 0,
  landed_cost_paise   BIGINT NOT NULL DEFAULT 0 COMMENT 'line total incl. freight share',
  batch_no            VARCHAR(60) NULL,
  expiry_date         DATE NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_pii_pi FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_pii_prod FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_pii_unit FOREIGN KEY (unit_id) REFERENCES product_units(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE product_batches
  ADD CONSTRAINT fk_pb_pii FOREIGN KEY (purchase_invoice_item_id) REFERENCES purchase_invoice_items(id);

CREATE TABLE purchase_receipts (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id             BIGINT UNSIGNED NOT NULL,
  purchase_order_id   BIGINT UNSIGNED NULL,
  purchase_invoice_id BIGINT UNSIGNED NULL,
  received_by         BIGINT UNSIGNED NULL,
  received_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  note                VARCHAR(255) NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_pr_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_pr_po FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id),
  CONSTRAINT fk_pr_pi FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_returns (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                CHAR(36) NOT NULL,
  shop_id             BIGINT UNSIGNED NOT NULL,
  supplier_id         BIGINT UNSIGNED NOT NULL,
  purchase_invoice_id BIGINT UNSIGNED NULL,
  product_id          BIGINT UNSIGNED NOT NULL,
  base_qty            DECIMAL(14,3) NOT NULL,
  amount_paise        BIGINT NOT NULL,
  reason              VARCHAR(255) NULL,
  created_by          BIGINT UNSIGNED NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_pret_uuid (uuid),
  CONSTRAINT fk_pret_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_pret_sup FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  CONSTRAINT fk_pret_pi FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id),
  CONSTRAINT fk_pret_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE supplier_payments (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                CHAR(36) NOT NULL,
  shop_id             BIGINT UNSIGNED NOT NULL,
  supplier_id         BIGINT UNSIGNED NOT NULL,
  purchase_invoice_id BIGINT UNSIGNED NULL,
  amount_paise        BIGINT NOT NULL,
  method              ENUM('cash','upi','bank','cheque','other') NOT NULL,
  bank_account_id     BIGINT UNSIGNED NULL,
  reference_no        VARCHAR(80) NULL,
  status              ENUM('posted','reversed') NOT NULL DEFAULT 'posted',
  paid_by             BIGINT UNSIGNED NULL,
  paid_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sp_uuid (uuid),
  KEY idx_sp_sup (supplier_id, paid_at),
  CONSTRAINT fk_sp_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sp_sup FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
  CONSTRAINT fk_sp_pi FOREIGN KEY (purchase_invoice_id) REFERENCES purchase_invoices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 6. SALES / POS (सामान बेचना)
-- =====================================================================

CREATE TABLE sales (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  shop_id          BIGINT UNSIGNED NOT NULL,
  invoice_no       VARCHAR(30) NOT NULL,
  customer_id      BIGINT UNSIGNED NULL COMMENT 'NULL = walk-in',
  device_id        BIGINT UNSIGNED NULL,
  cash_session_id  BIGINT UNSIGNED NULL,
  sale_type        ENUM('retail','gst_invoice','misc') NOT NULL DEFAULT 'retail',
  subtotal_paise   BIGINT NOT NULL,
  item_discount_paise BIGINT NOT NULL DEFAULT 0,
  bill_discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise        BIGINT NOT NULL DEFAULT 0,
  round_off_paise  BIGINT NOT NULL DEFAULT 0,
  total_paise      BIGINT NOT NULL,
  paid_paise       BIGINT NOT NULL DEFAULT 0,
  credit_paise     BIGINT NOT NULL DEFAULT 0,
  cost_paise       BIGINT NOT NULL DEFAULT 0 COMMENT 'COGS snapshot',
  has_unverified_cost TINYINT(1) NOT NULL DEFAULT 0,
  cash_received_paise BIGINT NULL,
  change_returned_paise BIGINT NULL,
  status           ENUM('completed','partially_returned','returned','voided') NOT NULL DEFAULT 'completed',
  note             VARCHAR(255) NULL,
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  synced_at        DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sale_uuid (uuid),
  UNIQUE KEY uq_sale_invoice (shop_id, invoice_no),
  KEY idx_sale_date (shop_id, created_at),
  KEY idx_sale_cust (customer_id),
  CONSTRAINT fk_sale_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sale_cust FOREIGN KEY (customer_id) REFERENCES customers(id),
  CONSTRAINT fk_sale_dev FOREIGN KEY (device_id) REFERENCES devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_items (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sale_id            BIGINT UNSIGNED NOT NULL,
  product_id         BIGINT UNSIGNED NULL COMMENT 'NULL for miscellaneous item',
  item_name          VARCHAR(150) NOT NULL COMMENT 'snapshot',
  qty_base           DECIMAL(14,3) NOT NULL,
  qty_display        VARCHAR(40) NOT NULL COMMENT 'e.g. "250 ग्राम"',
  sold_by_amount     TINYINT(1) NOT NULL DEFAULT 0 COMMENT '₹20 ki cheeni',
  unit_price_paise   BIGINT NOT NULL COMMENT 'per sale unit',
  discount_paise     BIGINT NOT NULL DEFAULT 0,
  tax_rate_bp        INT NOT NULL DEFAULT 0,
  tax_paise          BIGINT NOT NULL DEFAULT 0,
  line_total_paise   BIGINT NOT NULL,
  unit_cost_paise    BIGINT NULL COMMENT 'NULL = cost unknown / profit unverified',
  line_cost_paise    BIGINT NULL,
  is_free            TINYINT(1) NOT NULL DEFAULT 0,
  price_overridden   TINYINT(1) NOT NULL DEFAULT 0,
  returned_qty_base  DECIMAL(14,3) NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_si_sale (sale_id),
  KEY idx_si_prod (product_id),
  CONSTRAINT fk_si_sale FOREIGN KEY (sale_id) REFERENCES sales(id),
  CONSTRAINT fk_si_prod FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_payments (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sale_id          BIGINT UNSIGNED NOT NULL,
  method           ENUM('cash','upi','bank','credit','advance','other') NOT NULL,
  amount_paise     BIGINT NOT NULL,
  bank_account_id  BIGINT UNSIGNED NULL,
  reference_no     VARCHAR(80) NULL,
  PRIMARY KEY (id),
  KEY idx_spay_sale (sale_id),
  CONSTRAINT fk_spay_sale FOREIGN KEY (sale_id) REFERENCES sales(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sales_returns (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid           CHAR(36) NOT NULL,
  shop_id        BIGINT UNSIGNED NOT NULL,
  sale_id        BIGINT UNSIGNED NOT NULL,
  return_no      VARCHAR(30) NOT NULL,
  total_paise    BIGINT NOT NULL,
  refund_method  ENUM('cash','upi','bank','credit_note','adjust_khata','exchange') NOT NULL,
  reason         VARCHAR(255) NULL,
  approved_by    BIGINT UNSIGNED NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sr_uuid (uuid),
  UNIQUE KEY uq_sr_no (shop_id, return_no),
  CONSTRAINT fk_sr_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sr_sale FOREIGN KEY (sale_id) REFERENCES sales(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sales_return_items (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sales_return_id  BIGINT UNSIGNED NOT NULL,
  sale_item_id     BIGINT UNSIGNED NOT NULL,
  qty_base         DECIMAL(14,3) NOT NULL,
  amount_paise     BIGINT NOT NULL,
  restock          TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_sri_sr FOREIGN KEY (sales_return_id) REFERENCES sales_returns(id),
  CONSTRAINT fk_sri_si FOREIGN KEY (sale_item_id) REFERENCES sale_items(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE refunds (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  shop_id          BIGINT UNSIGNED NOT NULL,
  sales_return_id  BIGINT UNSIGNED NULL,
  service_request_id BIGINT UNSIGNED NULL,
  amount_paise     BIGINT NOT NULL,
  method           ENUM('cash','upi','bank','adjust_khata') NOT NULL,
  reference_no     VARCHAR(80) NULL,
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ref_uuid (uuid),
  CONSTRAINT fk_ref_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_ref_sr FOREIGN KEY (sales_return_id) REFERENCES sales_returns(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE held_carts (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid          CHAR(36) NOT NULL,
  shop_id       BIGINT UNSIGNED NOT NULL,
  label         VARCHAR(80) NULL,
  customer_id   BIGINT UNSIGNED NULL,
  cart_json     JSON NOT NULL,
  created_by    BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resumed_at    DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hc_uuid (uuid),
  CONSTRAINT fk_hc_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_hc_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE invoice_sequences (
  shop_id      BIGINT UNSIGNED NOT NULL,
  doc_type     VARCHAR(20) NOT NULL COMMENT 'sale, return, po, service',
  fiscal_year  VARCHAR(9)  NOT NULL COMMENT '2026-27',
  prefix       VARCHAR(10) NOT NULL,
  next_number  INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (shop_id, doc_type, fiscal_year),
  CONSTRAINT fk_seq_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 7. CSC / E-MITRA SERVICES & JOB CARDS (ऑनलाइन काम)
-- =====================================================================

CREATE TABLE service_categories (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id    BIGINT UNSIGNED NOT NULL,
  name_hi    VARCHAR(100) NOT NULL,
  name_en    VARCHAR(100) NULL,
  portal     ENUM('emitra','csc','other') NOT NULL DEFAULT 'other',
  sort_order INT NOT NULL DEFAULT 0,
  is_active  TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_svc_cat_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE service_catalog (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id                BIGINT UNSIGNED NOT NULL,
  category_id            BIGINT UNSIGNED NOT NULL,
  name_hi                VARCHAR(150) NOT NULL,
  name_en                VARCHAR(150) NULL,
  required_documents     TEXT NULL,
  typical_days           INT NULL,
  requires_followup      TINYINT(1) NOT NULL DEFAULT 0,
  is_active              TINYINT(1) NOT NULL DEFAULT 1,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_svc_shop (shop_id, category_id),
  CONSTRAINT fk_svc_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_svc_cat FOREIGN KEY (category_id) REFERENCES service_categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE service_pricing (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  service_id             BIGINT UNSIGNED NOT NULL,
  govt_fee_paise         BIGINT NOT NULL DEFAULT 0 COMMENT 'pass-through, not income',
  portal_charge_paise    BIGINT NOT NULL DEFAULT 0,
  service_charge_paise   BIGINT NOT NULL DEFAULT 0 COMMENT 'shop income',
  print_charge_paise     BIGINT NOT NULL DEFAULT 0,
  expected_commission_paise BIGINT NOT NULL DEFAULT 0,
  valid_from             DATE NOT NULL,
  valid_to               DATE NULL,
  PRIMARY KEY (id),
  KEY idx_spr (service_id, valid_from),
  CONSTRAINT fk_spr_svc FOREIGN KEY (service_id) REFERENCES service_catalog(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE service_requests (
  id                    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                  CHAR(36) NOT NULL,
  shop_id               BIGINT UNSIGNED NOT NULL,
  job_no                VARCHAR(30) NOT NULL,
  service_id            BIGINT UNSIGNED NOT NULL,
  customer_id           BIGINT UNSIGNED NULL,
  applicant_name        VARCHAR(150) NOT NULL,
  applicant_mobile      VARCHAR(15) NULL,
  application_no        VARCHAR(80) NULL COMMENT 'portal reference',
  govt_fee_paise        BIGINT NOT NULL DEFAULT 0,
  portal_charge_paise   BIGINT NOT NULL DEFAULT 0,
  service_charge_paise  BIGINT NOT NULL DEFAULT 0,
  other_charge_paise    BIGINT NOT NULL DEFAULT 0,
  total_paise           BIGINT NOT NULL DEFAULT 0,
  paid_paise            BIGINT NOT NULL DEFAULT 0,
  status                ENUM('received','documents_pending','in_progress','submitted','under_review',
                             'objection','approved','rejected','ready','delivered','cancelled') NOT NULL DEFAULT 'received',
  priority              ENUM('normal','urgent') NOT NULL DEFAULT 'normal',
  followup_date         DATE NULL,
  expected_date         DATE NULL,
  assigned_to           BIGINT UNSIGNED NULL,
  note                  VARCHAR(500) NULL,
  version               INT UNSIGNED NOT NULL DEFAULT 1,
  created_by            BIGINT UNSIGNED NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sreq_uuid (uuid),
  UNIQUE KEY uq_sreq_job (shop_id, job_no),
  KEY idx_sreq_status (shop_id, status, followup_date),
  CONSTRAINT fk_sreq_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_sreq_svc FOREIGN KEY (service_id) REFERENCES service_catalog(id),
  CONSTRAINT fk_sreq_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE refunds
  ADD CONSTRAINT fk_ref_sreq FOREIGN KEY (service_request_id) REFERENCES service_requests(id);

CREATE TABLE service_status_history (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  service_request_id BIGINT UNSIGNED NOT NULL,
  from_status        VARCHAR(30) NULL,
  to_status          VARCHAR(30) NOT NULL,
  note               VARCHAR(255) NULL,
  changed_by         BIGINT UNSIGNED NULL,
  changed_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ssh (service_request_id, changed_at),
  CONSTRAINT fk_ssh_sreq FOREIGN KEY (service_request_id) REFERENCES service_requests(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attachments (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id         BIGINT UNSIGNED NOT NULL,
  storage_key     VARCHAR(500) NOT NULL COMMENT 'private storage path, never public URL',
  original_name   VARCHAR(255) NULL,
  mime_type       VARCHAR(100) NOT NULL,
  size_bytes      BIGINT UNSIGNED NOT NULL,
  sha256          CHAR(64) NULL,
  is_sensitive    TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Aadhaar etc.',
  retention_until DATE NULL,
  uploaded_by     BIGINT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at      DATETIME NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_att_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE service_request_documents (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  service_request_id BIGINT UNSIGNED NOT NULL,
  attachment_id      BIGINT UNSIGNED NULL,
  document_type      VARCHAR(80) NOT NULL COMMENT 'आधार, जन आधार, फोटो ...',
  status             ENUM('pending','received','verified','returned') NOT NULL DEFAULT 'pending',
  PRIMARY KEY (id),
  CONSTRAINT fk_srd_sreq FOREIGN KEY (service_request_id) REFERENCES service_requests(id),
  CONSTRAINT fk_srd_att FOREIGN KEY (attachment_id) REFERENCES attachments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 8. BANKING / AEPS, WALLETS, SETTLEMENTS, COMMISSIONS
-- =====================================================================

CREATE TABLE banking_providers (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(100) NOT NULL,
  provider_type ENUM('aeps','dmt','micro_atm','bill_pay','recharge','csc_wallet','emitra_wallet','other') NOT NULL,
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_bp_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE wallet_accounts (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id          BIGINT UNSIGNED NOT NULL,
  provider_id      BIGINT UNSIGNED NULL,
  name             VARCHAR(100) NOT NULL,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  balance_paise    BIGINT NOT NULL DEFAULT 0,
  low_balance_alert_paise BIGINT NOT NULL DEFAULT 0,
  is_active        TINYINT(1) NOT NULL DEFAULT 1,
  version          INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_wa_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_wa_prov FOREIGN KEY (provider_id) REFERENCES banking_providers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bank_accounts (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id           BIGINT UNSIGNED NOT NULL,
  bank_name         VARCHAR(100) NOT NULL,
  account_label     VARCHAR(100) NOT NULL,
  account_last4     CHAR(4) NULL COMMENT 'never store full account number in plain text',
  ifsc              VARCHAR(11) NULL,
  upi_id            VARCHAR(100) NULL,
  account_kind      ENUM('savings','current','upi_only','overdraft') NOT NULL DEFAULT 'current',
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  balance_paise     BIGINT NOT NULL DEFAULT 0,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  version           INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_ba_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE customer_payments ADD CONSTRAINT fk_cp_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id);
ALTER TABLE supplier_payments ADD CONSTRAINT fk_sp_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id);
ALTER TABLE sale_payments     ADD CONSTRAINT fk_spay_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id);

CREATE TABLE banking_transactions (
  id                   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                 CHAR(36) NOT NULL,
  shop_id              BIGINT UNSIGNED NOT NULL,
  provider_id          BIGINT UNSIGNED NOT NULL,
  wallet_account_id    BIGINT UNSIGNED NULL,
  txn_type             ENUM('aeps_withdrawal','aeps_balance','aeps_statement','aeps_deposit',
                            'money_transfer','micro_atm','bill_payment','recharge','other') NOT NULL,
  customer_id          BIGINT UNSIGNED NULL,
  customer_name        VARCHAR(150) NULL,
  customer_mobile      VARCHAR(15) NULL,
  aadhaar_last4        CHAR(4) NULL COMMENT 'masked only – never full Aadhaar',
  bank_name            VARCHAR(100) NULL,
  amount_paise         BIGINT NOT NULL DEFAULT 0 COMMENT 'customer money – NOT income',
  customer_charge_paise BIGINT NOT NULL DEFAULT 0 COMMENT 'cash fee taken from customer',
  expected_commission_paise BIGINT NOT NULL DEFAULT 0,
  cash_paid_paise      BIGINT NOT NULL DEFAULT 0,
  provider_ref_no      VARCHAR(80) NULL,
  rrn                  VARCHAR(40) NULL,
  status               ENUM('initiated','success','failed','pending','reversed','disputed') NOT NULL DEFAULT 'initiated',
  settlement_status    ENUM('unsettled','partially_settled','settled') NOT NULL DEFAULT 'unsettled',
  dispute_note         VARCHAR(500) NULL,
  cash_session_id      BIGINT UNSIGNED NULL,
  created_by           BIGINT UNSIGNED NULL,
  created_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bt_uuid (uuid),
  UNIQUE KEY uq_bt_ref (provider_id, provider_ref_no),
  KEY idx_bt_status (shop_id, status, settlement_status),
  KEY idx_bt_date (shop_id, created_at),
  CONSTRAINT fk_bt_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_bt_prov FOREIGN KEY (provider_id) REFERENCES banking_providers(id),
  CONSTRAINT fk_bt_wallet FOREIGN KEY (wallet_account_id) REFERENCES wallet_accounts(id),
  CONSTRAINT fk_bt_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE wallet_transactions (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid               CHAR(36) NOT NULL,
  wallet_account_id  BIGINT UNSIGNED NOT NULL,
  txn_type           ENUM('topup','service_debit','commission_credit','settlement_out','refund','adjustment') NOT NULL,
  amount_paise       BIGINT NOT NULL COMMENT '+ in / - out',
  balance_after_paise BIGINT NOT NULL,
  ref_type           VARCHAR(40) NULL,
  ref_id             BIGINT UNSIGNED NULL,
  note               VARCHAR(255) NULL,
  created_by         BIGINT UNSIGNED NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wt_uuid (uuid),
  KEY idx_wt_wallet (wallet_account_id, created_at),
  CONSTRAINT fk_wt_wallet FOREIGN KEY (wallet_account_id) REFERENCES wallet_accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE provider_settlements (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  shop_id          BIGINT UNSIGNED NOT NULL,
  provider_id      BIGINT UNSIGNED NOT NULL,
  bank_account_id  BIGINT UNSIGNED NULL,
  settlement_date  DATE NOT NULL,
  amount_paise     BIGINT NOT NULL,
  charges_paise    BIGINT NOT NULL DEFAULT 0,
  tds_paise        BIGINT NOT NULL DEFAULT 0,
  reference_no     VARCHAR(80) NULL,
  status           ENUM('expected','received','partial','mismatch') NOT NULL DEFAULT 'received',
  note             VARCHAR(255) NULL,
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ps_uuid (uuid),
  CONSTRAINT fk_ps_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_ps_prov FOREIGN KEY (provider_id) REFERENCES banking_providers(id),
  CONSTRAINT fk_ps_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE settlement_allocations (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  provider_settlement_id BIGINT UNSIGNED NOT NULL,
  banking_transaction_id BIGINT UNSIGNED NOT NULL,
  amount_paise           BIGINT NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sal (provider_settlement_id, banking_transaction_id),
  CONSTRAINT fk_sal_ps FOREIGN KEY (provider_settlement_id) REFERENCES provider_settlements(id),
  CONSTRAINT fk_sal_bt FOREIGN KEY (banking_transaction_id) REFERENCES banking_transactions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE commission_records (
  id                     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                   CHAR(36) NOT NULL,
  shop_id                BIGINT UNSIGNED NOT NULL,
  provider_id            BIGINT UNSIGNED NULL,
  source_type            ENUM('banking','service','recharge','other') NOT NULL,
  source_id              BIGINT UNSIGNED NULL,
  expected_paise         BIGINT NOT NULL DEFAULT 0,
  received_paise         BIGINT NOT NULL DEFAULT 0,
  tds_paise              BIGINT NOT NULL DEFAULT 0,
  status                 ENUM('expected','received','partial','short','cancelled') NOT NULL DEFAULT 'expected',
  received_at            DATETIME NULL,
  provider_settlement_id BIGINT UNSIGNED NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_com_uuid (uuid),
  KEY idx_com_status (shop_id, status),
  CONSTRAINT fk_com_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_com_prov FOREIGN KEY (provider_id) REFERENCES banking_providers(id),
  CONSTRAINT fk_com_ps FOREIGN KEY (provider_settlement_id) REFERENCES provider_settlements(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE bank_transactions (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  bank_account_id  BIGINT UNSIGNED NOT NULL,
  txn_date         DATE NOT NULL,
  txn_type         ENUM('upi_in','upi_out','deposit','withdrawal','transfer_in','transfer_out',
                        'settlement_in','charges','interest','other') NOT NULL,
  amount_paise     BIGINT NOT NULL COMMENT '+ in / - out',
  balance_after_paise BIGINT NULL,
  reference_no     VARCHAR(80) NULL,
  ref_type         VARCHAR(40) NULL,
  ref_id           BIGINT UNSIGNED NULL,
  is_reconciled    TINYINT(1) NOT NULL DEFAULT 0,
  note             VARCHAR(255) NULL,
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_btx_uuid (uuid),
  KEY idx_btx_acc (bank_account_id, txn_date),
  CONSTRAINT fk_btx_acc FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 9. CASH REGISTER (गल्ले का हिसाब)
-- =====================================================================

CREATE TABLE cash_registers (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id    BIGINT UNSIGNED NOT NULL,
  name       VARCHAR(60) NOT NULL DEFAULT 'मुख्य गल्ला',
  is_active  TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_cr_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE cash_sessions (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid                CHAR(36) NOT NULL,
  cash_register_id    BIGINT UNSIGNED NOT NULL,
  business_date       DATE NOT NULL,
  opening_paise       BIGINT NOT NULL,
  expected_close_paise BIGINT NULL,
  counted_close_paise BIGINT NULL,
  difference_paise    BIGINT NULL,
  difference_reason   VARCHAR(255) NULL,
  denomination_json   JSON NULL COMMENT '{"500":3,"200":5,...}',
  status              ENUM('open','closed','approved') NOT NULL DEFAULT 'open',
  opened_by           BIGINT UNSIGNED NULL,
  closed_by           BIGINT UNSIGNED NULL,
  approved_by         BIGINT UNSIGNED NULL,
  opened_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at           DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cs_uuid (uuid),
  UNIQUE KEY uq_cs_day (cash_register_id, business_date),
  CONSTRAINT fk_csess_cr FOREIGN KEY (cash_register_id) REFERENCES cash_registers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE sales ADD CONSTRAINT fk_sale_csess FOREIGN KEY (cash_session_id) REFERENCES cash_sessions(id);
ALTER TABLE banking_transactions ADD CONSTRAINT fk_bt_csess FOREIGN KEY (cash_session_id) REFERENCES cash_sessions(id);

CREATE TABLE cash_movements (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  cash_session_id  BIGINT UNSIGNED NOT NULL,
  direction        ENUM('in','out') NOT NULL,
  category         ENUM('sale','credit_collection','service_fee','aeps_payout','aeps_charge',
                        'expense','supplier_payment','refund','owner_withdrawal','owner_deposit',
                        'bank_deposit','bank_withdrawal','adjustment','other') NOT NULL,
  amount_paise     BIGINT NOT NULL,
  ref_type         VARCHAR(40) NULL,
  ref_id           BIGINT UNSIGNED NULL,
  note             VARCHAR(255) NULL,
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cm_uuid (uuid),
  KEY idx_cm_sess (cash_session_id),
  CONSTRAINT fk_cm_sess FOREIGN KEY (cash_session_id) REFERENCES cash_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE cash_reconciliation (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  cash_session_id   BIGINT UNSIGNED NOT NULL,
  expected_paise    BIGINT NOT NULL,
  counted_paise     BIGINT NOT NULL,
  difference_paise  BIGINT NOT NULL,
  resolution        ENUM('accepted','shortage_expense','excess_income','investigating') NOT NULL,
  note              VARCHAR(255) NULL,
  resolved_by       BIGINT UNSIGNED NULL,
  resolved_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_crec_sess FOREIGN KEY (cash_session_id) REFERENCES cash_sessions(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 10. EXPENSES (खर्च)
-- =====================================================================

CREATE TABLE expense_categories (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  name_hi     VARCHAR(100) NOT NULL,
  name_en     VARCHAR(100) NULL,
  business_segment ENUM('grocery','services','banking','common') NOT NULL DEFAULT 'common',
  is_personal TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'owner personal – excluded from P&L',
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  CONSTRAINT fk_ec_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE expenses (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid             CHAR(36) NOT NULL,
  shop_id          BIGINT UNSIGNED NOT NULL,
  category_id      BIGINT UNSIGNED NOT NULL,
  amount_paise     BIGINT NOT NULL,
  method           ENUM('cash','upi','bank','other') NOT NULL DEFAULT 'cash',
  bank_account_id  BIGINT UNSIGNED NULL,
  expense_date     DATE NOT NULL,
  is_recurring     TINYINT(1) NOT NULL DEFAULT 0,
  recurrence       ENUM('none','monthly','yearly') NOT NULL DEFAULT 'none',
  receipt_attachment_id BIGINT UNSIGNED NULL,
  note             VARCHAR(255) NULL,
  status           ENUM('posted','reversed') NOT NULL DEFAULT 'posted',
  created_by       BIGINT UNSIGNED NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exp_uuid (uuid),
  KEY idx_exp_date (shop_id, expense_date),
  CONSTRAINT fk_exp_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_exp_cat FOREIGN KEY (category_id) REFERENCES expense_categories(id),
  CONSTRAINT fk_exp_bank FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id),
  CONSTRAINT fk_exp_att FOREIGN KEY (receipt_attachment_id) REFERENCES attachments(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 11. DOUBLE-ENTRY ACCOUNTING ENGINE
-- =====================================================================

CREATE TABLE financial_accounts (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NOT NULL,
  code         VARCHAR(20) NOT NULL,
  name_en      VARCHAR(120) NOT NULL,
  name_hi      VARCHAR(120) NOT NULL,
  account_type ENUM('asset','liability','equity','income','expense') NOT NULL,
  parent_id    BIGINT UNSIGNED NULL,
  is_system    TINYINT(1) NOT NULL DEFAULT 0,
  is_active    TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fa_code (shop_id, code),
  CONSTRAINT fk_fa_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_fa_parent FOREIGN KEY (parent_id) REFERENCES financial_accounts(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE accounting_periods (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id     BIGINT UNSIGNED NOT NULL,
  period_start DATE NOT NULL,
  period_end   DATE NOT NULL,
  status      ENUM('open','closed','locked') NOT NULL DEFAULT 'open',
  closed_by   BIGINT UNSIGNED NULL,
  closed_at   DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ap (shop_id, period_start),
  CONSTRAINT fk_ap_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE journal_entries (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid            CHAR(36) NOT NULL,
  shop_id         BIGINT UNSIGNED NOT NULL,
  entry_date      DATE NOT NULL,
  source_type     VARCHAR(40) NOT NULL COMMENT 'sale, purchase, expense, aeps, ...',
  source_id       BIGINT UNSIGNED NULL,
  narration       VARCHAR(255) NULL,
  reverses_id     BIGINT UNSIGNED NULL,
  posted_by       BIGINT UNSIGNED NULL,
  posted_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_je_uuid (uuid),
  KEY idx_je_source (source_type, source_id),
  KEY idx_je_date (shop_id, entry_date),
  CONSTRAINT fk_je_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_je_rev FOREIGN KEY (reverses_id) REFERENCES journal_entries(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Rule enforced in app/service layer inside a DB transaction:
--   SUM(debit_paise) = SUM(credit_paise) per journal_entry_id.
CREATE TABLE journal_lines (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  journal_entry_id  BIGINT UNSIGNED NOT NULL,
  account_id        BIGINT UNSIGNED NOT NULL,
  debit_paise       BIGINT NOT NULL DEFAULT 0,
  credit_paise      BIGINT NOT NULL DEFAULT 0,
  party_type        ENUM('customer','supplier','provider','employee') NULL,
  party_id          BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_jl_acc (account_id),
  KEY idx_jl_party (party_type, party_id),
  CONSTRAINT fk_jl_je FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id),
  CONSTRAINT fk_jl_acc FOREIGN KEY (account_id) REFERENCES financial_accounts(id),
  CONSTRAINT chk_jl_one_side CHECK ((debit_paise = 0) <> (credit_paise = 0)),
  CONSTRAINT chk_jl_positive CHECK (debit_paise >= 0 AND credit_paise >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE tax_transaction_details (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id         BIGINT UNSIGNED NOT NULL,
  source_type     ENUM('sale','purchase','sales_return','purchase_return') NOT NULL,
  source_id       BIGINT UNSIGNED NOT NULL,
  hsn_code        VARCHAR(10) NULL,
  taxable_paise   BIGINT NOT NULL,
  cgst_paise      BIGINT NOT NULL DEFAULT 0,
  sgst_paise      BIGINT NOT NULL DEFAULT 0,
  igst_paise      BIGINT NOT NULL DEFAULT 0,
  cess_paise      BIGINT NOT NULL DEFAULT 0,
  rate_bp         INT NOT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ttd (shop_id, source_type, source_id),
  CONSTRAINT fk_ttd_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 12. NOTIFICATIONS, MESSAGES
-- =====================================================================

CREATE TABLE notifications (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NULL,
  kind         ENUM('low_stock','expiry','credit_due','supplier_due','service_followup',
                    'settlement_pending','wallet_low','cash_difference','backup','system') NOT NULL,
  title_hi     VARCHAR(200) NOT NULL,
  body_hi      VARCHAR(500) NULL,
  ref_type     VARCHAR(40) NULL,
  ref_id       BIGINT UNSIGNED NULL,
  is_read      TINYINT(1) NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notif (shop_id, user_id, is_read),
  CONSTRAINT fk_notif_shop FOREIGN KEY (shop_id) REFERENCES shops(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_history (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NOT NULL,
  customer_id   BIGINT UNSIGNED NULL,
  channel       ENUM('sms','whatsapp','voice_call') NOT NULL,
  template_code VARCHAR(60) NULL,
  to_mobile     VARCHAR(15) NOT NULL,
  body          TEXT NOT NULL,
  status        ENUM('queued','sent','delivered','failed') NOT NULL DEFAULT 'queued',
  provider_msg_id VARCHAR(100) NULL,
  sent_by       BIGINT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mh_cust (customer_id, created_at),
  CONSTRAINT fk_mh_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_mh_cust FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- 13. AUDIT, SYNC, IDEMPOTENCY, JOBS, BACKUPS
-- =====================================================================

CREATE TABLE audit_logs (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id      BIGINT UNSIGNED NULL,
  user_id      BIGINT UNSIGNED NULL,
  device_id    BIGINT UNSIGNED NULL,
  action       VARCHAR(60) NOT NULL COMMENT 'price_override, sale_void, login_failed ...',
  entity_type  VARCHAR(40) NOT NULL,
  entity_id    BIGINT UNSIGNED NULL,
  old_values   JSON NULL,
  new_values   JSON NULL,
  reason       VARCHAR(255) NULL,
  ip_address   VARCHAR(45) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_shop_date (shop_id, created_at),
  KEY idx_audit_user (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE offline_sync_records (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id        BIGINT UNSIGNED NOT NULL,
  device_id      BIGINT UNSIGNED NOT NULL,
  entity_type    VARCHAR(40) NOT NULL,
  entity_uuid    CHAR(36) NOT NULL,
  operation      ENUM('create','update','reverse') NOT NULL,
  payload        JSON NOT NULL,
  client_created_at DATETIME NOT NULL,
  status         ENUM('received','applied','conflict','rejected') NOT NULL DEFAULT 'received',
  conflict_note  VARCHAR(500) NULL,
  applied_at     DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_osr (device_id, entity_type, entity_uuid, operation),
  KEY idx_osr_status (shop_id, status),
  CONSTRAINT fk_osr_shop FOREIGN KEY (shop_id) REFERENCES shops(id),
  CONSTRAINT fk_osr_dev FOREIGN KEY (device_id) REFERENCES devices(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE idempotency_records (
  idem_key       VARCHAR(80) NOT NULL,
  shop_id        BIGINT UNSIGNED NOT NULL,
  user_id        BIGINT UNSIGNED NULL,
  request_hash   CHAR(64) NOT NULL,
  response_code  SMALLINT NULL,
  response_body  JSON NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at     DATETIME NOT NULL,
  PRIMARY KEY (shop_id, idem_key),
  KEY idx_idem_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE background_jobs (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NULL,
  job_type      VARCHAR(60) NOT NULL,
  payload       JSON NULL,
  status        ENUM('queued','running','done','failed') NOT NULL DEFAULT 'queued',
  attempts      INT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts  INT UNSIGNED NOT NULL DEFAULT 5,
  run_after     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error    TEXT NULL,
  locked_at     DATETIME NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_jobs_ready (status, run_after)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE backup_metadata (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id       BIGINT UNSIGNED NULL,
  backup_type   ENUM('full','incremental','export') NOT NULL,
  storage_key   VARCHAR(500) NOT NULL,
  size_bytes    BIGINT UNSIGNED NULL,
  sha256        CHAR(64) NULL,
  is_encrypted  TINYINT(1) NOT NULL DEFAULT 1,
  status        ENUM('running','completed','failed','verified') NOT NULL DEFAULT 'running',
  started_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at   DATETIME NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- =====================================================================
-- 14. HANDY REPORTING VIEWS
-- =====================================================================

CREATE OR REPLACE VIEW v_low_stock AS
SELECT p.shop_id, p.id AS product_id, p.name_hi, ib.qty_on_hand, p.min_stock, p.base_unit_code
FROM products p
JOIN inventory_balances ib ON ib.product_id = p.id
WHERE p.deleted_at IS NULL AND p.is_active = 1 AND ib.qty_on_hand <= p.min_stock;

CREATE OR REPLACE VIEW v_daily_sales AS
SELECT shop_id,
       DATE(CONVERT_TZ(created_at, '+00:00', '+05:30')) AS business_date,
       COUNT(*)                     AS bills,
       SUM(total_paise)             AS sales_paise,
       SUM(cost_paise)              AS cost_paise,
       SUM(total_paise - cost_paise) AS gross_profit_paise,
       SUM(credit_paise)            AS credit_paise
FROM sales
WHERE status <> 'voided'
GROUP BY shop_id, business_date;

CREATE OR REPLACE VIEW v_customer_dues AS
SELECT c.shop_id, c.id AS customer_id, c.name, c.name_hi, c.mobile, c.village,
       c.balance_paise, c.credit_limit_paise
FROM customers c
WHERE c.deleted_at IS NULL AND c.balance_paise > 0;

CREATE OR REPLACE VIEW v_pending_services AS
SELECT sr.shop_id, sr.id, sr.job_no, sr.applicant_name, sr.applicant_mobile, sc.name_hi AS service_name,
       sr.status, sr.followup_date, (sr.total_paise - sr.paid_paise) AS balance_paise
FROM service_requests sr
JOIN service_catalog sc ON sc.id = sr.service_id
WHERE sr.status NOT IN ('delivered','cancelled','rejected');

-- =====================================================================
-- 15. SEED DATA
--   Default owner login is NOT seeded with a password on purpose.
--   Create the owner account from the app's first-run setup screen.
-- =====================================================================

INSERT INTO organizations (id, name, owner_name) VALUES (1, 'Apni Dukaan', NULL);
INSERT INTO shops (id, organization_id, name, name_hi, state) VALUES (1, 1, 'Apni Dukaan', 'अपनी दुकान', 'Rajasthan');

INSERT INTO roles (id, shop_id, code, name, name_hi, is_system) VALUES
 (1, NULL, 'owner',       'Owner',              'मालिक',          1),
 (2, NULL, 'salesman',    'Salesman',           'सेल्समैन',        1),
 (3, NULL, 'cashier',     'Cashier',            'कैशियर',          1),
 (4, NULL, 'csc_operator','CSC / E-Mitra Operator','ई-मित्र ऑपरेटर', 1),
 (5, NULL, 'accountant',  'Accountant',         'मुनीम',           1);

INSERT INTO permissions (id, code, module, name, name_hi, is_sensitive) VALUES
 (1,  'sale.create',          'sales',     'Create sale',            'सामान बेचें',            0),
 (2,  'sale.discount',        'sales',     'Give discount',          'छूट देना',              0),
 (3,  'sale.price_override',  'sales',     'Override price',         'भाव बदलना',             1),
 (4,  'sale.return',          'sales',     'Sales return',           'माल वापसी',             1),
 (5,  'sale.void',            'sales',     'Void sale',              'बिल रद्द करना',          1),
 (6,  'credit.create',        'credit',    'Give credit',            'उधार देना',             0),
 (7,  'credit.collect',       'credit',    'Collect payment',        'पैसे वापस लेना',          0),
 (8,  'credit.write_off',     'credit',    'Write off dues',         'उधार माफ़ करना',          1),
 (9,  'customer.manage',      'customers', 'Manage customers',       'ग्राहक संभालना',          0),
 (10, 'product.manage',       'inventory', 'Manage products',        'सामान जोड़ना/बदलना',      0),
 (11, 'product.view_cost',    'inventory', 'See purchase price',     'खरीद भाव देखना',          1),
 (12, 'stock.adjust',         'inventory', 'Adjust stock',           'स्टॉक ठीक करना',          1),
 (13, 'purchase.manage',      'purchase',  'Manage purchases',       'माल खरीदना',             0),
 (14, 'supplier.pay',         'purchase',  'Pay supplier',           'सप्लायर को पैसे देना',     1),
 (15, 'service.manage',       'services',  'Manage CSC/E-Mitra jobs','ऑनलाइन काम',             0),
 (16, 'banking.manage',       'banking',   'AEPS / banking',         'पैसे निकालना (AEPS)',     0),
 (17, 'settlement.manage',    'banking',   'Settlements',            'पैसे आने का हिसाब',       1),
 (18, 'cash.open_close',      'cash',      'Open/close cash',        'गल्ला खोलना/बंद करना',    0),
 (19, 'expense.create',       'finance',   'Record expense',         'खर्च लिखना',             0),
 (20, 'report.view',          'reports',   'View reports',           'रिपोर्ट देखना',           1),
 (21, 'report.profit',        'reports',   'View profit',            'कमाई देखना',             1),
 (22, 'settings.manage',      'settings',  'Shop settings',          'सेटिंग बदलना',           1),
 (23, 'user.manage',          'settings',  'Manage employees',       'कर्मचारी संभालना',        1),
 (24, 'audit.view',           'settings',  'View audit log',         'बदलाव का रिकॉर्ड देखना',   1),
 (25, 'data.export',          'settings',  'Export data',            'डेटा निकालना',           1);

-- Owner: everything
INSERT INTO role_permissions (role_id, permission_id) SELECT 1, id FROM permissions;
-- Salesman
INSERT INTO role_permissions (role_id, permission_id) VALUES (2,1),(2,2),(2,6),(2,9);
-- Cashier
INSERT INTO role_permissions (role_id, permission_id) VALUES (3,1),(3,2),(3,6),(3,7),(3,9),(3,18),(3,19);
-- CSC / E-Mitra operator
INSERT INTO role_permissions (role_id, permission_id) VALUES (4,9),(4,15),(4,16),(4,18);
-- Accountant
INSERT INTO role_permissions (role_id, permission_id) VALUES
 (5,7),(5,11),(5,13),(5,14),(5,17),(5,19),(5,20),(5,21),(5,24),(5,25);

INSERT INTO product_units (id, shop_id, code, name, name_hi, unit_type, base_code, to_base_factor) VALUES
 (1,  NULL, 'g',      'Gram',       'ग्राम',   'weight', 'g',  1),
 (2,  NULL, 'kg',     'Kilogram',   'किलो',    'weight', 'g',  1000),
 (3,  NULL, 'ml',     'Milliliter', 'मिली',    'volume', 'ml', 1),
 (4,  NULL, 'l',      'Liter',      'लीटर',    'volume', 'ml', 1000),
 (5,  NULL, 'pc',     'Piece',      'पीस',     'count',  'pc', 1),
 (6,  NULL, 'packet', 'Packet',     'पैकेट',   'count',  'pc', 1),
 (7,  NULL, 'box',    'Box',        'डिब्बा',   'count',  'pc', 1),
 (8,  NULL, 'bottle', 'Bottle',     'बोतल',    'count',  'pc', 1),
 (9,  NULL, 'bag',    'Bag',        'थैला',    'count',  'pc', 1),
 (10, NULL, 'sack',   'Sack',       'बोरी',    'weight', 'g',  50000),
 (11, NULL, 'dozen',  'Dozen',      'दर्जन',   'count',  'pc', 12),
 (12, NULL, 'bundle', 'Bundle',     'गड्डी',   'count',  'pc', 1),
 (13, NULL, 'strip',  'Strip',      'पत्ता',   'count',  'pc', 1);

INSERT INTO tax_configurations (id, shop_id, name, gst_rate_bp) VALUES
 (1,1,'GST 0%',0),(2,1,'GST 5%',500),(3,1,'GST 12%',1200),(4,1,'GST 18%',1800),(5,1,'GST 28%',2800);

INSERT INTO product_categories (id, shop_id, name_hi, name_en, sort_order) VALUES
 (1,1,'आटा और अनाज','Flour & Grains',1),
 (2,1,'चावल','Rice',2),
 (3,1,'दालें','Pulses',3),
 (4,1,'चीनी और गुड़','Sugar & Jaggery',4),
 (5,1,'नमक','Salt',5),
 (6,1,'मसाले','Spices',6),
 (7,1,'तेल और घी','Oil & Ghee',7),
 (8,1,'दूध और डेयरी','Milk & Dairy',8),
 (9,1,'बिस्कुट','Biscuits',9),
 (10,1,'नमकीन','Namkeen',10),
 (11,1,'चॉकलेट और टॉफी','Chocolate & Toffee',11),
 (12,1,'चाय और कॉफी','Tea & Coffee',12),
 (13,1,'कोल्ड ड्रिंक','Cold Drinks',13),
 (14,1,'साबुन','Soap',14),
 (15,1,'शैम्पू','Shampoo',15),
 (16,1,'डिटर्जेंट','Detergent',16),
 (17,1,'घरेलू सफाई','Home Cleaning',17),
 (18,1,'व्यक्तिगत देखभाल','Personal Care',18),
 (19,1,'स्टेशनरी','Stationery',19),
 (20,1,'पूजा सामग्री','Pooja Items',20),
 (21,1,'अन्य सामान','Others',21);

-- Sample products (prices in paise per sale unit). Images live in /public/products/.
INSERT INTO products (id, uuid, shop_id, category_id, name_hi, name_en, sale_unit_id, base_unit_code, sell_mode,
                      purchase_price_paise, selling_price_paise, min_stock, is_favorite, tax_config_id) VALUES
 (1,  UUID(), 1, 1,  'आटा',        'Atta',          2, 'g',  'loose_weight', 3200,  3800,  10000, 1, 1),
 (2,  UUID(), 1, 4,  'चीनी',       'Sugar',         2, 'g',  'loose_weight', 4000,  4500,  10000, 1, 1),
 (3,  UUID(), 1, 2,  'चावल',       'Rice',          2, 'g',  'loose_weight', 4800,  6000,  10000, 1, 1),
 (4,  UUID(), 1, 3,  'तूर दाल',     'Toor Dal',      2, 'g',  'loose_weight', 12000, 14000, 5000,  1, 1),
 (5,  UUID(), 1, 7,  'सरसों तेल',   'Mustard Oil',   4, 'ml', 'loose_volume', 15000, 17000, 5000,  1, 2),
 (6,  UUID(), 1, 9,  'बिस्कुट',     'Biscuit',       6, 'pc', 'packed',       850,   1000,  20,    1, 4),
 (7,  UUID(), 1, 12, 'चाय पत्ती',   'Tea Leaves',    6, 'pc', 'packed',       5200,  6000,  10,    1, 2),
 (8,  UUID(), 1, 14, 'साबुन',       'Soap',          5, 'pc', 'packed',       3000,  3500,  12,    0, 4),
 (9,  UUID(), 1, 5,  'नमक',        'Salt',          6, 'pc', 'packed',       2200,  2800,  10,    0, 1),
 (10, UUID(), 1, 8,  'दूध',         'Milk',          6, 'pc', 'packed',       2900,  3300,  10,    1, 1);

INSERT INTO product_images (product_id, url, source) VALUES
 (1,'/products/atta.png','illustration'),(2,'/products/cheeni.png','illustration'),
 (3,'/products/chawal.png','illustration'),(4,'/products/dal.png','illustration'),
 (5,'/products/tel.png','illustration'),(6,'/products/biscuit.png','illustration'),
 (7,'/products/chai.png','illustration'),(8,'/products/sabun.png','illustration'),
 (9,'/products/namak.png','illustration'),(10,'/products/doodh.png','illustration');

INSERT INTO product_aliases (product_id, alias) VALUES
 (1,'aata'),(1,'gehu ka aata'),(1,'आटा'),(2,'cheeni'),(2,'shakkar'),(2,'चीनी'),(2,'शक्कर'),
 (3,'chawal'),(3,'चावल'),(4,'dal'),(4,'arhar'),(4,'दाल'),(5,'tel'),(5,'sarso'),(5,'तेल'),
 (6,'biscuit'),(6,'बिस्कुट'),(7,'chai'),(7,'patti'),(7,'चाय'),(8,'sabun'),(8,'साबुन'),
 (9,'namak'),(9,'नमक'),(10,'doodh'),(10,'दूध');

INSERT INTO inventory_balances (product_id, shop_id, qty_on_hand, avg_cost_paise_per_sale_unit) VALUES
 (1,1,50000,3200),(2,1,30000,4000),(3,1,25000,4800),(4,1,10000,12000),(5,1,15000,15000),
 (6,1,48,850),(7,1,20,5200),(8,1,36,3000),(9,1,25,2200),(10,1,20,2900);

INSERT INTO customer_account_types (id, code, name_hi, name_en) VALUES
 (1,'walk_in','साधारण ग्राहक','Walk-in'),
 (2,'temporary_credit','उधार ग्राहक','Temporary credit'),
 (3,'monthly','महीने का खाता','Monthly account'),
 (4,'wholesale','थोक ग्राहक','Wholesale');

INSERT INTO expense_categories (shop_id, name_hi, name_en, business_segment, is_personal) VALUES
 (1,'बिजली बिल','Electricity','common',0),
 (1,'दुकान किराया','Shop rent','common',0),
 (1,'कर्मचारी वेतन','Salary','common',0),
 (1,'इंटरनेट','Internet','services',0),
 (1,'प्रिंटर स्याही / कागज़','Printer ink / paper','services',0),
 (1,'गाड़ी भाड़ा','Transport','grocery',0),
 (1,'चाय-पानी','Tea & snacks','common',0),
 (1,'मरम्मत','Repairs','common',0),
 (1,'घर का खर्च','Personal / household','common',1),
 (1,'अन्य खर्च','Other','common',0);

INSERT INTO cash_registers (id, shop_id, name) VALUES (1, 1, 'मुख्य गल्ला');

INSERT INTO service_categories (id, shop_id, name_hi, name_en, portal, sort_order) VALUES
 (1,1,'प्रमाण पत्र','Certificates','emitra',1),
 (2,1,'बिल भुगतान','Bill payments','emitra',2),
 (3,1,'पेंशन और योजनाएँ','Pension & schemes','emitra',3),
 (4,1,'CSC सेवाएँ','CSC services','csc',4),
 (5,1,'प्रिंट और फोटोकॉपी','Print & photocopy','other',5),
 (6,1,'ऑनलाइन फॉर्म','Online forms','other',6);

INSERT INTO service_catalog (id, shop_id, category_id, name_hi, name_en, required_documents, typical_days, requires_followup) VALUES
 (1,1,1,'जाति प्रमाण पत्र','Caste certificate','आधार, जन आधार, फोटो',7,1),
 (2,1,1,'मूल निवास प्रमाण पत्र','Domicile certificate','आधार, जन आधार, फोटो',7,1),
 (3,1,1,'आय प्रमाण पत्र','Income certificate','आधार, जन आधार, शपथ पत्र',7,1),
 (4,1,2,'बिजली बिल जमा','Electricity bill','बिल नंबर',0,0),
 (5,1,2,'पानी बिल जमा','Water bill','बिल नंबर',0,0),
 (6,1,3,'वृद्धावस्था पेंशन','Old-age pension','आधार, जन आधार, बैंक पासबुक',30,1),
 (7,1,4,'आयुष्मान कार्ड','Ayushman card','आधार, राशन कार्ड',3,1),
 (8,1,4,'पैन कार्ड आवेदन','PAN card','आधार, फोटो',15,1),
 (9,1,5,'फोटोकॉपी','Photocopy',NULL,0,0),
 (10,1,5,'प्रिंट (कलर)','Colour print',NULL,0,0),
 (11,1,6,'भर्ती फॉर्म','Job form','मार्कशीट, फोटो, हस्ताक्षर',0,0);

INSERT INTO service_pricing (service_id, govt_fee_paise, portal_charge_paise, service_charge_paise, valid_from) VALUES
 (1,0,4000,3000,'2026-04-01'),(2,0,4000,3000,'2026-04-01'),(3,0,4000,3000,'2026-04-01'),
 (4,0,0,1000,'2026-04-01'),(5,0,0,1000,'2026-04-01'),(6,0,0,5000,'2026-04-01'),
 (7,0,0,3000,'2026-04-01'),(8,10700,0,5000,'2026-04-01'),
 (9,0,0,200,'2026-04-01'),(10,0,0,1000,'2026-04-01'),(11,0,0,5000,'2026-04-01');

INSERT INTO banking_providers (id, shop_id, name, provider_type) VALUES
 (1,1,'AEPS (CSC)','aeps'),(2,1,'E-Mitra Wallet','emitra_wallet'),(3,1,'CSC Wallet','csc_wallet');

INSERT INTO wallet_accounts (shop_id, provider_id, name) VALUES
 (1,1,'AEPS वॉलेट'),(1,2,'ई-मित्र वॉलेट'),(1,3,'CSC वॉलेट');

-- Chart of accounts (simple Hindi names for every technical term)
INSERT INTO financial_accounts (shop_id, code, name_en, name_hi, account_type, is_system) VALUES
 (1,'1000','Cash in hand',              'गल्ले का पैसा',          'asset',1),
 (1,'1010','Bank accounts',             'बैंक का पैसा',           'asset',1),
 (1,'1020','UPI receipts',              'UPI से आया पैसा',        'asset',1),
 (1,'1030','Wallet balances',           'वॉलेट का पैसा',          'asset',1),
 (1,'1100','Accounts receivable',       'लेना बाकी',             'asset',1),
 (1,'1110','Provider settlement due',   'कंपनी से आना बाकी',      'asset',1),
 (1,'1200','Inventory',                 'दुकान का माल',           'asset',1),
 (1,'2000','Accounts payable',          'देना बाकी',             'liability',1),
 (1,'2010','Customer advances',         'ग्राहक का जमा पैसा',     'liability',1),
 (1,'2020','Govt fees collected',       'सरकारी फीस (जमा करनी है)','liability',1),
 (1,'2030','GST payable',               'GST देना है',           'liability',1),
 (1,'3000','Owner capital',             'मालिक की पूंजी',         'equity',1),
 (1,'3010','Owner drawings',            'मालिक ने निकाला',        'equity',1),
 (1,'4000','Grocery sales',             'सामान बेचना',           'income',1),
 (1,'4100','Service charges',           'सेवा शुल्क',            'income',1),
 (1,'4200','Commission income',         'कमीशन',                'income',1),
 (1,'4300','AEPS customer charges',     'AEPS शुल्क',           'income',1),
 (1,'4900','Other income',              'अन्य कमाई',            'income',1),
 (1,'5000','Cost of goods sold',        'बिके माल की लागत',       'expense',1),
 (1,'5100','Operating expenses',        'खर्च',                 'expense',1),
 (1,'5200','Stock loss / damage',       'माल का नुकसान',          'expense',1),
 (1,'5300','Cash shortage',             'गल्ले में कमी',          'expense',1),
 (1,'5400','Bad debts written off',     'डूबा हुआ उधार',          'expense',1),
 (1,'5500','Bank & portal charges',     'बैंक / पोर्टल चार्ज',     'expense',1);

INSERT INTO shop_settings (shop_id, setting_key, setting_value) VALUES
 (1,'language','hi'),
 (1,'currency','INR'),
 (1,'gst_enabled','0'),
 (1,'weighing_precision_g','5'),
 (1,'round_bill_to_rupee','1'),
 (1,'default_credit_limit_paise','200000'),
 (1,'receipt_footer','धन्यवाद! फिर पधारें।'),
 (1,'voice_enabled','1');

INSERT INTO invoice_sequences (shop_id, doc_type, fiscal_year, prefix, next_number) VALUES
 (1,'sale','2026-27','AD',1),(1,'return','2026-27','RT',1),(1,'service','2026-27','JB',1),(1,'po','2026-27','PO',1);

-- End of file
