ALTER TABLE `menu_items` ADD `bonus_points_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `bonus_points` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `bonus_starts_at` text;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `bonus_ends_at` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `bonus_points_snapshot` integer DEFAULT 0 NOT NULL;