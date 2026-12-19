ALTER TABLE `orders` ADD `deposit_satang` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `auto_increase_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `on_time_streak` integer DEFAULT 0 NOT NULL;