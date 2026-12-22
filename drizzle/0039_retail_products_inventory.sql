CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`sku` text,
	`barcode` text,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`price_satang` integer NOT NULL,
	`cost_satang` integer,
	`unit` text DEFAULT 'ชิ้น' NOT NULL,
	`image_url` text,
	`is_active` integer DEFAULT true NOT NULL,
	`track_stock` integer DEFAULT true NOT NULL,
	`stock_qty` integer DEFAULT 0 NOT NULL,
	`low_stock_threshold` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `products_shop_active_idx` ON `products` (`shop_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `products_shop_category_idx` ON `products` (`shop_id`,`category`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_shop_sku_unique` ON `products` (`shop_id`,`sku`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_shop_barcode_unique` ON `products` (`shop_id`,`barcode`);--> statement-breakpoint
CREATE TABLE `inventory_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`product_id` text NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`type` text NOT NULL,
	`qty_delta` integer NOT NULL,
	`balance_after` integer NOT NULL,
	`unit_cost_satang` integer,
	`order_id` text,
	`order_item_id` text,
	`note` text,
	`performed_by` text,
	`idempotency_key` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_movements_idempotencyKey_unique` ON `inventory_movements` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `inventory_movements_shop_created_idx` ON `inventory_movements` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inventory_movements_product_created_idx` ON `inventory_movements` (`product_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `inventory_movements_order_idx` ON `inventory_movements` (`order_id`);--> statement-breakpoint
ALTER TABLE `shops` ADD `retail_allowed_by_admin` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `retail_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `sale_type` text DEFAULT 'food' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `line_kind` text DEFAULT 'menu' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_items` ADD `ref_id` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `metadata_json` text;