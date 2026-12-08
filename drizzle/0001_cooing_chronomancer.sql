CREATE TABLE `resumes` (
	`candidate_id` text PRIMARY KEY NOT NULL,
	`object_key` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`original_size` integer NOT NULL,
	`stored_size` integer NOT NULL,
	`encoding` text NOT NULL,
	`sha256` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`candidate_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE no action
);
