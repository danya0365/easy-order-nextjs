CREATE TABLE `customer_credit_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`credit_limit_satang` integer DEFAULT 0 NOT NULL,
	`due_days` integer DEFAULT 7 NOT NULL,
	`outstanding_satang` integer DEFAULT 0 NOT NULL,
	`note` text,
	`opened_by` text,
	`opened_at` text NOT NULL,
	`suspended_at` text,
	`suspended_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_credit_accounts_shop_customer_unique` ON `customer_credit_accounts` (`shop_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `customer_credit_accounts_shop_status_idx` ON `customer_credit_accounts` (`shop_id`,`status`);--> statement-breakpoint
CREATE TABLE `customer_credit_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_satang` integer NOT NULL,
	`balance_after_satang` integer NOT NULL,
	`order_id` text,
	`payment_id` text,
	`idempotency_key` text NOT NULL,
	`note` text,
	`actor_user_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`payment_id`) REFERENCES `tab_payments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_credit_ledger_idem_unique` ON `customer_credit_ledger` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `customer_credit_ledger_shop_created_idx` ON `customer_credit_ledger` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `customer_credit_ledger_customer_created_idx` ON `customer_credit_ledger` (`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `customer_credit_ledger_order_idx` ON `customer_credit_ledger` (`order_id`);--> statement-breakpoint
CREATE TABLE `tab_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`amount_satang` integer NOT NULL,
	`method` text NOT NULL,
	`receipt_no` text,
	`note` text,
	`performed_by` text NOT NULL,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tab_payments_shop_created_idx` ON `tab_payments` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `tab_payments_customer_created_idx` ON `tab_payments` (`customer_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `orders` ADD `due_at` text;