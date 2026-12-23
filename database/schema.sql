-- ============================================================================
-- ORLIVA (অরলিভা) — Production MySQL / MariaDB Schema
-- Target: PutulHost PRO 5GB cPanel Hosting (MySQL 8.0+ / MariaDB 10.3+)
-- Charset: utf8mb4_unicode_ci (Full Bengali & Emoji Unicode support)
-- Safe for phpMyAdmin import & idempotent CLI execution
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Schema Migration Registry
CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `checksum` VARCHAR(64) NOT NULL,
  `applied_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Users (Customers & Staff Identities — Independent Password Auth)
CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(128) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `full_name` VARCHAR(191) NOT NULL,
  `password_hash` VARCHAR(255) NULL,
  `password_salt` VARCHAR(128) NULL,
  `password_algo` VARCHAR(32) NOT NULL DEFAULT 'scrypt-v1',
  `password_claim_required` TINYINT(1) NOT NULL DEFAULT 0,
  `email_verified` TINYINT(1) NOT NULL DEFAULT 1,
  `user_type` ENUM('customer', 'staff') NOT NULL DEFAULT 'customer',
  `customer_type` ENUM('new', 'regular', 'vip', 'repeat', 'high_risk', 'blocked') NOT NULL DEFAULT 'new',
  `district` VARCHAR(100) NULL,
  `address` TEXT NULL,
  `alt_phone` VARCHAR(32) NULL,
  `total_orders` INT NOT NULL DEFAULT 0,
  `delivered_orders` INT NOT NULL DEFAULT 0,
  `cancelled_orders` INT NOT NULL DEFAULT 0,
  `returned_orders` INT NOT NULL DEFAULT 0,
  `total_spending` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `manual_risk_note` TEXT NULL,
  `blocked` TINYINT(1) NOT NULL DEFAULT 0,
  `blocked_reason` VARCHAR(255) NULL,
  `blocked_at` DATETIME(3) NULL,
  `first_purchase_at` DATETIME(3) NULL,
  `last_purchase_at` DATETIME(3) NULL,
  `legacy_firebase_uid` VARCHAR(128) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_phone` (`phone`),
  KEY `idx_users_type` (`user_type`, `customer_type`),
  KEY `idx_users_legacy_uid` (`legacy_firebase_uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Admins & Staff Roles (RBAC)
CREATE TABLE IF NOT EXISTS `admins` (
  `id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `display_name` VARCHAR(191) NOT NULL,
  `role` ENUM('super_admin', 'order_manager', 'inventory_manager', 'accountant', 'customer_support') NOT NULL DEFAULT 'customer_support',
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `two_factor_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `permissions_json` LONGTEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_admins_user_id` (`user_id`),
  UNIQUE KEY `uq_admins_email` (`email`),
  KEY `idx_admins_role_active` (`role`, `active`),
  CONSTRAINT `fk_admins_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Customer Saved Addresses
CREATE TABLE IF NOT EXISTS `customer_addresses` (
  `id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `label` VARCHAR(64) NOT NULL DEFAULT 'Home',
  `full_name` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NOT NULL,
  `district` VARCHAR(100) NOT NULL,
  `upazila` VARCHAR(100) NOT NULL,
  `address` TEXT NOT NULL,
  `is_default` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_addresses_user` (`user_id`),
  CONSTRAINT `fk_addresses_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Categories
CREATE TABLE IF NOT EXISTS `categories` (
  `id` VARCHAR(128) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `slug` VARCHAR(191) NOT NULL,
  `image_url` TEXT NULL,
  `description` TEXT NULL,
  `subcategories_json` LONGTEXT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `show_on_homepage` TINYINT(1) NOT NULL DEFAULT 1,
  `display_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_categories_slug` (`slug`),
  KEY `idx_categories_active_order` (`active`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Suppliers
CREATE TABLE IF NOT EXISTS `suppliers` (
  `id` VARCHAR(128) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `company_name` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NOT NULL,
  `address` TEXT NULL,
  `products_supplied` TEXT NULL,
  `total_purchase_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `outstanding_payment` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_suppliers_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Products (Public Catalog + Bilingual EN/BN Data)
CREATE TABLE IF NOT EXISTS `products` (
  `id` VARCHAR(128) NOT NULL,
  `sku` VARCHAR(128) NOT NULL,
  `barcode` VARCHAR(128) NULL,
  `slug` VARCHAR(191) NULL,
  `name` VARCHAR(255) NOT NULL,
  `name_bn` VARCHAR(255) NULL,
  `title` VARCHAR(255) NULL,
  `title_bn` VARCHAR(255) NULL,
  `brand` VARCHAR(150) NOT NULL,
  `category` VARCHAR(150) NOT NULL,
  `category_id` VARCHAR(128) NULL,
  `product_type` VARCHAR(120) NULL,
  `regular_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `selling_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `discount_price` DECIMAL(12,2) NULL,
  `current_stock` INT NOT NULL DEFAULT 0,
  `min_stock_alert` INT NOT NULL DEFAULT 5,
  `batch_number` VARCHAR(128) NULL,
  `manufacturing_date` VARCHAR(32) NULL,
  `expiry_date` VARCHAR(32) NULL,
  `size` VARCHAR(100) NULL,
  `country_of_origin` VARCHAR(100) NULL,
  `image_url` TEXT NOT NULL,
  `gallery_json` LONGTEXT NULL,
  `short_description` TEXT NULL,
  `short_description_bn` TEXT NULL,
  `description` LONGTEXT NULL,
  `description_bn` LONGTEXT NULL,
  `ingredients` LONGTEXT NULL,
  `ingredients_bn` LONGTEXT NULL,
  `benefits` LONGTEXT NULL,
  `benefits_bn` LONGTEXT NULL,
  `how_to_use` LONGTEXT NULL,
  `how_to_use_bn` LONGTEXT NULL,
  `tags_json` LONGTEXT NULL,
  `localized_payload_json` LONGTEXT NULL,
  `research_meta_json` LONGTEXT NULL,
  `rating` DECIMAL(3,2) NOT NULL DEFAULT 5.00,
  `review_count` INT NOT NULL DEFAULT 0,
  `featured` TINYINT(1) NOT NULL DEFAULT 0,
  `best_seller` TINYINT(1) NOT NULL DEFAULT 0,
  `new_arrival` TINYINT(1) NOT NULL DEFAULT 0,
  `trending` TINYINT(1) NOT NULL DEFAULT 0,
  `seo_title` VARCHAR(255) NULL,
  `seo_description` TEXT NULL,
  `translation_status` VARCHAR(64) NULL DEFAULT 'not_translated',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_products_sku` (`sku`),
  KEY `idx_products_category` (`category`),
  KEY `idx_products_flags` (`featured`, `best_seller`, `new_arrival`, `trending`),
  KEY `idx_products_stock` (`current_stock`, `min_stock_alert`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Product Variants
CREATE TABLE IF NOT EXISTS `product_variants` (
  `id` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `size` VARCHAR(100) NULL,
  `color` VARCHAR(100) NULL,
  `sku` VARCHAR(128) NULL,
  `stock` INT NOT NULL DEFAULT 0,
  `price_override` DECIMAL(12,2) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_variants_product` (`product_id`),
  CONSTRAINT `fk_variants_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Product Costing (STRICTLY STAFF-ONLY — Never exposed on public endpoints)
CREATE TABLE IF NOT EXISTS `product_costing` (
  `product_id` VARCHAR(128) NOT NULL,
  `purchase_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `supplier_id` VARCHAR(128) NULL,
  `supplier_name` VARCHAR(191) NULL,
  `updated_by` VARCHAR(191) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`product_id`),
  KEY `idx_costing_supplier` (`supplier_id`),
  CONSTRAINT `fk_costing_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Inventory State (Row-locked authoritative stock tracking)
CREATE TABLE IF NOT EXISTS `inventory` (
  `product_id` VARCHAR(128) NOT NULL,
  `sku` VARCHAR(128) NOT NULL,
  `physical_stock` INT NOT NULL DEFAULT 0,
  `reserved_stock` INT NOT NULL DEFAULT 0,
  `min_stock_alert` INT NOT NULL DEFAULT 5,
  `last_movement_at` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`product_id`),
  UNIQUE KEY `uq_inventory_sku` (`sku`),
  CONSTRAINT `fk_inventory_product` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Stock Movements (Immutable Inventory Audit Ledger)
CREATE TABLE IF NOT EXISTS `stock_movements` (
  `id` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `sku` VARCHAR(128) NOT NULL,
  `movement_type` ENUM('stock_in', 'order_deduction', 'cancel_restore', 'return_restore', 'adjustment') NOT NULL,
  `quantity_delta` INT NOT NULL,
  `previous_stock` INT NOT NULL,
  `new_stock` INT NOT NULL,
  `unit_purchase_price` DECIMAL(12,2) NULL,
  `batch_number` VARCHAR(128) NULL,
  `supplier_name` VARCHAR(191) NULL,
  `order_id` VARCHAR(128) NULL,
  `reason` VARCHAR(255) NOT NULL,
  `performed_by` VARCHAR(191) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_stock_movements_product_date` (`product_id`, `created_at`),
  KEY `idx_stock_movements_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Purchase Orders & Line Items
CREATE TABLE IF NOT EXISTS `purchase_orders` (
  `id` VARCHAR(128) NOT NULL,
  `po_number` VARCHAR(64) NULL,
  `supplier_id` VARCHAR(128) NOT NULL,
  `supplier_name` VARCHAR(191) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 0,
  `unit_cost` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_cost` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `paid_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `due_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `batch_number` VARCHAR(128) NOT NULL,
  `status` ENUM('pending', 'partial', 'paid') NOT NULL DEFAULT 'pending',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_po_supplier` (`supplier_id`),
  KEY `idx_po_product` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `purchase_order_items` (
  `id` VARCHAR(128) NOT NULL,
  `purchase_order_id` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `quantity` INT NOT NULL DEFAULT 0,
  `unit_cost` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_cost` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `batch_number` VARCHAR(128) NULL,
  PRIMARY KEY (`id`),
  KEY `idx_poi_po` (`purchase_order_id`),
  CONSTRAINT `fk_poi_po` FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Coupons
CREATE TABLE IF NOT EXISTS `coupons` (
  `id` VARCHAR(128) NOT NULL,
  `code` VARCHAR(64) NOT NULL,
  `type` ENUM('percentage', 'fixed', 'free_delivery') NOT NULL,
  `value` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `min_order_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `usage_count` INT NOT NULL DEFAULT 0,
  `expires_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_coupons_code` (`code`),
  KEY `idx_coupons_active` (`active`, `expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. Shipping Settings
CREATE TABLE IF NOT EXISTS `shipping_settings` (
  `id` VARCHAR(64) NOT NULL DEFAULT 'default',
  `inside_dhaka_charge` DECIMAL(12,2) NOT NULL DEFAULT 70.00,
  `outside_dhaka_charge` DECIMAL(12,2) NOT NULL DEFAULT 130.00,
  `express_dhaka_charge` DECIMAL(12,2) NOT NULL DEFAULT 140.00,
  `free_delivery_threshold` DECIMAL(12,2) NOT NULL DEFAULT 5000.00,
  `cod_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `cod_advance_payment_required` TINYINT(1) NOT NULL DEFAULT 1,
  `cod_advance_number` VARCHAR(32) NULL,
  `cod_advance_instruction` TEXT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. Orders
CREATE TABLE IF NOT EXISTS `orders` (
  `id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `user_id` VARCHAR(128) NULL,
  `customer_id` VARCHAR(128) NULL,
  `customer_name` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NOT NULL,
  `alt_phone` VARCHAR(32) NULL,
  `district` VARCHAR(100) NOT NULL,
  `upazila` VARCHAR(100) NOT NULL,
  `address` TEXT NOT NULL,
  `delivery_method` ENUM('inside_dhaka', 'outside_dhaka', 'express_dhaka') NOT NULL,
  `payment_method` ENUM('cod', 'bkash', 'nagad', 'card', 'internet_banking', 'mfs_other', 'online_gateway') NOT NULL,
  `payment_status` VARCHAR(48) NOT NULL DEFAULT 'pending',
  `payment_purpose` VARCHAR(48) NULL,
  `advance_payment_required` TINYINT(1) NOT NULL DEFAULT 0,
  `required_advance_amount` DECIMAL(12,2) NULL,
  `advance_payment_status` VARCHAR(48) NULL,
  `advance_paid_amount` DECIMAL(12,2) NULL,
  `remaining_cod_amount` DECIMAL(12,2) NULL,
  `payment_id` VARCHAR(128) NULL,
  `payment_submission_id` VARCHAR(128) NULL,
  `merchant_invoice` VARCHAR(128) NULL,
  `gateway_name` VARCHAR(48) NULL,
  `verified_transaction_id` VARCHAR(128) NULL,
  `paid_at` DATETIME(3) NULL,
  `status` VARCHAR(48) NOT NULL DEFAULT 'new',
  `subtotal` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `discount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `delivery_charge` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cogs_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `coupon_code` VARCHAR(64) NULL,
  `courier_name` VARCHAR(48) NULL,
  `courier_tracking_id` VARCHAR(128) NULL,
  `courier_status` VARCHAR(64) NULL,
  `courier_mode` VARCHAR(32) NULL,
  `stock_deducted` TINYINT(1) NOT NULL DEFAULT 0,
  `stock_reserved` TINYINT(1) NOT NULL DEFAULT 0,
  `stock_finalized` TINYINT(1) NOT NULL DEFAULT 0,
  `order_notes` TEXT NULL,
  `source` VARCHAR(48) NOT NULL DEFAULT 'storefront_checkout',
  `is_simulated` TINYINT(1) NOT NULL DEFAULT 0,
  `guest_cancel_token_hash` VARCHAR(128) NULL,
  `activity_log_json` LONGTEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_orders_order_number` (`order_number`),
  KEY `idx_orders_user_created` (`user_id`, `created_at`),
  KEY `idx_orders_customer_phone` (`phone`),
  KEY `idx_orders_status_date` (`status`, `created_at`),
  KEY `idx_orders_payment_status` (`payment_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 16. Order Items
CREATE TABLE IF NOT EXISTS `order_items` (
  `id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `sku` VARCHAR(128) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `name_bn` VARCHAR(255) NULL,
  `title` VARCHAR(255) NULL,
  `title_bn` VARCHAR(255) NULL,
  `brand` VARCHAR(150) NOT NULL,
  `image_url` TEXT NOT NULL,
  `quantity` INT NOT NULL,
  `unit_price` DECIMAL(12,2) NOT NULL,
  `unit_purchase_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `line_total` DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_order_items_order` (`order_id`),
  KEY `idx_order_items_product` (`product_id`),
  CONSTRAINT `fk_order_items_order` FOREIGN KEY (`order_id`) REFERENCES `orders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 17. Payments (Gateway & COD Authoritative Ledger)
CREATE TABLE IF NOT EXISTS `payments` (
  `id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `customer_id` VARCHAR(128) NULL,
  `customer_name` VARCHAR(191) NOT NULL,
  `customer_phone` VARCHAR(32) NULL,
  `user_id` VARCHAR(128) NULL,
  `gateway_name` VARCHAR(48) NOT NULL DEFAULT 'cod',
  `method` VARCHAR(48) NOT NULL DEFAULT 'cod',
  `merchant_invoice` VARCHAR(128) NULL,
  `transaction_id` VARCHAR(128) NULL,
  `gateway_reference` VARCHAR(191) NULL,
  `requested_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `verified_amount` DECIMAL(12,2) NULL,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'BDT',
  `payment_status` VARCHAR(48) NOT NULL DEFAULT 'pending',
  `order_status` VARCHAR(48) NOT NULL DEFAULT 'new',
  `mode` ENUM('sandbox', 'production', 'cod', 'manual') NOT NULL DEFAULT 'cod',
  `courier_settlement_ref` VARCHAR(128) NULL,
  `reconciled_manually` TINYINT(1) NOT NULL DEFAULT 0,
  `reconciled_by` VARCHAR(191) NULL,
  `reconciliation_reason` TEXT NULL,
  `verification_logs_json` LONGTEXT NULL,
  `gateway_response_json` LONGTEXT NULL,
  `initiated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `verified_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_payments_order` (`order_id`),
  KEY `idx_payments_status` (`payment_status`),
  KEY `idx_payments_txid` (`transaction_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 18. Manual Payment Submissions (bKash / Nagad TrxID + Private Proof)
CREATE TABLE IF NOT EXISTS `manual_payment_submissions` (
  `id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `customer_id` VARCHAR(128) NULL,
  `user_id` VARCHAR(128) NULL,
  `customer_name` VARCHAR(191) NOT NULL,
  `customer_phone` VARCHAR(32) NULL,
  `payment_method` ENUM('bkash', 'nagad') NOT NULL,
  `payment_purpose` VARCHAR(48) NULL,
  `delivery_method` VARCHAR(48) NULL,
  `sender_number` VARCHAR(32) NOT NULL,
  `receiving_number` VARCHAR(32) NOT NULL,
  `transaction_id` VARCHAR(128) NOT NULL,
  `normalized_transaction_id` VARCHAR(128) NOT NULL,
  `submitted_amount` DECIMAL(12,2) NOT NULL,
  `required_amount` DECIMAL(12,2) NULL,
  `required_advance_amount` DECIMAL(12,2) NULL,
  `remaining_cod_amount` DECIMAL(12,2) NULL,
  `order_amount` DECIMAL(12,2) NOT NULL,
  `currency` VARCHAR(16) NOT NULL DEFAULT 'BDT',
  `screenshot_url` TEXT NULL,
  `payment_status` ENUM('pending_verification', 'paid', 'rejected') NOT NULL DEFAULT 'pending_verification',
  `order_status` VARCHAR(48) NOT NULL DEFAULT 'awaiting_payment_verification',
  `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `verified_by` VARCHAR(128) NULL,
  `verified_by_email` VARCHAR(191) NULL,
  `verified_at` DATETIME(3) NULL,
  `rejected_by` VARCHAR(128) NULL,
  `rejected_at` DATETIME(3) NULL,
  `rejection_reason` TEXT NULL,
  `inventory_finalized` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_manual_trxid` (`payment_method`, `normalized_transaction_id`),
  KEY `idx_manual_order` (`order_id`),
  KEY `idx_manual_status` (`payment_status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 19. Payment Verifications Audit Trail
CREATE TABLE IF NOT EXISTS `payment_verifications` (
  `id` VARCHAR(128) NOT NULL,
  `payment_submission_id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `payment_method` ENUM('bkash', 'nagad') NOT NULL,
  `payment_purpose` VARCHAR(48) NULL,
  `transaction_id` VARCHAR(128) NOT NULL,
  `normalized_transaction_id` VARCHAR(128) NOT NULL,
  `sender_number` VARCHAR(32) NOT NULL,
  `receiving_number` VARCHAR(32) NOT NULL,
  `submitted_amount` DECIMAL(12,2) NOT NULL,
  `required_amount` DECIMAL(12,2) NULL,
  `remaining_cod_amount` DECIMAL(12,2) NULL,
  `order_amount` DECIMAL(12,2) NOT NULL,
  `decision` ENUM('verified', 'rejected') NOT NULL,
  `verified_by` VARCHAR(128) NOT NULL,
  `verified_by_email` VARCHAR(191) NULL,
  `admin_confirmed_actual_receipt` TINYINT(1) NOT NULL DEFAULT 0,
  `note` TEXT NULL,
  `rejection_reason` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_pv_submission` (`payment_submission_id`),
  KEY `idx_pv_order` (`order_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 20. Return & Exchange Requests
CREATE TABLE IF NOT EXISTS `return_requests` (
  `id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `user_id` VARCHAR(128) NULL,
  `type` ENUM('return', 'exchange') NOT NULL DEFAULT 'return',
  `reason` TEXT NOT NULL,
  `status` ENUM('pending', 'approved', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_returns_order` (`order_id`),
  KEY `idx_returns_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 21. Product Authenticity Serial Codes
CREATE TABLE IF NOT EXISTS `authenticity_serials` (
  `id` VARCHAR(128) NOT NULL,
  `code` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL,
  `product_image` TEXT NULL,
  `sku` VARCHAR(128) NOT NULL,
  `batch_number` VARCHAR(128) NOT NULL,
  `scan_count` INT NOT NULL DEFAULT 0,
  `flagged_suspicious` TINYINT(1) NOT NULL DEFAULT 0,
  `first_scanned_at` DATETIME(3) NULL,
  `last_scanned_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_serial_code` (`code`),
  KEY `idx_serial_product` (`product_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 22. Business Expenses
CREATE TABLE IF NOT EXISTS `expenses` (
  `id` VARCHAR(128) NOT NULL,
  `category` ENUM('product_purchase', 'advertising', 'courier', 'packaging', 'refunds', 'operations', 'other') NOT NULL DEFAULT 'operations',
  `title` VARCHAR(255) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `finalized` TINYINT(1) NOT NULL DEFAULT 0,
  `expense_date` DATE NOT NULL,
  `notes` TEXT NULL,
  `created_by` VARCHAR(191) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_expenses_date_cat` (`expense_date`, `category`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 23. Consolidated Sales Financial Records
CREATE TABLE IF NOT EXISTS `sales_financial_records` (
  `id` VARCHAR(128) NOT NULL,
  `order_id` VARCHAR(128) NOT NULL,
  `order_number` VARCHAR(64) NOT NULL,
  `order_date` DATETIME(3) NOT NULL,
  `gross_subtotal` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `delivery_charge` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `total_revenue` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cogs_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `gross_profit` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `payment_method` VARCHAR(48) NOT NULL,
  `payment_status` VARCHAR(48) NOT NULL,
  `order_status` VARCHAR(48) NOT NULL,
  `countable_sale` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_sfr_order` (`order_id`),
  KEY `idx_sfr_date_countable` (`order_date`, `countable_sale`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 24. Website Settings (CMS, Branding, Social, Policies, SEO, AI Toggle)
CREATE TABLE IF NOT EXISTS `website_settings` (
  `settings_key` VARCHAR(64) NOT NULL DEFAULT 'default',
  `brand_name` VARCHAR(191) NOT NULL DEFAULT 'ORLIVA',
  `hero_title` VARCHAR(255) NULL,
  `hero_subtitle` TEXT NULL,
  `announcement` TEXT NULL,
  `logo_url` TEXT NULL,
  `favicon_url` TEXT NULL,
  `seo_title` VARCHAR(255) NULL,
  `seo_description` TEXT NULL,
  `currency_code` VARCHAR(16) NOT NULL DEFAULT 'BDT',
  `currency_symbol` VARCHAR(16) NOT NULL DEFAULT '৳',
  `ai_features_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `settings_json` LONGTEXT NOT NULL,
  `advertising_settings_json` LONGTEXT NULL,
  `updated_by` VARCHAR(191) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`settings_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 25. Homepage Promotional Campaigns & Promo Image Slots (campaign_01..03)
CREATE TABLE IF NOT EXISTS `homepage_campaigns` (
  `id` VARCHAR(128) NOT NULL,
  `campaign_kind` ENUM('promo_slot', 'hero_campaign') NOT NULL DEFAULT 'promo_slot',
  `slot_id` VARCHAR(64) NULL,
  `campaign_name` VARCHAR(191) NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'published',
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `display_order` INT NOT NULL DEFAULT 0,
  `config_json` LONGTEXT NOT NULL,
  `published_snapshot_json` LONGTEXT NULL,
  `updated_by` VARCHAR(191) NULL,
  `published_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_campaigns_kind_order` (`campaign_kind`, `display_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 26. Landing Pages Builder Config
CREATE TABLE IF NOT EXISTS `landing_pages` (
  `id` VARCHAR(128) NOT NULL,
  `status` ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  `draft_json` LONGTEXT NOT NULL,
  `published_json` LONGTEXT NULL,
  `updated_by` VARCHAR(191) NULL,
  `published_at` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 27. Media Assets Index (Tracks ORLIVA_DATA_DIR Public & Private Files)
CREATE TABLE IF NOT EXISTS `media_assets` (
  `id` VARCHAR(128) NOT NULL,
  `scope` ENUM('public', 'private') NOT NULL DEFAULT 'public',
  `folder` VARCHAR(64) NOT NULL,
  `filename` VARCHAR(255) NOT NULL,
  `public_url` TEXT NULL,
  `relative_path` VARCHAR(512) NOT NULL,
  `mime_type` VARCHAR(128) NOT NULL,
  `byte_size` BIGINT NOT NULL DEFAULT 0,
  `sha256_hash` VARCHAR(64) NULL,
  `entity_type` VARCHAR(64) NULL,
  `entity_id` VARCHAR(128) NULL,
  `uploaded_by` VARCHAR(191) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_media_relpath` (`relative_path`(255)),
  KEY `idx_media_folder` (`scope`, `folder`),
  KEY `idx_media_entity` (`entity_type`, `entity_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 28. Courier Integrations & Operational Settings
CREATE TABLE IF NOT EXISTS `courier_integrations` (
  `id` VARCHAR(64) NOT NULL,
  `default_carrier` VARCHAR(32) NOT NULL DEFAULT 'steadfast',
  `operational_settings_json` LONGTEXT NOT NULL,
  `encrypted_credentials_json` LONGTEXT NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 29. Notifications & Telegram Delivery Ledger
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` VARCHAR(128) NOT NULL,
  `channel` ENUM('admin_feed', 'telegram', 'security_alert') NOT NULL DEFAULT 'admin_feed',
  `event_type` VARCHAR(64) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `message` TEXT NOT NULL,
  `target_module` VARCHAR(64) NULL,
  `target_submenu` VARCHAR(64) NULL,
  `entity_id` VARCHAR(128) NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `delivery_status` ENUM('pending', 'sent', 'failed') NOT NULL DEFAULT 'sent',
  `error_message` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_channel_read` (`channel`, `is_read`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 30. Product Reviews
CREATE TABLE IF NOT EXISTS `reviews` (
  `id` VARCHAR(128) NOT NULL,
  `product_id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NULL,
  `author_name` VARCHAR(191) NOT NULL,
  `rating` TINYINT NOT NULL DEFAULT 5,
  `comment` TEXT NOT NULL,
  `approved` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_reviews_product_approved` (`product_id`, `approved`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 31. Newsletter Subscribers
CREATE TABLE IF NOT EXISTS `newsletter_subscribers` (
  `id` VARCHAR(128) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `name` VARCHAR(191) NULL,
  `source` VARCHAR(64) NOT NULL DEFAULT 'footer',
  `subscribed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_newsletter_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 32. Audit Logs
CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` VARCHAR(128) NOT NULL,
  `actor_uid` VARCHAR(128) NOT NULL,
  `actor_email` VARCHAR(191) NOT NULL,
  `actor_role` VARCHAR(64) NOT NULL,
  `action` VARCHAR(255) NOT NULL,
  `target_collection` VARCHAR(128) NOT NULL,
  `target_id` VARCHAR(128) NOT NULL,
  `details` TEXT NULL,
  `ip_address` VARCHAR(80) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_audit_actor_date` (`actor_uid`, `created_at`),
  KEY `idx_audit_target` (`target_collection`, `target_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 33. Login History
CREATE TABLE IF NOT EXISTS `login_history` (
  `id` VARCHAR(128) NOT NULL,
  `uid` VARCHAR(128) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `display_name` VARCHAR(191) NOT NULL,
  `role` VARCHAR(64) NOT NULL,
  `status` VARCHAR(32) NOT NULL,
  `provider` VARCHAR(64) NULL,
  `two_factor_used` TINYINT(1) NOT NULL DEFAULT 0,
  `ip_address` VARCHAR(80) NULL,
  `event_type` VARCHAR(64) NULL,
  `user_agent` VARCHAR(512) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_login_history_uid_date` (`uid`, `created_at`),
  KEY `idx_login_history_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 34. Independent Authentication Sessions (HttpOnly Cookies + Revocation)
CREATE TABLE IF NOT EXISTS `auth_sessions` (
  `session_id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `csrf_token` VARCHAR(128) NOT NULL,
  `role` VARCHAR(64) NULL,
  `auth_scope` ENUM('customer', 'admin') NOT NULL DEFAULT 'customer',
  `two_factor_verified` TINYINT(1) NOT NULL DEFAULT 0,
  `device_label` VARCHAR(191) NULL,
  `browser` VARCHAR(100) NULL,
  `os` VARCHAR(100) NULL,
  `ip_address` VARCHAR(80) NULL,
  `host_origin` VARCHAR(255) NULL,
  `revoked` TINYINT(1) NOT NULL DEFAULT 0,
  `revoked_at` DATETIME(3) NULL,
  `revoked_reason` VARCHAR(191) NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `last_active_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`session_id`),
  UNIQUE KEY `uq_sessions_token_hash` (`token_hash`),
  KEY `idx_sessions_user_active` (`user_id`, `revoked`, `expires_at`),
  CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 35. Password Reset & Account Claim Tokens (SHA-256 hashed, Single-Use TTL)
CREATE TABLE IF NOT EXISTS `password_reset_tokens` (
  `id` VARCHAR(128) NOT NULL,
  `user_id` VARCHAR(128) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `purpose` ENUM('password_reset', 'migrated_account_claim') NOT NULL DEFAULT 'password_reset',
  `expires_at` DATETIME(3) NOT NULL,
  `used_at` DATETIME(3) NULL,
  `requested_ip` VARCHAR(80) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reset_token_hash` (`token_hash`),
  KEY `idx_reset_user_exp` (`user_id`, `expires_at`),
  CONSTRAINT `fk_reset_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 36. Two-Factor Authentication (Encrypted TOTP Secrets & Scrypt Recovery Codes)
CREATE TABLE IF NOT EXISTS `two_factor_auth` (
  `user_id` VARCHAR(128) NOT NULL,
  `enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `method` VARCHAR(32) NOT NULL DEFAULT 'totp',
  `encrypted_secret_json` LONGTEXT NULL,
  `pending_secret_json` LONGTEXT NULL,
  `recovery_codes_json` LONGTEXT NULL,
  `last_used_step` BIGINT NULL,
  `enrolled_at` DATETIME(3) NULL,
  `last_verified_at` DATETIME(3) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_2fa_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 37. Encrypted Application Configuration Store (Server-Side Preferences & Notification Config)
CREATE TABLE IF NOT EXISTS `app_secrets_config` (
  `config_key` VARCHAR(128) NOT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `encrypted` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_by` VARCHAR(191) NULL,
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`config_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
