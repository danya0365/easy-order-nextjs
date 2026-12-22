ALTER TABLE `rental_bookings` ADD `deposit_resolution` text;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD `deposit_resolved_at` text;--> statement-breakpoint
ALTER TABLE `rental_bookings` ADD `reschedule_count` integer DEFAULT 0 NOT NULL;
