CREATE TABLE `print_pricing_rules` (
	`shop_id` text PRIMARY KEY NOT NULL,
	`bw_price_satang_per_page` integer DEFAULT 100 NOT NULL,
	`color_price_satang_per_page` integer DEFAULT 500 NOT NULL,
	`a3_surcharge_satang` integer DEFAULT 0 NOT NULL,
	`a5_surcharge_satang` integer DEFAULT 0 NOT NULL,
	`letter_surcharge_satang` integer DEFAULT 0 NOT NULL,
	`double_sided_discount_percent` integer DEFAULT 0 NOT NULL,
	`minimum_charge_satang` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `page_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `price_satang` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `payment_status` text DEFAULT 'unpaid' NOT NULL;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `payment_method` text;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `order_id` text REFERENCES orders(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `paid_at` text;--> statement-breakpoint
ALTER TABLE `print_jobs` ADD `quote_locked_at` text;--> statement-breakpoint
CREATE INDEX `print_jobs_order_idx` ON `print_jobs` (`order_id`);