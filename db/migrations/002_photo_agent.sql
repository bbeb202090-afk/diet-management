-- 002: 拍照记餐草稿状态机、候选匹配辅助字段，以及报告/运动所需的追溯字段。
-- 本迁移是幂等的：可以在已有测试库上重复执行，也适用于线上前向迁移。

-- 用户体重：运动估算可选使用；没有体重时不猜消耗。
ALTER TABLE diet.users ADD COLUMN IF NOT EXISTS weight_kg numeric(5, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_weight_kg_check'
      AND conrelid = 'diet.users'::regclass
  ) THEN
    ALTER TABLE diet.users
      ADD CONSTRAINT users_weight_kg_check
      CHECK (weight_kg IS NULL OR (weight_kg >= 20 AND weight_kg <= 300));
  END IF;
END $$;

-- 食物分组用于“有几天记录了蔬菜”这类可解释指标。
ALTER TABLE diet.foods ADD COLUMN IF NOT EXISTS food_group text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'foods_food_group_check'
      AND conrelid = 'diet.foods'::regclass
  ) THEN
    ALTER TABLE diet.foods
      ADD CONSTRAINT foods_food_group_check
      CHECK (food_group IS NULL OR food_group IN (
        'staple', 'vegetable', 'fruit', 'protein',
        'dairy', 'mixed', 'snack', 'beverage', 'other'
      ));
  END IF;
END $$;

-- 菜名别名，解决“米饭/白米饭/熟米饭”这类匹配。
CREATE TABLE IF NOT EXISTS diet.food_aliases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  food_id uuid NOT NULL REFERENCES diet.foods(id) ON DELETE CASCADE,
  alias text NOT NULL,
  normalized_alias text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT food_aliases_alias_check CHECK (btrim(alias) <> ''),
  CONSTRAINT food_aliases_normalized_check CHECK (btrim(normalized_alias) <> ''),
  CONSTRAINT food_aliases_food_alias_key UNIQUE (food_id, normalized_alias)
);

CREATE INDEX IF NOT EXISTS food_aliases_normalized_idx
  ON diet.food_aliases (normalized_alias);

-- 草稿状态机与模型元数据。
ALTER TABLE diet.food_recognition_drafts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'processing',
  ADD COLUMN IF NOT EXISTS image_mime text,
  ADD COLUMN IF NOT EXISTS image_bytes integer,
  ADD COLUMN IF NOT EXISTS image_width integer,
  ADD COLUMN IF NOT EXISTS image_height integer,
  ADD COLUMN IF NOT EXISTS model_version text,
  ADD COLUMN IF NOT EXISTS prompt_version text,
  ADD COLUMN IF NOT EXISTS provider_request_id text,
  ADD COLUMN IF NOT EXISTS latency_ms integer,
  ADD COLUMN IF NOT EXISTS error_code text,
  ADD COLUMN IF NOT EXISTS agent_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'food_recognition_drafts_status_check'
      AND conrelid = 'diet.food_recognition_drafts'::regclass
  ) THEN
    ALTER TABLE diet.food_recognition_drafts
      ADD CONSTRAINT food_recognition_drafts_status_check
      CHECK (status IN ('processing', 'ready', 'confirmed', 'discarded', 'failed'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS food_recognition_drafts_user_status_idx
  ON diet.food_recognition_drafts (user_id, status, created_at DESC);

-- 确认后的明细快照补充：顺序、食物分组、烹饪方式、对应候选。
ALTER TABLE diet.meal_items
  ADD COLUMN IF NOT EXISTS position integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS food_group text,
  ADD COLUMN IF NOT EXISTS cooking_style text,
  ADD COLUMN IF NOT EXISTS source_candidate_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_items_position_check'
      AND conrelid = 'diet.meal_items'::regclass
  ) THEN
    ALTER TABLE diet.meal_items
      ADD CONSTRAINT meal_items_position_check CHECK (position >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_items_food_group_check'
      AND conrelid = 'diet.meal_items'::regclass
  ) THEN
    ALTER TABLE diet.meal_items
      ADD CONSTRAINT meal_items_food_group_check
      CHECK (food_group IS NULL OR food_group IN (
        'staple', 'vegetable', 'fruit', 'protein',
        'dairy', 'mixed', 'snack', 'beverage', 'other'
      ));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_items_cooking_style_check'
      AND conrelid = 'diet.meal_items'::regclass
  ) THEN
    ALTER TABLE diet.meal_items
      ADD CONSTRAINT meal_items_cooking_style_check
      CHECK (cooking_style IS NULL OR cooking_style IN ('less_oil', 'normal', 'more_oil'));
  END IF;
END $$;

-- 区分手动/拍照来源，便于报告说明数据构成。
ALTER TABLE diet.meal_logs ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_logs_source_check'
      AND conrelid = 'diet.meal_logs'::regclass
  ) THEN
    ALTER TABLE diet.meal_logs
      ADD CONSTRAINT meal_logs_source_check
      CHECK (source IN ('manual', 'photo'));
  END IF;
END $$;

-- 运动估算可追溯：用了哪个活动代码、MET、体重和公式版本。
ALTER TABLE diet.activity_logs
  ADD COLUMN IF NOT EXISTS activity_code text,
  ADD COLUMN IF NOT EXISTS met_value numeric(4, 2),
  ADD COLUMN IF NOT EXISTS weight_kg numeric(5, 2),
  ADD COLUMN IF NOT EXISTS calculation_version text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'activity_logs_met_value_check'
      AND conrelid = 'diet.activity_logs'::regclass
  ) THEN
    ALTER TABLE diet.activity_logs
      ADD CONSTRAINT activity_logs_met_value_check
      CHECK (met_value IS NULL OR (met_value > 0 AND met_value < 30));
  END IF;
END $$;

ALTER TABLE diet.food_aliases ENABLE ROW LEVEL SECURITY;
