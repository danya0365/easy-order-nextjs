ALTER TABLE `customer_credit_accounts` ADD `id_card_photo_key` text;--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `id_card_photo_uploaded_at` text;--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `id_card_photo_uploaded_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `id_card_consent_at` text;--> statement-breakpoint
ALTER TABLE `customer_credit_accounts` ADD `id_card_consent_version` text;