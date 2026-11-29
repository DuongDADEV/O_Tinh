-- CreateTable
CREATE TABLE `products` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `product_code` VARCHAR(10) NOT NULL,
    `slug` VARCHAR(100) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `product_type` ENUM('single', 'combo') NOT NULL,
    `price` DECIMAL(12, 0) NOT NULL,
    `original_price` DECIMAL(12, 0) NULL,
    `status` ENUM('draft', 'selling', 'coming_soon', 'hidden') NOT NULL DEFAULT 'draft',
    `delivery_url` VARCHAR(500) NULL,
    `commission_rate_override` DECIMAL(5, 4) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `products_product_code_key`(`product_code`),
    UNIQUE INDEX `products_slug_key`(`slug`),
    INDEX `products_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bundle_items` (
    `bundle_id` INTEGER NOT NULL,
    `product_id` INTEGER NOT NULL,

    INDEX `bundle_items_product_id_idx`(`product_id`),
    PRIMARY KEY (`bundle_id`, `product_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `customers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(254) NOT NULL,
    `full_name` VARCHAR(100) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `marketing_opt_in` BOOLEAN NOT NULL DEFAULT false,
    `opt_in_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `customers_email_key`(`email`),
    INDEX `customers_phone_idx`(`phone`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_code` BIGINT UNSIGNED NOT NULL,
    `customer_id` INTEGER NOT NULL,
    `buyer_name` VARCHAR(100) NOT NULL,
    `buyer_email` VARCHAR(254) NOT NULL,
    `buyer_phone` VARCHAR(20) NULL,
    `subtotal` DECIMAL(12, 0) NOT NULL,
    `discount_amount` DECIMAL(12, 0) NOT NULL DEFAULT 0,
    `total_amount` DECIMAL(12, 0) NOT NULL,
    `payment_status` ENUM('pending', 'paid', 'failed', 'expired', 'cancelled', 'refunded', 'partially_refunded') NOT NULL DEFAULT 'pending',
    `order_status` ENUM('new', 'delivered', 'delivery_failed', 'cancelled') NOT NULL DEFAULT 'new',
    `affiliate_id` INTEGER NULL,
    `affiliate_click_id` INTEGER NULL,
    `attribution_type` ENUM('none', 'external_referral', 'self_purchase') NOT NULL DEFAULT 'none',
    `match_email` BOOLEAN NOT NULL DEFAULT false,
    `match_phone` BOOLEAN NOT NULL DEFAULT false,
    `commission_rate_snapshot` DECIMAL(5, 4) NULL,
    `ip_hash` CHAR(64) NULL,
    `is_test` BOOLEAN NOT NULL DEFAULT false,
    `source` ENUM('web', 'legacy_sheet') NOT NULL DEFAULT 'web',
    `delivered_at` DATETIME(3) NULL,
    `delivery_attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(500) NULL,
    `paid_at` DATETIME(3) NULL,
    `paid_at_estimated` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `orders_order_code_key`(`order_code`),
    INDEX `orders_customer_id_idx`(`customer_id`),
    INDEX `orders_affiliate_id_paid_at_idx`(`affiliate_id`, `paid_at`),
    INDEX `orders_affiliate_id_ip_hash_created_at_idx`(`affiliate_id`, `ip_hash`, `created_at`),
    INDEX `orders_payment_status_created_at_idx`(`payment_status`, `created_at`),
    INDEX `orders_affiliate_click_id_idx`(`affiliate_click_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `product_id` INTEGER NOT NULL,
    `product_code` VARCHAR(10) NOT NULL,
    `product_name` VARCHAR(150) NOT NULL,
    `product_type` ENUM('single', 'combo') NOT NULL,
    `unit_price` DECIMAL(12, 0) NOT NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `subtotal` DECIMAL(12, 0) NOT NULL,

    INDEX `order_items_order_id_idx`(`order_id`),
    INDEX `order_items_product_id_idx`(`product_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `provider` ENUM('payos') NOT NULL DEFAULT 'payos',
    `payment_link_id` VARCHAR(64) NULL,
    `checkout_url` VARCHAR(500) NULL,
    `amount` DECIMAL(12, 0) NOT NULL,
    `status` ENUM('created', 'paid', 'expired', 'cancelled', 'failed') NOT NULL DEFAULT 'created',
    `transaction_reference` VARCHAR(100) NULL,
    `counter_account_masked` VARCHAR(50) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payments_payment_link_id_key`(`payment_link_id`),
    UNIQUE INDEX `payments_transaction_reference_key`(`transaction_reference`),
    INDEX `payments_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payment_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `provider` ENUM('payos') NOT NULL DEFAULT 'payos',
    `event_key` CHAR(64) NOT NULL,
    `order_code` BIGINT UNSIGNED NULL,
    `signature_valid` BOOLEAN NOT NULL,
    `payload` JSON NOT NULL,
    `result` VARCHAR(50) NULL,
    `received_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `processed_at` DATETIME(3) NULL,

    UNIQUE INDEX `payment_events_event_key_key`(`event_key`),
    INDEX `payment_events_order_code_idx`(`order_code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refunds` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `order_id` INTEGER NOT NULL,
    `amount` DECIMAL(12, 0) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `status` ENUM('requested', 'done', 'rejected') NOT NULL DEFAULT 'requested',
    `bank_reference` VARCHAR(100) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `done_at` DATETIME(3) NULL,

    INDEX `refunds_order_id_idx`(`order_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(254) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('admin', 'affiliate') NOT NULL,
    `status` ENUM('active', 'locked') NOT NULL DEFAULT 'active',
    `last_login_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `ip_hash` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `user_sessions_token_hash_key`(`token_hash`),
    INDEX `user_sessions_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliates` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `affiliate_code` VARCHAR(20) NOT NULL,
    `full_name` VARCHAR(100) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `bank_name` VARCHAR(100) NULL,
    `bank_account_enc` VARCHAR(255) NULL,
    `bank_account_last4` CHAR(4) NULL,
    `bank_owner` VARCHAR(100) NULL,
    `rate_single_override` DECIMAL(5, 4) NULL,
    `rate_combo_override` DECIMAL(5, 4) NULL,
    `status` ENUM('pending', 'approved', 'locked', 'rejected') NOT NULL DEFAULT 'pending',
    `approved_at` DATETIME(3) NULL,
    `approved_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `affiliates_user_id_key`(`user_id`),
    UNIQUE INDEX `affiliates_affiliate_code_key`(`affiliate_code`),
    INDEX `affiliates_email_idx`(`email`),
    INDEX `affiliates_phone_idx`(`phone`),
    INDEX `affiliates_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `affiliate_clicks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `click_id` CHAR(26) NOT NULL,
    `affiliate_id` INTEGER NOT NULL,
    `landing_page` VARCHAR(500) NOT NULL,
    `product_code` VARCHAR(10) NULL,
    `referrer` VARCHAR(500) NULL,
    `ip_hash` CHAR(64) NULL,
    `ua_hash` CHAR(64) NULL,
    `clicked_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `affiliate_clicks_click_id_key`(`click_id`),
    INDEX `affiliate_clicks_affiliate_id_clicked_at_idx`(`affiliate_id`, `clicked_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `commissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `affiliate_id` INTEGER NOT NULL,
    `order_id` INTEGER NOT NULL,
    `attribution_type` ENUM('none', 'external_referral', 'self_purchase') NOT NULL,
    `order_amount` DECIMAL(12, 0) NOT NULL,
    `commission_rate` DECIMAL(5, 4) NOT NULL,
    `commission_amount` DECIMAL(12, 0) NOT NULL,
    `status` ENUM('pending', 'approved', 'paid', 'reversed') NOT NULL DEFAULT 'pending',
    `available_at` DATETIME(3) NOT NULL,
    `payout_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `approved_at` DATETIME(3) NULL,
    `paid_at` DATETIME(3) NULL,
    `reversed_at` DATETIME(3) NULL,
    `reversal_reason` VARCHAR(500) NULL,

    UNIQUE INDEX `commissions_order_id_key`(`order_id`),
    INDEX `commissions_affiliate_id_status_idx`(`affiliate_id`, `status`),
    INDEX `commissions_status_available_at_idx`(`status`, `available_at`),
    INDEX `commissions_payout_id_idx`(`payout_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `commission_adjustments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `commission_id` INTEGER NOT NULL,
    `refund_id` INTEGER NOT NULL,
    `amount` DECIMAL(12, 0) NOT NULL,
    `reason` VARCHAR(500) NOT NULL,
    `payout_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `commission_adjustments_refund_id_key`(`refund_id`),
    INDEX `commission_adjustments_commission_id_idx`(`commission_id`),
    INDEX `commission_adjustments_payout_id_idx`(`payout_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payouts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `payout_code` VARCHAR(20) NOT NULL,
    `affiliate_id` INTEGER NOT NULL,
    `amount` DECIMAL(12, 0) NOT NULL,
    `tax_withheld` DECIMAL(12, 0) NOT NULL DEFAULT 0,
    `bank_name` VARCHAR(100) NOT NULL,
    `bank_account_enc` VARCHAR(255) NOT NULL,
    `bank_owner` VARCHAR(100) NOT NULL,
    `status` ENUM('draft', 'approved', 'paid', 'cancelled') NOT NULL DEFAULT 'draft',
    `transaction_reference` VARCHAR(100) NULL,
    `note` VARCHAR(500) NULL,
    `created_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `paid_at` DATETIME(3) NULL,

    UNIQUE INDEX `payouts_payout_code_key`(`payout_code`),
    INDEX `payouts_affiliate_id_status_idx`(`affiliate_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `risk_alerts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `affiliate_id` INTEGER NOT NULL,
    `rule_code` VARCHAR(50) NOT NULL,
    `ip_hash` CHAR(64) NOT NULL,
    `window_date` DATE NOT NULL,
    `order_count` INTEGER NOT NULL,
    `order_ids` JSON NOT NULL,
    `status` ENUM('open', 'reviewed_ok', 'reviewed_suspicious', 'dismissed') NOT NULL DEFAULT 'open',
    `reviewed_by_id` INTEGER NULL,
    `reviewed_at` DATETIME(3) NULL,
    `review_note` VARCHAR(1000) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `risk_alerts_status_idx`(`status`),
    UNIQUE INDEX `risk_alerts_affiliate_id_rule_code_ip_hash_window_date_key`(`affiliate_id`, `rule_code`, `ip_hash`, `window_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `settings` (
    `setting_key` VARCHAR(64) NOT NULL,
    `setting_value` VARCHAR(500) NOT NULL,
    `value_type` ENUM('string', 'integer', 'decimal', 'boolean') NOT NULL,
    `description` VARCHAR(255) NULL,
    `updated_by_id` INTEGER NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`setting_key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `actor_user_id` INTEGER NULL,
    `action` VARCHAR(64) NOT NULL,
    `entity` VARCHAR(64) NOT NULL,
    `entity_id` VARCHAR(64) NOT NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `ip_hash` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entity_entity_id_idx`(`entity`, `entity_id`),
    INDEX `audit_logs_actor_user_id_created_at_idx`(`actor_user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `bundle_items` ADD CONSTRAINT `bundle_items_bundle_id_fkey` FOREIGN KEY (`bundle_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bundle_items` ADD CONSTRAINT `bundle_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_affiliate_click_id_fkey` FOREIGN KEY (`affiliate_click_id`) REFERENCES `affiliate_clicks`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_sessions` ADD CONSTRAINT `user_sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliates` ADD CONSTRAINT `affiliates_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliates` ADD CONSTRAINT `affiliates_approved_by_id_fkey` FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `affiliate_clicks` ADD CONSTRAINT `affiliate_clicks_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commissions` ADD CONSTRAINT `commissions_payout_id_fkey` FOREIGN KEY (`payout_id`) REFERENCES `payouts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commission_adjustments` ADD CONSTRAINT `commission_adjustments_commission_id_fkey` FOREIGN KEY (`commission_id`) REFERENCES `commissions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commission_adjustments` ADD CONSTRAINT `commission_adjustments_refund_id_fkey` FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `commission_adjustments` ADD CONSTRAINT `commission_adjustments_payout_id_fkey` FOREIGN KEY (`payout_id`) REFERENCES `payouts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payouts` ADD CONSTRAINT `payouts_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payouts` ADD CONSTRAINT `payouts_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `risk_alerts` ADD CONSTRAINT `risk_alerts_affiliate_id_fkey` FOREIGN KEY (`affiliate_id`) REFERENCES `affiliates`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `risk_alerts` ADD CONSTRAINT `risk_alerts_reviewed_by_id_fkey` FOREIGN KEY (`reviewed_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `settings` ADD CONSTRAINT `settings_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_user_id_fkey` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

