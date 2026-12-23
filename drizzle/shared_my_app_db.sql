-- Idempotent schema setup for vcs-people tables in shared my-app-db.
CREATE TABLE IF NOT EXISTS `records` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);

CREATE TABLE IF NOT EXISTS `applications` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`jd_id` text NOT NULL,
	`data` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`jd_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE UNIQUE INDEX IF NOT EXISTS `candidate_jd_unique` ON `applications` (`candidate_id`,`jd_id`);

CREATE TABLE IF NOT EXISTS `resumes` (
	`candidate_id` text PRIMARY KEY NOT NULL,
	`object_key` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`original_size` integer NOT NULL,
	`stored_size` integer NOT NULL,
	`encoding` text NOT NULL,
	`sha256` text NOT NULL,
	`updated_at` text NOT NULL,
	`download_count` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE TABLE IF NOT EXISTS `login_transactions` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`verifier` text NOT NULL,
	`nonce` text NOT NULL,
	`return_to` text DEFAULT '/' NOT NULL,
	`expires_at` integer NOT NULL
);

CREATE TABLE IF NOT EXISTS `auth_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text NOT NULL,
	`has_access` integer DEFAULT 0 NOT NULL,
	`provider_token` text,
	`csrf_hash` text NOT NULL,
	`idle_expires_at` integer NOT NULL,
	`absolute_expires_at` integer NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` integer NOT NULL
);

CREATE TABLE IF NOT EXISTS `candidate_blocks` (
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

CREATE UNIQUE INDEX IF NOT EXISTS `candidate_partner_block_unique` ON `candidate_blocks` (`candidate_id`,`partner_id`);

CREATE TABLE IF NOT EXISTS `resume_downloads` (
	`id` text PRIMARY KEY NOT NULL,
	`candidate_id` text NOT NULL,
	`user_id` text NOT NULL,
	`user_email` text NOT NULL,
	`user_role` text NOT NULL,
	`partner_id` text DEFAULT '' NOT NULL,
	`action` text DEFAULT 'download' NOT NULL,
	`downloaded_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);
