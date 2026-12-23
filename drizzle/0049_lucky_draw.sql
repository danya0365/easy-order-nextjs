CREATE TABLE `lucky_draw_campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`schedule_type` text DEFAULT 'manual' NOT NULL,
	`schedule_config` text DEFAULT '{}' NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`eligibility_config` text DEFAULT '{}' NOT NULL,
	`budget_config` text DEFAULT '{}' NOT NULL,
	`claim_deadline_days` integer DEFAULT 14 NOT NULL,
	`announce_publicly` integer DEFAULT true NOT NULL,
	`rules_locked_at` text,
	`created_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `lucky_draw_campaigns_shop_idx` ON `lucky_draw_campaigns` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `lucky_draw_campaigns_shop_status_idx` ON `lucky_draw_campaigns` (`shop_id`,`status`);--> statement-breakpoint
CREATE TABLE `lucky_draw_draw_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`draw_id` text NOT NULL,
	`shop_id` text NOT NULL,
	`customer_id` text,
	`order_id` text NOT NULL,
	`line_kind` text NOT NULL,
	`spend_satang` integer DEFAULT 0 NOT NULL,
	`ticket_count` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`draw_id`) REFERENCES `lucky_draw_draws`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `lucky_draw_candidates_draw_idx` ON `lucky_draw_draw_candidates` (`draw_id`);--> statement-breakpoint
CREATE INDEX `lucky_draw_candidates_shop_idx` ON `lucky_draw_draw_candidates` (`shop_id`);--> statement-breakpoint
CREATE TABLE `lucky_draw_draws` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`period_key` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`scheduled_for` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`trigger` text NOT NULL,
	`drawn_at` text,
	`drawn_by` text,
	`candidate_count` integer DEFAULT 0 NOT NULL,
	`eligible_order_count` integer DEFAULT 0 NOT NULL,
	`anonymous_eligible_orders` integer DEFAULT 0 NOT NULL,
	`total_tickets` integer DEFAULT 0 NOT NULL,
	`budget_snapshot` text,
	`profit_snapshot` text,
	`rng_metadata` text,
	`voided_at` text,
	`voided_by` text,
	`void_reason` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `lucky_draw_campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`drawn_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`voided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lucky_draw_draws_campaign_period_unique` ON `lucky_draw_draws` (`campaign_id`,`period_key`);--> statement-breakpoint
CREATE INDEX `lucky_draw_draws_shop_campaign_idx` ON `lucky_draw_draws` (`shop_id`,`campaign_id`);--> statement-breakpoint
CREATE INDEX `lucky_draw_draws_shop_status_idx` ON `lucky_draw_draws` (`shop_id`,`status`);--> statement-breakpoint
CREATE TABLE `lucky_draw_prizes` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`rank` integer DEFAULT 1 NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`quantity` integer DEFAULT 1 NOT NULL,
	`value_satang` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `lucky_draw_campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lucky_draw_prizes_campaign_idx` ON `lucky_draw_prizes` (`campaign_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `lucky_draw_prizes_shop_idx` ON `lucky_draw_prizes` (`shop_id`);--> statement-breakpoint
CREATE TABLE `lucky_draw_winners` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`draw_id` text NOT NULL,
	`campaign_id` text NOT NULL,
	`prize_id` text NOT NULL,
	`customer_id` text,
	`customer_name_snapshot` text,
	`customer_phone_snapshot` text,
	`ticket_count` integer DEFAULT 1 NOT NULL,
	`claim_code` text NOT NULL,
	`status` text DEFAULT 'pending_notify' NOT NULL,
	`notified_at` text,
	`notified_by` text,
	`claim_deadline_at` text,
	`claimed_at` text,
	`claimed_by` text,
	`claim_note` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`draw_id`) REFERENCES `lucky_draw_draws`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `lucky_draw_campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`prize_id`) REFERENCES `lucky_draw_prizes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`notified_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`claimed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lucky_draw_winners_claimCode_unique` ON `lucky_draw_winners` (`claim_code`);--> statement-breakpoint
CREATE INDEX `lucky_draw_winners_draw_idx` ON `lucky_draw_winners` (`draw_id`);--> statement-breakpoint
CREATE INDEX `lucky_draw_winners_campaign_idx` ON `lucky_draw_winners` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `lucky_draw_winners_shop_idx` ON `lucky_draw_winners` (`shop_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `lucky_draw_winners_customer_idx` ON `lucky_draw_winners` (`shop_id`,`customer_id`);--> statement-breakpoint
CREATE INDEX `lucky_draw_winners_phone_idx` ON `lucky_draw_winners` (`shop_id`,`customer_phone_snapshot`);--> statement-breakpoint
ALTER TABLE `shops` ADD `lucky_draw_allowed_by_admin` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `lucky_draw_enabled` integer DEFAULT false NOT NULL;