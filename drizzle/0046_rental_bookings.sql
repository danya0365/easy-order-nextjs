CREATE TABLE `rental_bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`customer_id` text,
	`customer_name` text NOT NULL,
	`customer_phone` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`status` text DEFAULT 'booked' NOT NULL,
	`note` text,
	`session_id` text,
	`created_by` text,
	`updated_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `rental_resources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`session_id`) REFERENCES `rental_sessions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `rental_bookings_shop_starts_idx` ON `rental_bookings` (`shop_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `rental_bookings_shop_resource_starts_idx` ON `rental_bookings` (`shop_id`,`resource_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `rental_bookings_session_idx` ON `rental_bookings` (`session_id`);
