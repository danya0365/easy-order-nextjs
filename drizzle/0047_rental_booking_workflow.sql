ALTER TABLE `shops` ADD COLUMN `rental_booking_require_approval` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD COLUMN `rental_booking_deposit_satang` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `approval_required` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `confirmed_at` text;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `deposit_satang` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `deposit_status` text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `deposit_paid_at` text;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `deposit_payment_method` text;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD COLUMN `payment_due_at` text;--> statement-breakpoint
CREATE TABLE `rental_waitlist_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`customer_id` text,
	`customer_name` text NOT NULL,
	`customer_phone` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`duration_minutes` integer NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`note` text,
	`notified_at` text,
	`converted_booking_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `rental_resources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`converted_booking_id`) REFERENCES `rental_bookings`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `rental_waitlist_shop_starts_idx` ON `rental_waitlist_entries` (`shop_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `rental_waitlist_shop_resource_starts_idx` ON `rental_waitlist_entries` (`shop_id`,`resource_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `rental_waitlist_shop_customer_idx` ON `rental_waitlist_entries` (`shop_id`,`customer_id`);
