CREATE TABLE `rental_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'ps5' NOT NULL,
	`hourly_rate_satang` integer DEFAULT 0 NOT NULL,
	`overtime_rate_satang` integer,
	`billing_unit_minutes` integer DEFAULT 60 NOT NULL,
	`minimum_minutes` integer DEFAULT 60 NOT NULL,
	`grace_minutes` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `rental_resources_shop_active_idx` ON `rental_resources` (`shop_id`,`is_active`);--> statement-breakpoint
CREATE INDEX `rental_resources_shop_sort_idx` ON `rental_resources` (`shop_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `rental_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`customer_id` text,
	`customer_name` text,
	`customer_phone` text,
	`status` text DEFAULT 'active' NOT NULL,
	`rate_snapshot_satang` integer DEFAULT 0 NOT NULL,
	`overtime_rate_snapshot_satang` integer,
	`billing_unit_minutes_snapshot` integer DEFAULT 60 NOT NULL,
	`minimum_minutes_snapshot` integer DEFAULT 60 NOT NULL,
	`grace_minutes_snapshot` integer DEFAULT 0 NOT NULL,
	`planned_end_at` text,
	`started_at` text NOT NULL,
	`ended_at` text,
	`duration_minutes` integer,
	`charge_satang` integer,
	`note` text,
	`order_id` text,
	`performed_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `rental_resources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`performed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `rental_sessions_shop_status_idx` ON `rental_sessions` (`shop_id`,`status`);--> statement-breakpoint
CREATE INDEX `rental_sessions_shop_resource_idx` ON `rental_sessions` (`shop_id`,`resource_id`);--> statement-breakpoint
CREATE INDEX `rental_sessions_shop_customer_idx` ON `rental_sessions` (`shop_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `rental_sessions_order_idx` ON `rental_sessions` (`order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `rental_sessions_active_resource_unique` ON `rental_sessions` (`resource_id`) WHERE "rental_sessions"."status" = 'active';--> statement-breakpoint
ALTER TABLE `shops` ADD `rental_allowed_by_admin` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `rental_enabled` integer DEFAULT false NOT NULL;