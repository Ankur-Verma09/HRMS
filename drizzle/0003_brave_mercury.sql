CREATE TABLE `candidate_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`partner_id` text NOT NULL,
	`jd_id` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`blocked_by_user_id` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`partner_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `candidate_partner_block_unique` ON `candidate_blocks` (`candidate_id`,`partner_id`);--> statement-breakpoint
CREATE TABLE `resume_downloads` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`user_id` text NOT NULL,
	`user_email` text NOT NULL,
	`user_role` text NOT NULL,
	`partner_id` text DEFAULT '' NOT NULL,
	`downloaded_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `resumes` ADD `download_count` integer DEFAULT 0 NOT NULL;