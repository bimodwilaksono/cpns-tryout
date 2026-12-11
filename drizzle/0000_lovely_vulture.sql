CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"media_type" text NOT NULL,
	"width" integer,
	"height" integer,
	"alt_text" text NOT NULL,
	"rights_status" text NOT NULL,
	"rights_evidence" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_sha256_unique" UNIQUE("sha256"),
	CONSTRAINT "asset_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "package_item" (
	"package_version_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"question_id" uuid NOT NULL,
	CONSTRAINT "package_item_package_version_id_position_pk" PRIMARY KEY("package_version_id","position"),
	CONSTRAINT "package_item_pkg_qid_uidx" UNIQUE("package_version_id","question_id"),
	CONSTRAINT "package_item_position_chk" CHECK ("package_item"."position" BETWEEN 1 AND 110)
);
--> statement-breakpoint
CREATE TABLE "package_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"package_key" text NOT NULL,
	"semver" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"exam_year" smallint NOT NULL,
	"regulation_code" text NOT NULL,
	"status" text NOT NULL,
	"published_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "package_version_key_semver_uidx" UNIQUE("package_key","semver"),
	CONSTRAINT "package_version_status_chk" CHECK ("package_version"."status" IN ('draft', 'published', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "question_option" (
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"option_key" text NOT NULL,
	"body" text NOT NULL,
	"image_asset_id" uuid,
	"image_alt_text" text,
	"points" smallint NOT NULL,
	CONSTRAINT "question_option_question_id_position_pk" PRIMARY KEY("question_id","position"),
	CONSTRAINT "question_option_qid_key_uidx" UNIQUE("question_id","option_key"),
	CONSTRAINT "question_option_position_chk" CHECK ("question_option"."position" BETWEEN 1 AND 5),
	CONSTRAINT "question_option_key_chk" CHECK ("question_option"."option_key" IN ('A', 'B', 'C', 'D', 'E')),
	CONSTRAINT "question_option_points_chk" CHECK ("question_option"."points" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "question_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_key" text NOT NULL,
	"revision" integer NOT NULL,
	"section" text NOT NULL,
	"topic_code" text NOT NULL,
	"subtopic_label" text NOT NULL,
	"difficulty" text NOT NULL,
	"math_format" text NOT NULL,
	"stimulus_group_id" text,
	"stem" text NOT NULL,
	"stem_images_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation_summary" text NOT NULL,
	"explanation_rationale" text NOT NULL,
	"option_rationales_json" jsonb,
	"explanation_references_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation_images_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"provenance_json" jsonb NOT NULL,
	"publication_eligibility_status" text NOT NULL,
	"dedup_normalized_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_version_key_rev_uidx" UNIQUE("question_key","revision"),
	CONSTRAINT "question_version_section_chk" CHECK ("question_version"."section" IN ('TWK', 'TIU', 'TKP')),
	CONSTRAINT "question_version_math_format_chk" CHECK ("question_version"."math_format" IN ('plain', 'latex_inline'))
);
--> statement-breakpoint
CREATE TABLE "rule_profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_year" smallint NOT NULL,
	"code" text NOT NULL,
	"revision" integer NOT NULL,
	"label" text NOT NULL,
	"evaluation_mode" text NOT NULL,
	"standard_duration_seconds" integer NOT NULL,
	"extended_duration_seconds" integer NOT NULL,
	"total_min" integer,
	"authority_code" text NOT NULL,
	"authority_url" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_profile_year_code_rev_uidx" UNIQUE("exam_year","code","revision"),
	CONSTRAINT "rule_profile_evaluation_mode_chk" CHECK ("rule_profile"."evaluation_mode" IN ('static', 'dynamic_not_evaluable'))
);
--> statement-breakpoint
CREATE TABLE "rule_section" (
	"profile_id" uuid NOT NULL,
	"section" text NOT NULL,
	"item_count" integer NOT NULL,
	"score_mode" text NOT NULL,
	"blank_points" integer NOT NULL,
	"correct_points" integer,
	"wrong_points" integer,
	"section_min" integer,
	"allowed_tkp_points" integer[],
	CONSTRAINT "rule_section_profile_id_section_pk" PRIMARY KEY("profile_id","section"),
	CONSTRAINT "rule_section_section_chk" CHECK ("rule_section"."section" IN ('TWK', 'TIU', 'TKP')),
	CONSTRAINT "rule_section_score_mode_chk" CHECK ("rule_section"."score_mode" IN ('keyed', 'weighted'))
);
--> statement-breakpoint
CREATE TABLE "attempt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"package_version_id" uuid NOT NULL,
	"rule_profile_id" uuid NOT NULL,
	"extended_time" boolean DEFAULT false NOT NULL,
	"duration_seconds" integer NOT NULL,
	"status" text NOT NULL,
	"attempt_revision" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"persisted_result_at" timestamp with time zone,
	"finish_reason" text,
	"total_score" integer,
	"max_total_score" integer,
	"total_threshold" integer,
	"total_threshold_met" boolean,
	"assessment" text,
	CONSTRAINT "attempt_id_pkg_uidx" UNIQUE("id","package_version_id"),
	CONSTRAINT "attempt_status_chk" CHECK ("attempt"."status" IN ('IN_PROGRESS', 'COMPLETED')),
	CONSTRAINT "attempt_finish_reason_chk" CHECK ("attempt"."finish_reason" IS NULL OR "attempt"."finish_reason" IN ('MANUAL', 'TIME_EXPIRED')),
	CONSTRAINT "attempt_assessment_chk" CHECK ("attempt"."assessment" IS NULL OR "attempt"."assessment" IN ('MET', 'NOT_MET', 'NOT_APPLICABLE'))
);
--> statement-breakpoint
CREATE TABLE "attempt_answer" (
	"attempt_id" uuid NOT NULL,
	"package_version_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"selected_option_key" text,
	"is_flagged" boolean DEFAULT false NOT NULL,
	"item_revision" integer DEFAULT 0 NOT NULL,
	"saved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "attempt_answer_attempt_id_question_id_pk" PRIMARY KEY("attempt_id","question_id"),
	CONSTRAINT "attempt_answer_option_key_chk" CHECK ("attempt_answer"."selected_option_key" IS NULL OR "attempt_answer"."selected_option_key" IN ('A', 'B', 'C', 'D', 'E'))
);
--> statement-breakpoint
CREATE TABLE "attempt_item_result" (
	"attempt_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"section" text NOT NULL,
	"selected_option_key" text,
	"is_flagged" boolean NOT NULL,
	"awarded_points" smallint NOT NULL,
	CONSTRAINT "attempt_item_result_attempt_id_question_id_pk" PRIMARY KEY("attempt_id","question_id"),
	CONSTRAINT "attempt_item_result_section_chk" CHECK ("attempt_item_result"."section" IN ('TWK', 'TIU', 'TKP'))
);
--> statement-breakpoint
CREATE TABLE "attempt_section_result" (
	"attempt_id" uuid NOT NULL,
	"section" text NOT NULL,
	"score" integer NOT NULL,
	"max_score" integer NOT NULL,
	"threshold" integer,
	"threshold_met" boolean,
	"answered_count" integer NOT NULL,
	"correct_count" integer,
	"wrong_count" integer,
	"blank_count" integer NOT NULL,
	CONSTRAINT "attempt_section_result_attempt_id_section_pk" PRIMARY KEY("attempt_id","section"),
	CONSTRAINT "attempt_section_result_section_chk" CHECK ("attempt_section_result"."section" IN ('TWK', 'TIU', 'TKP'))
);
--> statement-breakpoint
CREATE TABLE "idempotency_receipt" (
	"user_id" text NOT NULL,
	"scope" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status_code" smallint NOT NULL,
	"response_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_receipt_user_id_scope_idempotency_key_pk" PRIMARY KEY("user_id","scope","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_item" ADD CONSTRAINT "package_item_package_version_id_package_version_id_fk" FOREIGN KEY ("package_version_id") REFERENCES "public"."package_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_item" ADD CONSTRAINT "package_item_question_id_question_version_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_option" ADD CONSTRAINT "question_option_question_id_question_version_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_option" ADD CONSTRAINT "question_option_image_asset_id_asset_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."asset"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_section" ADD CONSTRAINT "rule_section_profile_id_rule_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."rule_profile"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt" ADD CONSTRAINT "attempt_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt" ADD CONSTRAINT "attempt_package_version_id_package_version_id_fk" FOREIGN KEY ("package_version_id") REFERENCES "public"."package_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt" ADD CONSTRAINT "attempt_rule_profile_id_rule_profile_id_fk" FOREIGN KEY ("rule_profile_id") REFERENCES "public"."rule_profile"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answer" ADD CONSTRAINT "attempt_answer_attempt_pkg_fk" FOREIGN KEY ("attempt_id","package_version_id") REFERENCES "public"."attempt"("id","package_version_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answer" ADD CONSTRAINT "attempt_answer_pkg_item_fk" FOREIGN KEY ("package_version_id","question_id") REFERENCES "public"."package_item"("package_version_id","question_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_answer" ADD CONSTRAINT "attempt_answer_question_option_fk" FOREIGN KEY ("question_id","selected_option_key") REFERENCES "public"."question_option"("question_id","option_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_item_result" ADD CONSTRAINT "attempt_item_result_attempt_id_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_item_result" ADD CONSTRAINT "attempt_item_result_question_id_question_version_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."question_version"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attempt_section_result" ADD CONSTRAINT "attempt_section_result_attempt_id_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attempt_one_active_per_user_idx" ON "attempt" USING btree ("user_id") WHERE "attempt"."status" = 'IN_PROGRESS';--> statement-breakpoint
CREATE INDEX "attempt_user_started_idx" ON "attempt" USING btree ("user_id","started_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "attempt_in_progress_deadline_idx" ON "attempt" USING btree ("deadline_at","id") WHERE "attempt"."status" = 'IN_PROGRESS';