CREATE TABLE `pos_shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`opened_by` text,
	`opened_at` text NOT NULL,
	`opening_float_satang` integer DEFAULT 0 NOT NULL,
	`closed_by` text,
	`closed_at` text,
	`expected_cash_satang` integer,
	`counted_cash_satang` integer,
	`variance_satang` integer,
	`status` text DEFAULT 'open' NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `pos_shifts_shop_opened_idx` ON `pos_shifts` (`shop_id`,`opened_at`);--> statement-breakpoint
CREATE INDEX `pos_shifts_shop_status_idx` ON `pos_shifts` (`shop_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `pos_shifts_open_shop_unique` ON `pos_shifts` (`shop_id`) WHERE "pos_shifts"."status" = 'open';--> statement-breakpoint
CREATE TABLE `order_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`order_id` text NOT NULL,
	`method` text NOT NULL,
	`amount_satang` integer NOT NULL,
	`shift_id` text,
	`reference` text,
	`performed_by` text,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`idempotency_key` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shift_id`) REFERENCES `pos_shifts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_payments_idempotency_key_unique` ON `order_payments` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `order_payments_shop_created_idx` ON `order_payments` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `order_payments_order_idx` ON `order_payments` (`order_id`);--> statement-breakpoint
CREATE INDEX `order_payments_shift_idx` ON `order_payments` (`shift_id`);--> statement-breakpoint
CREATE TABLE `order_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`order_id` text NOT NULL,
	`amount_satang` integer NOT NULL,
	`reason` text NOT NULL,
	`method` text NOT NULL,
	`shift_id` text,
	`performed_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shift_id`) REFERENCES `pos_shifts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `order_refunds_shop_created_idx` ON `order_refunds` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `order_refunds_order_idx` ON `order_refunds` (`order_id`);--> statement-breakpoint
CREATE INDEX `order_refunds_shift_idx` ON `order_refunds` (`shift_id`);--> statement-breakpoint
ALTER TABLE `orders` ADD `discount_satang` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `shift_id` text REFERENCES `pos_shifts`(`id`) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
CREATE INDEX `orders_shop_shift_idx` ON `orders` (`shop_id`,`shift_id`);
