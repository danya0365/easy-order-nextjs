CREATE TABLE `print_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`shop_id` text NOT NULL,
	`customer_id` text,
	`code` text NOT NULL,
	`customer_name` text NOT NULL,
	`customer_phone` text,
	`copies` integer DEFAULT 1 NOT NULL,
	`color_mode` text DEFAULT 'bw' NOT NULL,
	`paper_size` text DEFAULT 'A4' NOT NULL,
	`sided` text DEFAULT 'single' NOT NULL,
	`note` text,
	`status` text DEFAULT 'received' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `print_jobs_code_unique` ON `print_jobs` (`code`);--> statement-breakpoint
CREATE INDEX `print_jobs_shop_status_created_idx` ON `print_jobs` (`shop_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `print_jobs_shop_customer_idx` ON `print_jobs` (`shop_id`,`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `print_jobs_code_idx` ON `print_jobs` (`code`);--> statement-breakpoint
CREATE TABLE `print_files` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`shop_id` text NOT NULL,
	`storage_key` text NOT NULL,
	`file_name` text NOT NULL,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`content_type` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `print_files_job_idx` ON `print_files` (`job_id`);--> statement-breakpoint
CREATE INDEX `print_files_shop_idx` ON `print_files` (`shop_id`);