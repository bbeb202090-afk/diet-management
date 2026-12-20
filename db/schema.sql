-- Baseline schema for local/CI test databases.
-- Mirrors the live Supabase `diet` schema plus forward migrations in db/migrations.
-- Apply this file to a fresh database; production changes go through db/migrations.

CREATE SCHEMA IF NOT EXISTS diet;
SET search_path TO diet, public;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  time_zone text NOT NULL DEFAULT 'Asia/Shanghai',
  created_at timestamptz NOT NULL DEFAULT now(),
  weight_kg numeric(5, 2),
  CONSTRAINT users_display_name_check CHECK (btrim(display_name) <> ''),
  CONSTRAINT users_weight_kg_check CHECK (weight_kg IS NULL OR (weight_kg >= 20 AND weight_kg <= 300))
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sessions_token_hash_check CHECK (length(token_hash) = 64),
  CONSTRAINT sessions_expiry_check CHECK (expires_at > created_at)
);

CREATE TABLE IF NOT EXISTS foods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  source_name text NOT NULL,
  source_reference text,
  kcal_per_100g numeric(8, 2),
  protein_g_per_100g numeric(6, 2),
  carbs_g_per_100g numeric(6, 2),
  fat_g_per_100g numeric(6, 2),
  food_group text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT foods_name_check CHECK (btrim(name) <> ''),
  CONSTRAINT foods_source_name_check CHECK (btrim(source_name) <> ''),
  CONSTRAINT foods_kcal_per_100g_check CHECK (kcal_per_100g >= 0 AND kcal_per_100g <= 1000),
  CONSTRAINT foods_protein_g_per_100g_check CHECK (protein_g_per_100g >= 0 AND protein_g_per_100g <= 100),
  CONSTRAINT foods_carbs_g_per_100g_check CHECK (carbs_g_per_100g >= 0 AND carbs_g_per_100g <= 100),
  CONSTRAINT foods_fat_g_per_100g_check CHECK (fat_g_per_100g >= 0 AND fat_g_per_100g <= 100),
  CONSTRAINT foods_food_group_check CHECK (food_group IS NULL OR food_group IN (
    'staple', 'vegetable', 'fruit', 'protein',
    'dairy', 'mixed', 'snack', 'beverage', 'other'
  ))
);

CREATE TABLE IF NOT EXISTS food_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  food_id uuid NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
  alias text NOT NULL,
  normalized_alias text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT food_aliases_alias_check CHECK (btrim(alias) <> ''),
  CONSTRAINT food_aliases_normalized_check CHECK (btrim(normalized_alias) <> ''),
  CONSTRAINT food_aliases_food_alias_key UNIQUE (food_id, normalized_alias)
);

CREATE TABLE IF NOT EXISTS food_recognition_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_object_key text NOT NULL,
  model_name text NOT NULL,
  candidates jsonb NOT NULL,
  status text NOT NULL DEFAULT 'processing',
  image_mime text,
  image_bytes integer,
  image_width integer,
  image_height integer,
  model_version text,
  prompt_version text,
  provider_request_id text,
  latency_ms integer,
  error_code text,
  agent_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  confirmed_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT food_recognition_drafts_image_object_key_check CHECK (btrim(image_object_key) <> ''),
  CONSTRAINT food_recognition_drafts_model_name_check CHECK (btrim(model_name) <> ''),
  CONSTRAINT food_recognition_drafts_candidates_check CHECK (jsonb_typeof(candidates) = 'array'),
  CONSTRAINT food_recognition_drafts_status_check CHECK (status IN ('processing', 'ready', 'confirmed', 'discarded', 'failed')),
  CONSTRAINT food_recognition_drafts_user_id_id_key UNIQUE (user_id, id)
);

CREATE TABLE IF NOT EXISTS meal_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recognition_draft_id uuid,
  meal_type text NOT NULL,
  eaten_at timestamptz NOT NULL,
  source text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meal_logs_meal_type_check CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  CONSTRAINT meal_logs_source_check CHECK (source IN ('manual', 'photo')),
  CONSTRAINT meal_logs_recognition_draft_id_key UNIQUE (recognition_draft_id),
  CONSTRAINT meal_logs_user_recognition_draft_key UNIQUE (user_id, recognition_draft_id),
  CONSTRAINT meal_logs_user_id_recognition_draft_id_fkey
    FOREIGN KEY (user_id, recognition_draft_id)
    REFERENCES food_recognition_drafts(user_id, id)
    ON DELETE SET NULL (recognition_draft_id)
);

CREATE TABLE IF NOT EXISTS meal_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_id uuid NOT NULL REFERENCES meal_logs(id) ON DELETE CASCADE,
  food_id uuid REFERENCES foods(id) ON DELETE SET NULL,
  food_name text NOT NULL,
  portion_grams numeric(8, 2),
  portion_note text,
  nutrition_source text,
  energy_kcal numeric(10, 2),
  protein_g numeric(10, 2),
  carbs_g numeric(10, 2),
  fat_g numeric(10, 2),
  position integer NOT NULL DEFAULT 0,
  food_group text,
  cooking_style text,
  source_candidate_id text,
  CONSTRAINT meal_items_food_name_check CHECK (btrim(food_name) <> ''),
  CONSTRAINT meal_items_portion_note_check CHECK (portion_note IS NULL OR btrim(portion_note) <> ''),
  CONSTRAINT meal_items_nutrition_source_check CHECK (nutrition_source IS NULL OR btrim(nutrition_source) <> ''),
  CONSTRAINT meal_items_portion_grams_check CHECK (portion_grams > 0),
  CONSTRAINT meal_items_portion_grams_check1 CHECK (portion_grams IS NULL OR portion_grams <> 'NaN'::numeric),
  CONSTRAINT meal_items_energy_kcal_check CHECK (energy_kcal IS NULL OR (energy_kcal >= 0 AND energy_kcal <> 'NaN'::numeric)),
  CONSTRAINT meal_items_protein_g_check CHECK (protein_g IS NULL OR (protein_g >= 0 AND protein_g <> 'NaN'::numeric)),
  CONSTRAINT meal_items_carbs_g_check CHECK (carbs_g IS NULL OR (carbs_g >= 0 AND carbs_g <> 'NaN'::numeric)),
  CONSTRAINT meal_items_fat_g_check CHECK (fat_g IS NULL OR (fat_g >= 0 AND fat_g <> 'NaN'::numeric)),
  CONSTRAINT meal_items_position_check CHECK (position >= 0),
  CONSTRAINT meal_items_food_group_check CHECK (food_group IS NULL OR food_group IN (
    'staple', 'vegetable', 'fruit', 'protein',
    'dairy', 'mixed', 'snack', 'beverage', 'other'
  )),
  CONSTRAINT meal_items_cooking_style_check CHECK (cooking_style IS NULL OR cooking_style IN ('less_oil', 'normal', 'more_oil')),
  CONSTRAINT meal_items_check CHECK (portion_grams IS NOT NULL OR portion_note IS NOT NULL),
  CONSTRAINT meal_items_check1 CHECK (
    nutrition_source IS NOT NULL
    OR num_nonnulls(energy_kcal, protein_g, carbs_g, fat_g) = 0
  )
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_name text NOT NULL,
  started_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL,
  intensity text,
  estimated_energy_kcal numeric(10, 2),
  estimation_method text,
  activity_code text,
  met_value numeric(4, 2),
  weight_kg numeric(5, 2),
  calculation_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_logs_activity_name_check CHECK (btrim(activity_name) <> ''),
  CONSTRAINT activity_logs_duration_minutes_check CHECK (duration_minutes >= 1 AND duration_minutes <= 1440),
  CONSTRAINT activity_logs_intensity_check CHECK (intensity IS NULL OR intensity IN ('light', 'moderate', 'vigorous')),
  CONSTRAINT activity_logs_estimated_energy_kcal_check CHECK (
    estimated_energy_kcal IS NULL OR (estimated_energy_kcal >= 0 AND estimated_energy_kcal <> 'NaN'::numeric)
  ),
  CONSTRAINT activity_logs_estimation_method_check CHECK (estimation_method IS NULL OR btrim(estimation_method) <> ''),
  CONSTRAINT activity_logs_met_value_check CHECK (met_value IS NULL OR (met_value > 0 AND met_value < 30)),
  CONSTRAINT activity_logs_check CHECK ((estimated_energy_kcal IS NULL) = (estimation_method IS NULL))
);

-- Phase 4: concerns, saved analyses, weekly plan drafts and their items.
CREATE TABLE IF NOT EXISTS concerns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT concerns_title_check CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT concerns_description_check CHECK (btrim(description) <> '' AND char_length(description) <= 2000),
  CONSTRAINT concerns_user_id_id_key UNIQUE (user_id, id)
);

CREATE TABLE IF NOT EXISTS concern_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concern_id uuid NOT NULL,
  summary text NOT NULL,
  factors jsonb NOT NULL,
  actions jsonb NOT NULL,
  caveats jsonb NOT NULL DEFAULT '[]'::jsonb,
  disclaimer text NOT NULL,
  model_name text NOT NULL,
  prompt_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT concern_analyses_summary_check CHECK (btrim(summary) <> ''),
  CONSTRAINT concern_analyses_factors_check CHECK (jsonb_typeof(factors) = 'array'),
  CONSTRAINT concern_analyses_actions_check CHECK (jsonb_typeof(actions) = 'array'),
  CONSTRAINT concern_analyses_caveats_check CHECK (jsonb_typeof(caveats) = 'array'),
  CONSTRAINT concern_analyses_disclaimer_check CHECK (btrim(disclaimer) <> ''),
  CONSTRAINT concern_analyses_model_name_check CHECK (btrim(model_name) <> ''),
  CONSTRAINT concern_analyses_prompt_version_check CHECK (btrim(prompt_version) <> ''),
  CONSTRAINT concern_analyses_user_id_id_key UNIQUE (user_id, id),
  CONSTRAINT concern_analyses_concern_fkey
    FOREIGN KEY (user_id, concern_id)
    REFERENCES concerns(user_id, id)
    ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS weekly_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  concern_id uuid NOT NULL,
  analysis_id uuid,
  status text NOT NULL DEFAULT 'draft',
  title text NOT NULL,
  summary text NOT NULL,
  available_time text,
  dietary_preferences text,
  activity_limitations text,
  include_recent_summary boolean NOT NULL DEFAULT false,
  recent_summary jsonb,
  caveats jsonb NOT NULL DEFAULT '[]'::jsonb,
  disclaimer text NOT NULL,
  model_name text NOT NULL,
  prompt_version text NOT NULL,
  adopted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_plans_title_check CHECK (btrim(title) <> ''),
  CONSTRAINT weekly_plans_summary_check CHECK (btrim(summary) <> ''),
  CONSTRAINT weekly_plans_status_check CHECK (status IN ('draft', 'adopted')),
  CONSTRAINT weekly_plans_adopted_check CHECK ((status = 'adopted') = (adopted_at IS NOT NULL)),
  CONSTRAINT weekly_plans_recent_summary_check CHECK (
    (include_recent_summary = false AND recent_summary IS NULL)
    OR (include_recent_summary = true AND recent_summary IS NOT NULL)
  ),
  CONSTRAINT weekly_plans_caveats_check CHECK (jsonb_typeof(caveats) = 'array'),
  CONSTRAINT weekly_plans_disclaimer_check CHECK (btrim(disclaimer) <> ''),
  CONSTRAINT weekly_plans_model_name_check CHECK (btrim(model_name) <> ''),
  CONSTRAINT weekly_plans_prompt_version_check CHECK (btrim(prompt_version) <> ''),
  CONSTRAINT weekly_plans_user_id_id_key UNIQUE (user_id, id),
  CONSTRAINT weekly_plans_concern_fkey
    FOREIGN KEY (user_id, concern_id)
    REFERENCES concerns(user_id, id)
    ON DELETE CASCADE,
  CONSTRAINT weekly_plans_analysis_fkey
    FOREIGN KEY (analysis_id)
    REFERENCES concern_analyses(id)
    ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS weekly_plan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  details text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_plan_items_category_check CHECK (category IN ('diet', 'activity', 'other')),
  CONSTRAINT weekly_plan_items_title_check CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT weekly_plan_items_details_check CHECK (btrim(details) <> '' AND char_length(details) <= 500),
  CONSTRAINT weekly_plan_items_position_check CHECK (position >= 0),
  CONSTRAINT weekly_plan_items_plan_fkey
    FOREIGN KEY (user_id, plan_id)
    REFERENCES weekly_plans(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS foods_name_idx ON foods (name);
CREATE INDEX IF NOT EXISTS food_aliases_normalized_idx ON food_aliases (normalized_alias);
CREATE INDEX IF NOT EXISTS food_recognition_drafts_user_created_idx
  ON food_recognition_drafts (user_id, created_at);
CREATE INDEX IF NOT EXISTS food_recognition_drafts_user_status_idx
  ON food_recognition_drafts (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS meal_logs_user_eaten_idx ON meal_logs (user_id, eaten_at);
CREATE INDEX IF NOT EXISTS meal_items_food_idx ON meal_items (food_id);
CREATE INDEX IF NOT EXISTS meal_items_meal_idx ON meal_items (meal_id);
CREATE INDEX IF NOT EXISTS activity_logs_user_started_idx ON activity_logs (user_id, started_at);
CREATE INDEX IF NOT EXISTS concerns_user_updated_idx ON concerns (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS concern_analyses_user_concern_created_idx
  ON concern_analyses (user_id, concern_id, created_at DESC);
CREATE INDEX IF NOT EXISTS weekly_plans_user_concern_created_idx
  ON weekly_plans (user_id, concern_id, created_at DESC);
CREATE INDEX IF NOT EXISTS weekly_plan_items_user_plan_position_idx
  ON weekly_plan_items (user_id, plan_id, position);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE food_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE food_recognition_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE concerns ENABLE ROW LEVEL SECURITY;
ALTER TABLE concern_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_plan_items ENABLE ROW LEVEL SECURITY;
