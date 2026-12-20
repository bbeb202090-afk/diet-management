-- Baseline schema for local/CI test databases.
-- Mirrors the live Supabase `diet` schema captured on 2026-12-20.
-- Apply this file to a fresh database; production changes go through db/migrations.

CREATE SCHEMA IF NOT EXISTS diet;
SET search_path TO diet, public;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  time_zone text NOT NULL DEFAULT 'Asia/Shanghai',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_display_name_check CHECK (btrim(display_name) <> '')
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
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT foods_name_check CHECK (btrim(name) <> ''),
  CONSTRAINT foods_source_name_check CHECK (btrim(source_name) <> ''),
  CONSTRAINT foods_kcal_per_100g_check CHECK (kcal_per_100g >= 0 AND kcal_per_100g <= 1000),
  CONSTRAINT foods_protein_g_per_100g_check CHECK (protein_g_per_100g >= 0 AND protein_g_per_100g <= 100),
  CONSTRAINT foods_carbs_g_per_100g_check CHECK (carbs_g_per_100g >= 0 AND carbs_g_per_100g <= 100),
  CONSTRAINT foods_fat_g_per_100g_check CHECK (fat_g_per_100g >= 0 AND fat_g_per_100g <= 100)
);

CREATE TABLE IF NOT EXISTS food_recognition_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_object_key text NOT NULL,
  model_name text NOT NULL,
  candidates jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT food_recognition_drafts_image_object_key_check CHECK (btrim(image_object_key) <> ''),
  CONSTRAINT food_recognition_drafts_model_name_check CHECK (btrim(model_name) <> ''),
  CONSTRAINT food_recognition_drafts_candidates_check CHECK (jsonb_typeof(candidates) = 'array'),
  CONSTRAINT food_recognition_drafts_user_id_id_key UNIQUE (user_id, id)
);

CREATE TABLE IF NOT EXISTS meal_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recognition_draft_id uuid,
  meal_type text NOT NULL,
  eaten_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meal_logs_meal_type_check CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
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
  CONSTRAINT meal_items_food_name_check CHECK (btrim(food_name) <> ''),
  CONSTRAINT meal_items_portion_note_check CHECK (portion_note IS NULL OR btrim(portion_note) <> ''),
  CONSTRAINT meal_items_nutrition_source_check CHECK (nutrition_source IS NULL OR btrim(nutrition_source) <> ''),
  CONSTRAINT meal_items_portion_grams_check CHECK (portion_grams > 0),
  CONSTRAINT meal_items_portion_grams_check1 CHECK (portion_grams IS NULL OR portion_grams <> 'NaN'::numeric),
  CONSTRAINT meal_items_energy_kcal_check CHECK (energy_kcal IS NULL OR (energy_kcal >= 0 AND energy_kcal <> 'NaN'::numeric)),
  CONSTRAINT meal_items_protein_g_check CHECK (protein_g IS NULL OR (protein_g >= 0 AND protein_g <> 'NaN'::numeric)),
  CONSTRAINT meal_items_carbs_g_check CHECK (carbs_g IS NULL OR (carbs_g >= 0 AND carbs_g <> 'NaN'::numeric)),
  CONSTRAINT meal_items_fat_g_check CHECK (fat_g IS NULL OR (fat_g >= 0 AND fat_g <> 'NaN'::numeric)),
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
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activity_logs_activity_name_check CHECK (btrim(activity_name) <> ''),
  CONSTRAINT activity_logs_duration_minutes_check CHECK (duration_minutes >= 1 AND duration_minutes <= 1440),
  CONSTRAINT activity_logs_intensity_check CHECK (intensity IS NULL OR intensity IN ('light', 'moderate', 'vigorous')),
  CONSTRAINT activity_logs_estimated_energy_kcal_check CHECK (
    estimated_energy_kcal IS NULL OR (estimated_energy_kcal >= 0 AND estimated_energy_kcal <> 'NaN'::numeric)
  ),
  CONSTRAINT activity_logs_estimation_method_check CHECK (estimation_method IS NULL OR btrim(estimation_method) <> ''),
  CONSTRAINT activity_logs_check CHECK ((estimated_energy_kcal IS NULL) = (estimation_method IS NULL))
);

CREATE INDEX IF NOT EXISTS foods_name_idx ON foods (name);
CREATE INDEX IF NOT EXISTS food_recognition_drafts_user_created_idx
  ON food_recognition_drafts (user_id, created_at);
CREATE INDEX IF NOT EXISTS meal_logs_user_eaten_idx ON meal_logs (user_id, eaten_at);
CREATE INDEX IF NOT EXISTS meal_items_food_idx ON meal_items (food_id);
CREATE INDEX IF NOT EXISTS meal_items_meal_idx ON meal_items (meal_id);
CREATE INDEX IF NOT EXISTS activity_logs_user_started_idx ON activity_logs (user_id, started_at);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE food_recognition_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
