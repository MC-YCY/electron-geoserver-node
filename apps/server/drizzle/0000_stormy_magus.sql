CREATE TABLE `app_setting` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`update_time` text
);
--> statement-breakpoint
CREATE TABLE `biz_identify_result` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`task_id` integer,
	`project_id` integer NOT NULL,
	`group_id` integer,
	`tower_id` integer NOT NULL,
	`tower_name` text DEFAULT '',
	`state` text DEFAULT 'null',
	`category` text DEFAULT 'construction-disturbance' NOT NULL,
	`source` text DEFAULT 'model',
	`editable` integer DEFAULT false,
	`edited` integer DEFAULT false,
	`area` real DEFAULT 0,
	`confidence` real DEFAULT 0,
	`geojson` text,
	`bbox` text DEFAULT '',
	`spend_ms` integer DEFAULT 0,
	`message` text DEFAULT '',
	`create_time` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uk_biz_identify_result_task_tower` ON `biz_identify_result` (`task_id`,`tower_id`);--> statement-breakpoint
CREATE INDEX `idx_biz_identify_result_tower` ON `biz_identify_result` (`tower_id`,`category`);--> statement-breakpoint
CREATE INDEX `idx_biz_identify_result_project` ON `biz_identify_result` (`project_id`,`group_id`,`category`);--> statement-breakpoint
CREATE TABLE `biz_identify_task` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`group_id` integer,
	`total_count` integer DEFAULT 0,
	`done_count` integer DEFAULT 0,
	`result_count` integer DEFAULT 0,
	`status` text DEFAULT 'running',
	`message` text DEFAULT '',
	`create_by` text DEFAULT '',
	`create_time` text,
	`update_time` text
);
--> statement-breakpoint
CREATE INDEX `idx_biz_identify_task_project` ON `biz_identify_task` (`project_id`);--> statement-breakpoint
CREATE TABLE `biz_project` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_name` text NOT NULL,
	`project_code` text NOT NULL,
	`tower_file_path` text DEFAULT '',
	`tower_count` integer DEFAULT 0,
	`create_by` text DEFAULT '',
	`create_time` text,
	`update_by` text DEFAULT '',
	`update_time` text,
	`remark` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uk_biz_project_code` ON `biz_project` (`project_code`);--> statement-breakpoint
CREATE INDEX `idx_biz_project_name` ON `biz_project` (`project_name`);--> statement-breakpoint
CREATE TABLE `biz_project_group` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`project_code` text DEFAULT '',
	`title` text NOT NULL,
	`description` text DEFAULT '',
	`tif_count` integer DEFAULT 0,
	`publish_type` text DEFAULT 'file',
	`create_by` text DEFAULT '',
	`create_time` text,
	`update_by` text DEFAULT '',
	`update_time` text,
	`remark` text
);
--> statement-breakpoint
CREATE INDEX `idx_biz_group_project_id` ON `biz_project_group` (`project_id`);--> statement-breakpoint
CREATE TABLE `biz_project_group_tif` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`group_id` integer NOT NULL,
	`file_path` text NOT NULL,
	`file_name` text DEFAULT '',
	`sort_num` integer DEFAULT 0,
	`bbox` text DEFAULT '',
	`gs_workspace` text DEFAULT '',
	`gs_store` text DEFAULT '',
	`gs_layer` text DEFAULT '',
	`create_by` text DEFAULT '',
	`create_time` text
);
--> statement-breakpoint
CREATE INDEX `idx_biz_group_tif_group_id` ON `biz_project_group_tif` (`group_id`);--> statement-breakpoint
CREATE TABLE `biz_project_tower` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`project_code` text DEFAULT '',
	`tower_name` text DEFAULT '',
	`longitude` real,
	`latitude` real,
	`point_type` text DEFAULT '',
	`build_type` text DEFAULT '',
	`section_name` text DEFAULT '',
	`prev_tower` text DEFAULT '',
	`terrain` text DEFAULT '',
	`sensitive_area` text DEFAULT '',
	`design_area` text DEFAULT '',
	`city` text DEFAULT '',
	`district` text DEFAULT '',
	`state` text DEFAULT 'default',
	`message` text DEFAULT '',
	`create_by` text DEFAULT '',
	`create_time` text
);
--> statement-breakpoint
CREATE INDEX `idx_biz_tower_project_id` ON `biz_project_tower` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_biz_tower_name` ON `biz_project_tower` (`tower_name`);--> statement-breakpoint
CREATE TABLE `biz_tower_identify_state` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`group_id` integer,
	`tower_id` integer NOT NULL,
	`category` text DEFAULT 'construction-disturbance' NOT NULL,
	`state` text DEFAULT 'default',
	`message` text DEFAULT '',
	`update_time` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uk_tower_state_category` ON `biz_tower_identify_state` (`tower_id`,`category`);--> statement-breakpoint
CREATE INDEX `idx_tower_state_group` ON `biz_tower_identify_state` (`group_id`);--> statement-breakpoint
CREATE INDEX `idx_tower_state_project` ON `biz_tower_identify_state` (`project_id`,`category`);