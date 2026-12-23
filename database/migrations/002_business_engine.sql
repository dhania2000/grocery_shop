-- =====================================================================
--  002 – Business engine: server-side posting, khata split, stock value,
--  supplier ledger, settlements, extra roles and permissions.
--  Run once, after apni_dukaan.sql (`pnpm db:migrate`, or phpMyAdmin Import).
-- =====================================================================
SET NAMES utf8mb4;

ALTER TABLE shops ADD COLUMN data_rev BIGINT UNSIGNED NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0;

-- Exact stock value, so that GL 1200 always equals SUM(value_paise).
ALTER TABLE inventory_balances ADD COLUMN value_paise BIGINT NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN pack_label VARCHAR(40) NULL, ADD COLUMN pack_base_qty DECIMAL(14,3) NULL;

-- The base file seeded sample stock that no purchase or opening entry backs.
UPDATE inventory_balances ib SET qty_on_hand = 0, avg_cost_paise_per_sale_unit = 0
 WHERE NOT EXISTS (SELECT 1 FROM inventory_movements m WHERE m.product_id = ib.product_id);

-- Temporary (छोटा उधार) and monthly (महीने का खाता) stay separate inside one customer balance.
ALTER TABLE customers
  ADD COLUMN temp_balance_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN monthly_balance_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN merged_into_id BIGINT UNSIGNED NULL;
ALTER TABLE customer_credit_transactions
  ADD COLUMN khata ENUM('temporary','monthly') NOT NULL DEFAULT 'temporary',
  ADD COLUMN settled_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN method VARCHAR(10) NULL,
  MODIFY txn_type ENUM('opening','credit_sale','quick_credit','service_credit','payment','advance',
    'sale_return','adjustment','interest','write_off','reversal','transfer') NOT NULL;

CREATE TABLE supplier_ledger (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid CHAR(36) NOT NULL,
  shop_id BIGINT UNSIGNED NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  txn_type ENUM('opening','purchase','payment','return','adjustment','reversal') NOT NULL,
  amount_paise BIGINT NOT NULL COMMENT '+ shop owes more, - shop owes less',
  balance_after_paise BIGINT NOT NULL,
  method VARCHAR(10) NULL,
  ref_type VARCHAR(40) NULL,
  ref_id BIGINT UNSIGNED NULL,
  note VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sl_uuid (uuid),
  KEY idx_sl_supplier (supplier_id, created_at),
  CONSTRAINT fk_sl_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE purchase_invoices MODIFY supplier_id BIGINT UNSIGNED NULL, ADD COLUMN purchase_no VARCHAR(30) NULL,
  ADD COLUMN bill_attachment_id BIGINT UNSIGNED NULL;
ALTER TABLE purchase_invoice_items ADD COLUMN qty_label VARCHAR(60) NULL;
ALTER TABLE purchase_returns MODIFY supplier_id BIGINT UNSIGNED NULL;

ALTER TABLE sale_payments MODIFY method ENUM('cash','upi','bank','wallet','credit','advance','other') NOT NULL;
ALTER TABLE sales ADD COLUMN stock_conflict TINYINT(1) NOT NULL DEFAULT 0;

-- Job cards: all fifteen statuses.
ALTER TABLE service_requests
  MODIFY status ENUM('received','documents_pending','prepared','submitted','payment_pending','in_progress','under_review',
    'objection','approved','rejected','completed','ready','delivered','cancelled','refund_pending','refunded') NOT NULL DEFAULT 'received',
  ADD COLUMN fee_paid_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN refunded_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN khata_paise BIGINT NOT NULL DEFAULT 0 COMMENT 'part moved to the customer khata',
  ADD COLUMN income_account VARCHAR(20) NOT NULL DEFAULT '4100';
ALTER TABLE service_catalog ADD COLUMN image_key VARCHAR(60) NULL, ADD COLUMN refund_policy VARCHAR(255) NULL;

ALTER TABLE banking_transactions
  MODIFY status ENUM('draft','initiated','pending','success','failed','reversed','disputed','refund_pending','refunded') NOT NULL DEFAULT 'initiated',
  ADD COLUMN txn_no VARCHAR(30) NULL,
  ADD COLUMN actual_commission_paise BIGINT NULL,
  ADD COLUMN settled_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN paid_via ENUM('cash','upi') NOT NULL DEFAULT 'cash',
  ADD COLUMN status_source ENUM('manual','provider') NOT NULL DEFAULT 'manual';

CREATE TABLE commission_rates (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id BIGINT UNSIGNED NOT NULL,
  provider_id BIGINT UNSIGNED NOT NULL,
  txn_type VARCHAR(30) NOT NULL,
  min_paise BIGINT NOT NULL DEFAULT 0,
  max_paise BIGINT NULL,
  fixed_paise BIGINT NOT NULL DEFAULT 0,
  rate_bp INT NOT NULL DEFAULT 0 COMMENT 'basis points: 30 = 0.30%',
  cap_paise BIGINT NULL,
  valid_from DATE NOT NULL,
  valid_to DATE NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_cr (shop_id, provider_id, txn_type),
  CONSTRAINT fk_cr_provider FOREIGN KEY (provider_id) REFERENCES banking_providers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE statement_lines (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  shop_id BIGINT UNSIGNED NOT NULL,
  account_kind ENUM('bank','wallet') NOT NULL,
  account_id BIGINT UNSIGNED NOT NULL,
  line_date DATE NOT NULL,
  amount_paise BIGINT NOT NULL COMMENT '+ in / - out',
  reference_no VARCHAR(100) NOT NULL DEFAULT '',
  description VARCHAR(255) NULL,
  line_hash CHAR(64) NOT NULL,
  matched_txn_id BIGINT UNSIGNED NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stmt (account_kind, account_id, line_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
ALTER TABLE wallet_transactions ADD COLUMN is_reconciled TINYINT(1) NOT NULL DEFAULT 0;

ALTER TABLE cash_reconciliation
  ADD COLUMN phase ENUM('opening','closing') NOT NULL DEFAULT 'closing',
  ADD COLUMN journal_entry_id BIGINT UNSIGNED NULL;

ALTER TABLE expense_categories ADD COLUMN account_code VARCHAR(20) NOT NULL DEFAULT '5100';
ALTER TABLE expenses
  ADD COLUMN kind ENUM('business','personal','capital') NOT NULL DEFAULT 'business',
  ADD COLUMN vendor VARCHAR(150) NULL,
  ADD COLUMN next_due_date DATE NULL,
  MODIFY method ENUM('cash','upi','bank','wallet','other') NOT NULL DEFAULT 'cash';
ALTER TABLE supplier_payments MODIFY method ENUM('cash','upi','bank','wallet','cheque','other') NOT NULL;
ALTER TABLE customer_payments MODIFY method ENUM('cash','upi','bank','wallet','cheque','other') NOT NULL;


UPDATE expense_categories SET account_code = CASE name_en
  WHEN 'Shop rent' THEN '5110' WHEN 'Electricity' THEN '5120' WHEN 'Internet' THEN '5130' WHEN 'Salary' THEN '5140'
  WHEN 'Transport' THEN '5150' WHEN 'Repairs' THEN '5160' ELSE '5100' END;
INSERT INTO expense_categories (shop_id, name_hi, name_en, business_segment, is_personal, account_code) VALUES
 (1,'सफाई','Cleaning','common',0,'5100'),(1,'पैकिंग','Packing','grocery',0,'5100'),
 (1,'स्टेशनरी','Stationery','services',0,'5100'),(1,'बैंक शुल्क','Bank charges','common',0,'5500');

INSERT INTO financial_accounts (shop_id, code, name_en, name_hi, account_type, is_system) VALUES
 (1,'1105','Service dues','ऑनलाइन काम का बाकी','asset',1),
 (1,'1190','Cash difference under review','गल्ले का फर्क (जाँच बाकी)','asset',1),
 (1,'1300','Supplier advances','सप्लायर को एडवांस','asset',1),
 (1,'1310','GST input credit','GST वापस मिलना है','asset',1),
 (1,'1320','TDS receivable','कटा हुआ TDS','asset',1),
 (1,'1400','Equipment','मशीन और सामान','asset',1),
 (1,'2040','Refunds payable','ग्राहक को वापस देना है','liability',1),
 (1,'3900','Opening balance equity','शुरुआती हिसाब','equity',1),
 (1,'3950','Retained earnings','पिछली कमाई','equity',1),
 (1,'4110','CSC service income','CSC की कमाई','income',1),
 (1,'4120','E-Mitra service income','ई-मित्र की कमाई','income',1),
 (1,'4130','Printing and photocopy income','प्रिंट / फोटोकॉपी','income',1),
 (1,'5110','Rent','किराया','expense',1),
 (1,'5120','Electricity','बिजली','expense',1),
 (1,'5130','Internet','इंटरनेट','expense',1),
 (1,'5140','Salaries','वेतन','expense',1),
 (1,'5150','Transportation','गाड़ी भाड़ा','expense',1),
 (1,'5160','Equipment maintenance','मरम्मत','expense',1);

INSERT INTO permissions (id, code, module, name, name_hi, is_sensitive) VALUES
 (26,'document.view','services','View customer documents','ग्राहक के दस्तावेज देखना',1),
 (27,'backup.manage','settings','Backups','बैकअप लेना',1),
 (28,'accounting.manage','finance','Accounts and periods','बहीखाता और महीना बंद करना',1),
 (29,'cash.approve','cash','Approve cash difference','गल्ले का फर्क मंज़ूर करना',1),
 (30,'service.view_all','services','See every job','सबके ऑनलाइन काम देखना',0),
 (31,'account.manage','finance','Bank and wallets','बैंक और वॉलेट',1);
INSERT INTO role_permissions (role_id, permission_id) SELECT 1, id FROM permissions WHERE id BETWEEN 26 AND 31;
INSERT INTO role_permissions (role_id, permission_id) VALUES (4,26),(4,19),(5,28),(5,30),(5,31),(5,9);
INSERT INTO roles (id, shop_id, code, name, name_hi, is_system) VALUES
 (6, NULL, 'manager', 'Manager', 'मैनेजर', 1),
 (7, NULL, 'emitra_operator', 'E-Mitra Operator', 'ई-मित्र कर्मचारी', 1),
 (8, NULL, 'inventory_assistant', 'Inventory Assistant', 'माल संभालने वाला', 1);
UPDATE roles SET name = 'CSC Operator', name_hi = 'CSC ऑपरेटर' WHERE id = 4;
INSERT INTO role_permissions (role_id, permission_id)
  SELECT 6, id FROM permissions WHERE code NOT IN ('user.manage','settings.manage','backup.manage','accounting.manage','data.export');
INSERT INTO role_permissions (role_id, permission_id) VALUES (7,9),(7,15),(7,16),(7,18),(7,19),(7,26),(8,10),(8,12),(8,13);

INSERT INTO service_catalog (shop_id, category_id, name_hi, name_en, required_documents, typical_days, requires_followup) VALUES
 (1,1,'जन्म प्रमाण पत्र','Birth certificate','आधार, अस्पताल की पर्ची',7,1),
 (1,1,'मृत्यु प्रमाण पत्र','Death certificate','आधार, अस्पताल की पर्ची',7,1),
 (1,1,'विवाह प्रमाण पत्र','Marriage certificate','आधार, फोटो, कार्ड',10,1),
 (1,3,'राशन कार्ड','Ration card','आधार, जन आधार',15,1),
 (1,3,'छात्रवृत्ति','Scholarship','आधार, मार्कशीट, बैंक पासबुक',30,1),
 (1,4,'जन आधार','Jan Aadhaar','आधार, फोटो',10,1),
 (1,5,'लेमिनेशन','Lamination',NULL,0,0),
 (1,5,'पासपोर्ट फोटो','Passport photo',NULL,0,0),
 (1,5,'स्कैन','Scan',NULL,0,0),
 (1,6,'परीक्षा फॉर्म','Exam form','मार्कशीट, फोटो, हस्ताक्षर',0,0),
 (1,6,'एडमिशन फॉर्म','Admission form','मार्कशीट, फोटो, हस्ताक्षर',0,0);
INSERT INTO service_pricing (service_id, valid_from)
  SELECT id, '2026-04-01' FROM service_catalog sc WHERE NOT EXISTS (SELECT 1 FROM service_pricing sp WHERE sp.service_id = sc.id);

INSERT INTO banking_providers (shop_id, name, provider_type) VALUES (1,'रिचार्ज','recharge'),(1,'पैसे भेजना (DMT)','dmt');
INSERT INTO wallet_accounts (shop_id, provider_id, name)
  SELECT 1, id, CONCAT(name,' वॉलेट') FROM banking_providers WHERE provider_type IN ('recharge','dmt');

INSERT INTO shop_settings (shop_id, setting_key, setting_value) VALUES
 (1,'gst_state','Rajasthan'),(1,'receipt_width','58'),(1,'receipt_header',''),(1,'cash_approval_limit_paise','10000'),
 (1,'expiry_warning_days','30'),(1,'document_retention_days','180'),(1,'backup_keep','14'),(1,'setup_done','0'),(1,'upi_id','')
 ON DUPLICATE KEY UPDATE setting_key = setting_key;
