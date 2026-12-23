# Database

MySQL 8 / MariaDB 10.6+, InnoDB, utf8mb4, times in UTC. Built by `database/apni_dukaan.sql` and `database/migrations/*.sql`; `pnpm db:migrate` runs each file once and records it in `schema_migrations`. Every table that belongs to a shop has `shop_id`, ready for more than one shop.

## Relations

Links to `users`, `shops` and `organizations` are left out to keep the picture readable.

```mermaid
erDiagram
  bank_accounts ||--o{ bank_transactions : bank_account_id
  cash_sessions ||--o{ banking_transactions : cash_session_id
  customers ||--o{ banking_transactions : customer_id
  banking_providers ||--o{ banking_transactions : provider_id
  wallet_accounts ||--o{ banking_transactions : wallet_account_id
  cash_sessions ||--o{ cash_movements : cash_session_id
  cash_sessions ||--o{ cash_reconciliation : cash_session_id
  cash_registers ||--o{ cash_sessions : cash_register_id
  banking_providers ||--o{ commission_rates : provider_id
  banking_providers ||--o{ commission_records : provider_id
  provider_settlements ||--o{ commission_records : provider_settlement_id
  customers ||--o{ communication_consent : customer_id
  customers ||--o{ customer_aliases : customer_id
  customers ||--o{ customer_credit_transactions : customer_id
  customer_credit_transactions ||--o{ customer_credit_transactions : reverses_id
  bank_accounts ||--o{ customer_payments : bank_account_id
  customers ||--o{ customer_payments : customer_id
  customers ||--o{ customer_statements : customer_id
  customer_account_types ||--o{ customers : account_type_id
  bank_accounts ||--o{ expenses : bank_account_id
  expense_categories ||--o{ expenses : category_id
  attachments ||--o{ expenses : receipt_attachment_id
  financial_accounts ||--o{ financial_accounts : parent_id
  customers ||--o{ held_carts : customer_id
  products ||--o{ inventory_balances : product_id
  product_batches ||--o{ inventory_movements : batch_id
  products ||--o{ inventory_movements : product_id
  journal_entries ||--o{ journal_entries : reverses_id
  financial_accounts ||--o{ journal_lines : account_id
  journal_entries ||--o{ journal_lines : journal_entry_id
  customers ||--o{ message_history : customer_id
  devices ||--o{ offline_sync_records : device_id
  customer_credit_transactions ||--o{ payment_allocations : credit_txn_id
  customer_payments ||--o{ payment_allocations : customer_payment_id
  products ||--o{ price_history : product_id
  products ||--o{ product_aliases : product_id
  products ||--o{ product_batches : product_id
  purchase_invoice_items ||--o{ product_batches : purchase_invoice_item_id
  product_categories ||--o{ product_categories : parent_id
  products ||--o{ product_images : product_id
  products ||--o{ product_prices : product_id
  product_categories ||--o{ products : category_id
  suppliers ||--o{ products : default_supplier_id
  product_units ||--o{ products : sale_unit_id
  product_categories ||--o{ products : subcategory_id
  tax_configurations ||--o{ products : tax_config_id
  bank_accounts ||--o{ provider_settlements : bank_account_id
  banking_providers ||--o{ provider_settlements : provider_id
  products ||--o{ purchase_invoice_items : product_id
  purchase_invoices ||--o{ purchase_invoice_items : purchase_invoice_id
  product_units ||--o{ purchase_invoice_items : unit_id
  purchase_orders ||--o{ purchase_invoices : purchase_order_id
  suppliers ||--o{ purchase_invoices : supplier_id
  products ||--o{ purchase_order_items : product_id
  purchase_orders ||--o{ purchase_order_items : purchase_order_id
  product_units ||--o{ purchase_order_items : unit_id
  suppliers ||--o{ purchase_orders : supplier_id
  purchase_invoices ||--o{ purchase_receipts : purchase_invoice_id
  purchase_orders ||--o{ purchase_receipts : purchase_order_id
  products ||--o{ purchase_returns : product_id
  purchase_invoices ||--o{ purchase_returns : purchase_invoice_id
  suppliers ||--o{ purchase_returns : supplier_id
  sales_returns ||--o{ refunds : sales_return_id
  service_requests ||--o{ refunds : service_request_id
  roles ||--o{ role_assignments : role_id
  permissions ||--o{ role_permissions : permission_id
  roles ||--o{ role_permissions : role_id
  products ||--o{ sale_items : product_id
  sales ||--o{ sale_items : sale_id
  bank_accounts ||--o{ sale_payments : bank_account_id
  sales ||--o{ sale_payments : sale_id
  cash_sessions ||--o{ sales : cash_session_id
  customers ||--o{ sales : customer_id
  devices ||--o{ sales : device_id
  sale_items ||--o{ sales_return_items : sale_item_id
  sales_returns ||--o{ sales_return_items : sales_return_id
  sales ||--o{ sales_returns : sale_id
  service_categories ||--o{ service_catalog : category_id
  service_catalog ||--o{ service_pricing : service_id
  attachments ||--o{ service_request_documents : attachment_id
  service_requests ||--o{ service_request_documents : service_request_id
  customers ||--o{ service_requests : customer_id
  service_catalog ||--o{ service_requests : service_id
  service_requests ||--o{ service_status_history : service_request_id
  banking_transactions ||--o{ settlement_allocations : banking_transaction_id
  provider_settlements ||--o{ settlement_allocations : provider_settlement_id
  products ||--o{ stock_adjustments : product_id
  products ||--o{ stock_count_items : product_id
  stock_counts ||--o{ stock_count_items : stock_count_id
  suppliers ||--o{ supplier_ledger : supplier_id
  bank_accounts ||--o{ supplier_payments : bank_account_id
  purchase_invoices ||--o{ supplier_payments : purchase_invoice_id
  suppliers ||--o{ supplier_payments : supplier_id
  product_units ||--o{ unit_conversions : from_unit_id
  products ||--o{ unit_conversions : product_id
  permissions ||--o{ user_permission_overrides : permission_id
  devices ||--o{ user_sessions : device_id
  banking_providers ||--o{ wallet_accounts : provider_id
  wallet_accounts ||--o{ wallet_transactions : wallet_account_id
```

## Product library

`products` is the sellable variant: it alone has a price, stock, batches, bills and history. The library around it only groups and describes.

| Asked for | Kept in |
|---|---|
| ProductCategory | `product_categories` |
| MasterParentProduct, MasterProductType | `catalog_groups` with `shop_id` NULL, `level` parent / type |
| ShopParentProduct, ShopProductType | `catalog_groups` with `shop_id`; `master_id` set = this shop's own wording of a shared row |
| MasterProductVariant | `catalog_variants` (no price, no stock) |
| ShopProductVariant | `products` with `group_id`, `master_variant_id`, `net_qty`, `net_unit`, `attributes` |
| ProductAttribute, ProductAttributeValue | `products.attributes`, `catalog_variants.attributes` (JSON text) |
| ProductImage, ProductAlias | `product_images`, `product_aliases`; groups keep theirs in the row |
| ProductUnitConversion | `unit_conversions`, `products.net_qty` |
| InventoryStock, StockMovement | `inventory_balances`, `inventory_movements` (repacking = `transfer`, `ref_type` `repack`) |
| ProductPriceHistory, ProductSupplier | `price_history`, `products.default_supplier_id` with `purchase_invoices` |
| Promotion requests | `catalog_reviews` |

`003_product_library.sql` only adds. The app runs it by itself on the first start after the update, then fills the shared list. If that fails, billing goes on and it is tried again after a minute.

## Tables

96 tables.

### accounting_periods
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, period_start `date`, period_end `date`, status `enum('open','closed','locked')`, closed_by `bigint unsigned`?, closed_at `datetime`?

### attachments
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, storage_key `varchar(500)`, original_name `varchar(255)`?, mime_type `varchar(100)`, size_bytes `bigint unsigned`, sha256 `char(64)`?, is_sensitive `tinyint(1)`, retention_until `date`?, uploaded_by `bigint unsigned`?, created_at `datetime`, deleted_at `datetime`?

### audit_logs
**id** `bigint unsigned`, shop_id `bigint unsigned`?, user_id `bigint unsigned`?, device_id `bigint unsigned`?, action `varchar(60)`, entity_type `varchar(40)`, entity_id `bigint unsigned`?, old_values `json`?, new_values `json`?, reason `varchar(255)`?, ip_address `varchar(45)`?, created_at `datetime`

### background_jobs
**id** `bigint unsigned`, shop_id `bigint unsigned`?, job_type `varchar(60)`, payload `json`?, status `enum('queued','running','done','failed')`, attempts `int unsigned`, max_attempts `int unsigned`, run_after `datetime`, last_error `text`?, locked_at `datetime`?, created_at `datetime`, updated_at `datetime`

### backup_metadata
**id** `bigint unsigned`, shop_id `bigint unsigned`?, backup_type `enum('full','incremental','export')`, storage_key `varchar(500)`, size_bytes `bigint unsigned`?, sha256 `char(64)`?, is_encrypted `tinyint(1)`, status `enum('running','completed','failed','verified')`, started_at `datetime`, finished_at `datetime`?

### bank_accounts
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, bank_name `varchar(100)`, account_label `varchar(100)`, account_last4 `char(4)`?, ifsc `varchar(11)`?, upi_id `varchar(100)`?, account_kind `enum('savings','current','upi_only','overdraft')`, opening_balance_paise `bigint`, balance_paise `bigint`, is_active `tinyint(1)`, version `int unsigned`

### bank_transactions
**id** `bigint unsigned`, uuid `char(36)`, bank_account_id `bigint unsigned` → bank_accounts, txn_date `date`, txn_type `enum`, amount_paise `bigint`, balance_after_paise `bigint`?, reference_no `varchar(80)`?, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, is_reconciled `tinyint(1)`, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### banking_providers
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, name `varchar(100)`, provider_type `enum`, is_active `tinyint(1)`

### banking_transactions
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, provider_id `bigint unsigned` → banking_providers, wallet_account_id `bigint unsigned`? → wallet_accounts, txn_type `enum`, customer_id `bigint unsigned`? → customers, customer_name `varchar(150)`?, customer_mobile `varchar(15)`?, aadhaar_last4 `char(4)`?, bank_name `varchar(100)`?, amount_paise `bigint`, customer_charge_paise `bigint`, expected_commission_paise `bigint`, cash_paid_paise `bigint`, provider_ref_no `varchar(80)`?, rrn `varchar(40)`?, status `enum`, settlement_status `enum('unsettled','partially_settled','settled')`, dispute_note `varchar(500)`?, cash_session_id `bigint unsigned`? → cash_sessions, created_by `bigint unsigned`?, created_at `datetime`, updated_at `datetime`, txn_no `varchar(30)`?, actual_commission_paise `bigint`?, settled_paise `bigint`, paid_via `enum('cash','upi')`, status_source `enum('manual','provider')`

### cash_movements
**id** `bigint unsigned`, uuid `char(36)`, cash_session_id `bigint unsigned` → cash_sessions, direction `enum('in','out')`, category `enum`, amount_paise `bigint`, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### cash_reconciliation
**id** `bigint unsigned`, cash_session_id `bigint unsigned` → cash_sessions, expected_paise `bigint`, counted_paise `bigint`, difference_paise `bigint`, resolution `enum`, note `varchar(255)`?, resolved_by `bigint unsigned`?, resolved_at `datetime`, phase `enum('opening','closing')`, journal_entry_id `bigint unsigned`?

### cash_registers
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, name `varchar(60)`, is_active `tinyint(1)`

### cash_sessions
**id** `bigint unsigned`, uuid `char(36)`, cash_register_id `bigint unsigned` → cash_registers, business_date `date`, opening_paise `bigint`, expected_close_paise `bigint`?, counted_close_paise `bigint`?, difference_paise `bigint`?, difference_reason `varchar(255)`?, denomination_json `json`?, status `enum('open','closed','approved')`, opened_by `bigint unsigned`?, closed_by `bigint unsigned`?, approved_by `bigint unsigned`?, opened_at `datetime`, closed_at `datetime`?

### catalog_groups
**id**, uuid, shop_id? (NULL = shared), master_id? → catalog_groups, parent_id? → catalog_groups, level `enum('parent','type')`, category, name_hi, name_en?, name_roman?, aliases?, description?, image?, sell_mode, sort_order, is_active, seed_rev?, created_by?, created_at

### catalog_reviews
Requests to put a shop's own parent, type or item in the shared list: who asked, status `pending / approved / rejected`, who decided, note.

### catalog_variants
Sizes and kinds offered in the shared list: group → catalog_groups, sell mode, net quantity and unit, brand?, attributes?, image?. Never a price or stock.

### commission_rates
**id** `bigint unsigned`, shop_id `bigint unsigned`, provider_id `bigint unsigned` → banking_providers, txn_type `varchar(30)`, min_paise `bigint`, max_paise `bigint`?, fixed_paise `bigint`, rate_bp `int`, cap_paise `bigint`?, valid_from `date`, valid_to `date`?, created_at `datetime`

### commission_records
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, provider_id `bigint unsigned`? → banking_providers, source_type `enum('banking','service','recharge','other')`, source_id `bigint unsigned`?, expected_paise `bigint`, received_paise `bigint`, tds_paise `bigint`, status `enum('expected','received','partial','short','cancelled')`, received_at `datetime`?, provider_settlement_id `bigint unsigned`? → provider_settlements, created_at `datetime`

### communication_consent
**id** `bigint unsigned`, customer_id `bigint unsigned` → customers, channel `enum('sms','whatsapp','voice_call')`, consented `tinyint(1)`, recorded_by `bigint unsigned`?, recorded_at `datetime`

### customer_account_types
**id** `bigint unsigned`, code `varchar(30)`, name_hi `varchar(60)`, name_en `varchar(60)`

### customer_aliases
**id** `bigint unsigned`, customer_id `bigint unsigned` → customers, alias `varchar(120)`

### customer_credit_transactions
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, customer_id `bigint unsigned` → customers, txn_type `enum`, amount_paise `bigint`, balance_after_paise `bigint`, due_date `date`?, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, note `varchar(255)`?, voice_note_url `varchar(500)`?, reverses_id `bigint unsigned`? → customer_credit_transactions, created_by `bigint unsigned`?, created_at `datetime`, khata `enum('temporary','monthly')`, settled_paise `bigint`, method `varchar(10)`?

### customer_payments
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, customer_id `bigint unsigned` → customers, amount_paise `bigint`, method `enum('cash','upi','bank','wallet','cheque','other')`, bank_account_id `bigint unsigned`? → bank_accounts, reference_no `varchar(80)`?, note `varchar(255)`?, status `enum('posted','reversed')`, received_by `bigint unsigned`?, received_at `datetime`

### customer_statements
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, customer_id `bigint unsigned` → customers, period_start `date`, period_end `date`, opening_paise `bigint`, purchases_paise `bigint`, payments_paise `bigint`, adjustments_paise `bigint`, closing_paise `bigint`, pdf_url `varchar(500)`?, status `enum('draft','final','sent')`, created_at `datetime`

### customers
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, account_type_id `bigint unsigned` → customer_account_types, name `varchar(150)`, name_hi `varchar(150)`?, nickname `varchar(80)`?, photo_url `varchar(500)`?, mobile `varchar(15)`?, address `varchar(300)`?, village `varchar(120)`?, credit_limit_paise `bigint`, opening_balance_paise `bigint`, balance_paise `bigint`, preferred_language `enum('hi','en')`, payment_cycle `enum('none','weekly','monthly','harvest','custom')`, billing_day `tinyint unsigned`?, reminder_enabled `tinyint(1)`, notes `varchar(500)`?, is_active `tinyint(1)`, version `int unsigned`, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?, temp_balance_paise `bigint`, monthly_balance_paise `bigint`, merged_into_id `bigint unsigned`?

### devices
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, user_id `bigint unsigned`? → users, device_uuid `char(36)`, label `varchar(100)`?, user_agent `varchar(300)`?, is_trusted `tinyint(1)`, last_seen_at `datetime`?, last_sync_at `datetime`?, revoked_at `datetime`?, created_at `datetime`

### employees
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, user_id `bigint unsigned`? → users, name `varchar(150)`, mobile `varchar(15)`?, designation `varchar(80)`?, joining_date `date`?, monthly_salary_paise `bigint`, status `enum('active','inactive')`, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?

### expense_categories
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, name_hi `varchar(100)`, name_en `varchar(100)`?, business_segment `enum('grocery','services','banking','common')`, is_personal `tinyint(1)`, is_active `tinyint(1)`, account_code `varchar(20)`

### expenses
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, category_id `bigint unsigned` → expense_categories, amount_paise `bigint`, method `enum('cash','upi','bank','wallet','other')`, bank_account_id `bigint unsigned`? → bank_accounts, expense_date `date`, is_recurring `tinyint(1)`, recurrence `enum('none','monthly','yearly')`, receipt_attachment_id `bigint unsigned`? → attachments, note `varchar(255)`?, status `enum('posted','reversed')`, created_by `bigint unsigned`?, created_at `datetime`, kind `enum('business','personal','capital')`, vendor `varchar(150)`?, next_due_date `date`?

### financial_accounts
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, code `varchar(20)`, name_en `varchar(120)`, name_hi `varchar(120)`, account_type `enum('asset','liability','equity','income','expense')`, parent_id `bigint unsigned`? → financial_accounts, is_system `tinyint(1)`, is_active `tinyint(1)`

### held_carts
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, label `varchar(80)`?, customer_id `bigint unsigned`? → customers, cart_json `json`, created_by `bigint unsigned`?, created_at `datetime`, resumed_at `datetime`?

### idempotency_records
**idem_key** `varchar(80)`, **shop_id** `bigint unsigned`, user_id `bigint unsigned`?, request_hash `char(64)`, response_code `smallint`?, response_body `json`?, created_at `datetime`, expires_at `datetime`

### inventory_balances
**product_id** `bigint unsigned` → products, shop_id `bigint unsigned` → shops, qty_on_hand `decimal(14,3)`, avg_cost_paise_per_sale_unit `bigint`, version `int unsigned`, updated_at `datetime`, value_paise `bigint`

### inventory_movements
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, product_id `bigint unsigned` → products, batch_id `bigint unsigned`? → product_batches, movement_type `enum`, qty_change `decimal(14,3)`, unit_cost_paise `bigint`?, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### invoice_sequences
**shop_id** `bigint unsigned` → shops, **doc_type** `varchar(20)`, **fiscal_year** `varchar(9)`, prefix `varchar(10)`, next_number `int unsigned`

### journal_entries
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, entry_date `date`, source_type `varchar(40)`, source_id `bigint unsigned`?, narration `varchar(255)`?, reverses_id `bigint unsigned`? → journal_entries, posted_by `bigint unsigned`?, posted_at `datetime`

### journal_lines
**id** `bigint unsigned`, journal_entry_id `bigint unsigned` → journal_entries, account_id `bigint unsigned` → financial_accounts, debit_paise `bigint`, credit_paise `bigint`, party_type `enum('customer','supplier','provider','employee')`?, party_id `bigint unsigned`?

### message_history
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, customer_id `bigint unsigned`? → customers, channel `enum('sms','whatsapp','voice_call')`, template_code `varchar(60)`?, to_mobile `varchar(15)`, body `text`, status `enum('queued','sent','delivered','failed')`, provider_msg_id `varchar(100)`?, sent_by `bigint unsigned`?, created_at `datetime`

### notifications
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, user_id `bigint unsigned`?, kind `enum`, title_hi `varchar(200)`, body_hi `varchar(500)`?, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, is_read `tinyint(1)`, created_at `datetime`

### offline_sync_records
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, device_id `bigint unsigned` → devices, entity_type `varchar(40)`, entity_uuid `char(36)`, operation `enum('create','update','reverse')`, payload `json`, client_created_at `datetime`, status `enum('received','applied','conflict','rejected')`, conflict_note `varchar(500)`?, applied_at `datetime`?, created_at `datetime`

### organizations
**id** `bigint unsigned`, name `varchar(150)`, owner_name `varchar(150)`?, mobile `varchar(15)`?, status `enum('active','suspended')`, created_at `datetime`, updated_at `datetime`

### payment_allocations
**id** `bigint unsigned`, customer_payment_id `bigint unsigned` → customer_payments, credit_txn_id `bigint unsigned` → customer_credit_transactions, amount_paise `bigint`

### permissions
**id** `bigint unsigned`, code `varchar(80)`, module `varchar(40)`, name `varchar(120)`, name_hi `varchar(120)`?, is_sensitive `tinyint(1)`

### price_history
**id** `bigint unsigned`, product_id `bigint unsigned` → products, field `enum('purchase','selling','mrp','wholesale')`, old_price_paise `bigint`?, new_price_paise `bigint`, changed_by `bigint unsigned`?, reason `varchar(200)`?, changed_at `datetime`

### product_aliases
**id** `bigint unsigned`, product_id `bigint unsigned` → products, alias `varchar(120)`, is_voice `tinyint(1)`

### product_batches
**id** `bigint unsigned`, product_id `bigint unsigned` → products, batch_no `varchar(60)`?, mfg_date `date`?, expiry_date `date`?, qty_received `decimal(14,3)`, qty_remaining `decimal(14,3)`, unit_cost_paise `bigint`, purchase_invoice_item_id `bigint unsigned`? → purchase_invoice_items, status `enum('active','expired','blocked','exhausted')`, created_at `datetime`

### product_categories
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, parent_id `bigint unsigned`? → product_categories, name_hi `varchar(100)`, name_en `varchar(100)`?, icon `varchar(60)`?, sort_order `int`, is_active `tinyint(1)`, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?

### product_images
**id** `bigint unsigned`, product_id `bigint unsigned` → products, url `varchar(500)`, is_primary `tinyint(1)`, source `enum('camera','upload','illustration')`, created_at `datetime`

### product_prices
**id** `bigint unsigned`, product_id `bigint unsigned` → products, price_type `enum('retail','wholesale','customer','offer')`, customer_id `bigint unsigned`?, price_paise `bigint`, valid_from `datetime`?, valid_to `datetime`?

### product_units
**id** `bigint unsigned`, shop_id `bigint unsigned`?, code `varchar(20)`, name `varchar(40)`, name_hi `varchar(40)`, unit_type `enum('weight','volume','count')`, base_code `varchar(20)`, to_base_factor `decimal(14,4)`

### products
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, category_id `bigint unsigned`? → product_categories, subcategory_id `bigint unsigned`? → product_categories, name_hi `varchar(150)`, name_en `varchar(150)`?, brand `varchar(100)`?, description `varchar(500)`?, sale_unit_id `bigint unsigned` → product_units, base_unit_code `varchar(20)`, sell_mode `enum('loose_weight','loose_volume','packed')`, purchase_price_paise `bigint`, selling_price_paise `bigint`, mrp_paise `bigint`?, wholesale_price_paise `bigint`?, weighing_precision `decimal(10,3)`, opening_stock `decimal(14,3)`, min_stock `decimal(14,3)`, reorder_qty `decimal(14,3)`, tax_config_id `bigint unsigned`? → tax_configurations, hsn_code `varchar(10)`?, track_expiry `tinyint(1)`, track_batch `tinyint(1)`, costing_method `enum('weighted_average','fifo')`, default_supplier_id `bigint unsigned`? → suppliers, is_favorite `tinyint(1)`, is_active `tinyint(1)`, version `int unsigned`, created_by `bigint unsigned`?, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?, pack_label `varchar(40)`?, pack_base_qty `decimal(14,3)`?

### provider_settlements
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, provider_id `bigint unsigned` → banking_providers, bank_account_id `bigint unsigned`? → bank_accounts, settlement_date `date`, amount_paise `bigint`, charges_paise `bigint`, tds_paise `bigint`, reference_no `varchar(80)`?, status `enum('expected','received','partial','mismatch')`, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### purchase_invoice_items
**id** `bigint unsigned`, purchase_invoice_id `bigint unsigned` → purchase_invoices, product_id `bigint unsigned` → products, unit_id `bigint unsigned` → product_units, qty `decimal(14,3)`, base_qty `decimal(14,3)`, rate_paise `bigint`, discount_paise `bigint`, tax_paise `bigint`, landed_cost_paise `bigint`, batch_no `varchar(60)`?, expiry_date `date`?, qty_label `varchar(60)`?

### purchase_invoices
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, supplier_id `bigint unsigned`? → suppliers, purchase_order_id `bigint unsigned`? → purchase_orders, supplier_invoice_no `varchar(60)`?, invoice_date `date`, due_date `date`?, subtotal_paise `bigint`, discount_paise `bigint`, tax_paise `bigint`, freight_paise `bigint`, other_charges_paise `bigint`, round_off_paise `bigint`, total_paise `bigint`, paid_paise `bigint`, status `enum('draft','posted','partially_paid','paid','cancelled')`, bill_image_url `varchar(500)`?, ocr_text `text`?, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`, updated_at `datetime`, purchase_no `varchar(30)`?, bill_attachment_id `bigint unsigned`?

### purchase_order_items
**id** `bigint unsigned`, purchase_order_id `bigint unsigned` → purchase_orders, product_id `bigint unsigned` → products, unit_id `bigint unsigned` → product_units, qty `decimal(14,3)`, rate_paise `bigint`

### purchase_orders
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, supplier_id `bigint unsigned` → suppliers, po_number `varchar(30)`, status `enum('draft','sent','partial','received','cancelled')`, expected_date `date`?, total_paise `bigint`, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`, updated_at `datetime`

### purchase_receipts
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, purchase_order_id `bigint unsigned`? → purchase_orders, purchase_invoice_id `bigint unsigned`? → purchase_invoices, received_by `bigint unsigned`?, received_at `datetime`, note `varchar(255)`?

### purchase_returns
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, supplier_id `bigint unsigned`? → suppliers, purchase_invoice_id `bigint unsigned`? → purchase_invoices, product_id `bigint unsigned` → products, base_qty `decimal(14,3)`, amount_paise `bigint`, reason `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### refunds
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, sales_return_id `bigint unsigned`? → sales_returns, service_request_id `bigint unsigned`? → service_requests, amount_paise `bigint`, method `enum('cash','upi','bank','adjust_khata')`, reference_no `varchar(80)`?, created_by `bigint unsigned`?, created_at `datetime`

### role_assignments
**id** `bigint unsigned`, user_id `bigint unsigned` → users, shop_id `bigint unsigned` → shops, role_id `bigint unsigned` → roles, assigned_by `bigint unsigned`?, created_at `datetime`

### role_permissions
**role_id** `bigint unsigned` → roles, **permission_id** `bigint unsigned` → permissions

### roles
**id** `bigint unsigned`, shop_id `bigint unsigned`? → shops, code `varchar(40)`, name `varchar(80)`, name_hi `varchar(80)`?, is_system `tinyint(1)`, created_at `datetime`, updated_at `datetime`

### sale_items
**id** `bigint unsigned`, sale_id `bigint unsigned` → sales, product_id `bigint unsigned`? → products, item_name `varchar(150)`, qty_base `decimal(14,3)`, qty_display `varchar(40)`, sold_by_amount `tinyint(1)`, unit_price_paise `bigint`, discount_paise `bigint`, tax_rate_bp `int`, tax_paise `bigint`, line_total_paise `bigint`, unit_cost_paise `bigint`?, line_cost_paise `bigint`?, is_free `tinyint(1)`, price_overridden `tinyint(1)`, returned_qty_base `decimal(14,3)`

### sale_payments
**id** `bigint unsigned`, sale_id `bigint unsigned` → sales, method `enum`, amount_paise `bigint`, bank_account_id `bigint unsigned`? → bank_accounts, reference_no `varchar(80)`?

### sales
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, invoice_no `varchar(30)`, customer_id `bigint unsigned`? → customers, device_id `bigint unsigned`? → devices, cash_session_id `bigint unsigned`? → cash_sessions, sale_type `enum('retail','gst_invoice','misc')`, subtotal_paise `bigint`, item_discount_paise `bigint`, bill_discount_paise `bigint`, tax_paise `bigint`, round_off_paise `bigint`, total_paise `bigint`, paid_paise `bigint`, credit_paise `bigint`, cost_paise `bigint`, has_unverified_cost `tinyint(1)`, cash_received_paise `bigint`?, change_returned_paise `bigint`?, status `enum('completed','partially_returned','returned','voided')`, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`, synced_at `datetime`?, stock_conflict `tinyint(1)`

### sales_return_items
**id** `bigint unsigned`, sales_return_id `bigint unsigned` → sales_returns, sale_item_id `bigint unsigned` → sale_items, qty_base `decimal(14,3)`, amount_paise `bigint`, restock `tinyint(1)`

### sales_returns
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, sale_id `bigint unsigned` → sales, return_no `varchar(30)`, total_paise `bigint`, refund_method `enum`, reason `varchar(255)`?, approved_by `bigint unsigned`?, created_by `bigint unsigned`?, created_at `datetime`

### schema_migrations
**name** `varchar(120)`, sha256 `char(64)`, applied_at `datetime`

### service_catalog
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, category_id `bigint unsigned` → service_categories, name_hi `varchar(150)`, name_en `varchar(150)`?, required_documents `text`?, typical_days `int`?, requires_followup `tinyint(1)`, is_active `tinyint(1)`, created_at `datetime`, updated_at `datetime`, image_key `varchar(60)`?, refund_policy `varchar(255)`?

### service_categories
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, name_hi `varchar(100)`, name_en `varchar(100)`?, portal `enum('emitra','csc','other')`, sort_order `int`, is_active `tinyint(1)`

### service_pricing
**id** `bigint unsigned`, service_id `bigint unsigned` → service_catalog, govt_fee_paise `bigint`, portal_charge_paise `bigint`, service_charge_paise `bigint`, print_charge_paise `bigint`, expected_commission_paise `bigint`, valid_from `date`, valid_to `date`?

### service_request_documents
**id** `bigint unsigned`, service_request_id `bigint unsigned` → service_requests, attachment_id `bigint unsigned`? → attachments, document_type `varchar(80)`, status `enum('pending','received','verified','returned')`

### service_requests
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, job_no `varchar(30)`, service_id `bigint unsigned` → service_catalog, customer_id `bigint unsigned`? → customers, applicant_name `varchar(150)`, applicant_mobile `varchar(15)`?, application_no `varchar(80)`?, govt_fee_paise `bigint`, portal_charge_paise `bigint`, service_charge_paise `bigint`, other_charge_paise `bigint`, total_paise `bigint`, paid_paise `bigint`, status `enum`, priority `enum('normal','urgent')`, followup_date `date`?, expected_date `date`?, assigned_to `bigint unsigned`?, note `varchar(500)`?, version `int unsigned`, created_by `bigint unsigned`?, created_at `datetime`, updated_at `datetime`, fee_paid_paise `bigint`, refunded_paise `bigint`, khata_paise `bigint`, income_account `varchar(20)`

### service_status_history
**id** `bigint unsigned`, service_request_id `bigint unsigned` → service_requests, from_status `varchar(30)`?, to_status `varchar(30)`, note `varchar(255)`?, changed_by `bigint unsigned`?, changed_at `datetime`

### settlement_allocations
**id** `bigint unsigned`, provider_settlement_id `bigint unsigned` → provider_settlements, banking_transaction_id `bigint unsigned` → banking_transactions, amount_paise `bigint`

### shop_settings
**shop_id** `bigint unsigned` → shops, **setting_key** `varchar(80)`, setting_value `text`?, updated_by `bigint unsigned`?, updated_at `datetime`

### shops
**id** `bigint unsigned`, organization_id `bigint unsigned` → organizations, name `varchar(150)`, name_hi `varchar(150)`?, address `varchar(300)`?, village `varchar(120)`?, district `varchar(120)`?, state `varchar(80)`?, pincode `varchar(10)`?, mobile `varchar(15)`?, gstin `varchar(15)`?, csc_id `varchar(40)`?, emitra_kiosk_code `varchar(40)`?, timezone `varchar(40)`, status `enum('active','inactive')`, created_at `datetime`, updated_at `datetime`, data_rev `bigint unsigned`

### statement_lines
**id** `bigint unsigned`, shop_id `bigint unsigned`, account_kind `enum('bank','wallet')`, account_id `bigint unsigned`, line_date `date`, amount_paise `bigint`, reference_no `varchar(100)`, description `varchar(255)`?, line_hash `char(64)`, matched_txn_id `bigint unsigned`?, created_by `bigint unsigned`?, created_at `datetime`

### stock_adjustments
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, product_id `bigint unsigned` → products, reason `enum`, qty_change `decimal(14,3)`, value_paise `bigint`, note `varchar(255)`?, status `enum('pending','approved','rejected')`, requested_by `bigint unsigned`?, approved_by `bigint unsigned`?, created_at `datetime`

### stock_count_items
**id** `bigint unsigned`, stock_count_id `bigint unsigned` → stock_counts, product_id `bigint unsigned` → products, system_qty `decimal(14,3)`, counted_qty `decimal(14,3)`

### stock_counts
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, status `enum('draft','submitted','approved','cancelled')`, counted_by `bigint unsigned`?, approved_by `bigint unsigned`?, note `varchar(255)`?, created_at `datetime`, approved_at `datetime`?

### supplier_ledger
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned`, supplier_id `bigint unsigned` → suppliers, txn_type `enum`, amount_paise `bigint`, balance_after_paise `bigint`, method `varchar(10)`?, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`

### supplier_payments
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, supplier_id `bigint unsigned` → suppliers, purchase_invoice_id `bigint unsigned`? → purchase_invoices, amount_paise `bigint`, method `enum('cash','upi','bank','wallet','cheque','other')`, bank_account_id `bigint unsigned`? → bank_accounts, reference_no `varchar(80)`?, status `enum('posted','reversed')`, paid_by `bigint unsigned`?, paid_at `datetime`

### suppliers
**id** `bigint unsigned`, uuid `char(36)`, shop_id `bigint unsigned` → shops, name `varchar(150)`, contact_person `varchar(120)`?, mobile `varchar(15)`?, address `varchar(300)`?, gstin `varchar(15)`?, payment_terms_days `int`, opening_balance_paise `bigint`, balance_paise `bigint`, notes `varchar(500)`?, is_active `tinyint(1)`, version `int unsigned`, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?

### tax_configurations
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, name `varchar(60)`, gst_rate_bp `int`, cess_rate_bp `int`, is_inclusive `tinyint(1)`, is_active `tinyint(1)`

### tax_transaction_details
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, source_type `enum('sale','purchase','sales_return','purchase_return')`, source_id `bigint unsigned`, hsn_code `varchar(10)`?, taxable_paise `bigint`, cgst_paise `bigint`, sgst_paise `bigint`, igst_paise `bigint`, cess_paise `bigint`, rate_bp `int`, created_at `datetime`

### unit_conversions
**id** `bigint unsigned`, product_id `bigint unsigned` → products, from_unit_id `bigint unsigned` → product_units, base_qty `decimal(14,3)`

### user_permission_overrides
**user_id** `bigint unsigned` → users, **shop_id** `bigint unsigned` → shops, **permission_id** `bigint unsigned` → permissions, effect `enum('allow','deny')`

### user_sessions
**id** `bigint unsigned`, user_id `bigint unsigned` → users, shop_id `bigint unsigned`? → shops, device_id `bigint unsigned`? → devices, token_hash `char(64)`, ip_address `varchar(45)`?, user_agent `varchar(300)`?, expires_at `datetime`, revoked_at `datetime`?, created_at `datetime`

### users
**id** `bigint unsigned`, organization_id `bigint unsigned` → organizations, name `varchar(150)`, mobile `varchar(15)`, email `varchar(190)`?, password_hash `varchar(255)`?, pin_hash `varchar(255)`?, photo_url `varchar(500)`?, preferred_language `enum('hi','en')`, ui_mode `enum('simple','advanced')`, failed_login_count `int unsigned`, locked_until `datetime`?, last_login_at `datetime`?, status `enum('active','inactive','locked')`, created_at `datetime`, updated_at `datetime`, deleted_at `datetime`?, must_change_password `tinyint(1)`

### v_customer_dues
shop_id `bigint unsigned`, customer_id `bigint unsigned`, name `varchar(150)`, name_hi `varchar(150)`?, mobile `varchar(15)`?, village `varchar(120)`?, balance_paise `bigint`, credit_limit_paise `bigint`

### v_daily_sales
shop_id `bigint unsigned`, business_date `date`?, bills `bigint`, sales_paise `decimal(41,0)`?, cost_paise `decimal(41,0)`?, gross_profit_paise `decimal(42,0)`?, credit_paise `decimal(41,0)`?

### v_low_stock
shop_id `bigint unsigned`, product_id `bigint unsigned`, name_hi `varchar(150)`, qty_on_hand `decimal(14,3)`, min_stock `decimal(14,3)`, base_unit_code `varchar(20)`

### v_pending_services
shop_id `bigint unsigned`, id `bigint unsigned`, job_no `varchar(30)`, applicant_name `varchar(150)`, applicant_mobile `varchar(15)`?, service_name `varchar(150)`, status `enum`, followup_date `date`?, balance_paise `bigint`

### wallet_accounts
**id** `bigint unsigned`, shop_id `bigint unsigned` → shops, provider_id `bigint unsigned`? → banking_providers, name `varchar(100)`, opening_balance_paise `bigint`, balance_paise `bigint`, low_balance_alert_paise `bigint`, is_active `tinyint(1)`, version `int unsigned`

### wallet_transactions
**id** `bigint unsigned`, uuid `char(36)`, wallet_account_id `bigint unsigned` → wallet_accounts, txn_type `enum`, amount_paise `bigint`, balance_after_paise `bigint`, ref_type `varchar(40)`?, ref_id `bigint unsigned`?, note `varchar(255)`?, created_by `bigint unsigned`?, created_at `datetime`, is_reconciled `tinyint(1)`
