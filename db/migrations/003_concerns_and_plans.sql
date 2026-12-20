-- 003: 第四版「我的困扰与行动计划」。
-- 新增困扰、困扰分析结果、一周计划草稿与计划项四张表。
-- 本迁移是幂等的：可以在已有测试库上重复执行，也适用于线上前向迁移。
-- 计划中的运动只存在于 weekly_plan_items（category = 'activity'），
-- 不会写入 activity_logs，也不会计入实际运动量或联合报告。

-- 用户困扰：归属由服务端从匿名会话取得。
CREATE TABLE IF NOT EXISTS diet.concerns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT concerns_title_check CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  CONSTRAINT concerns_description_check CHECK (btrim(description) <> '' AND char_length(description) <= 2000),
  CONSTRAINT concerns_user_id_id_key UNIQUE (user_id, id)
);

CREATE INDEX IF NOT EXISTS concerns_user_updated_idx
  ON diet.concerns (user_id, updated_at DESC);

-- 每次成功分析保存一条结果；模型失败时不写库，可直接重试。
CREATE TABLE IF NOT EXISTS diet.concern_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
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
    REFERENCES diet.concerns(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS concern_analyses_user_concern_created_idx
  ON diet.concern_analyses (user_id, concern_id, created_at DESC);

-- 一周计划：初始为 draft，采用后变为 adopted；adopted_at 与状态成对一致。
-- recent_summary 只在 include_recent_summary = true（用户主动勾选）时有值。
CREATE TABLE IF NOT EXISTS diet.weekly_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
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
  CONSTRAINT weekly_plans_user_id_id_key UNIQUE (user_id, id),
  CONSTRAINT weekly_plans_concern_fkey
    FOREIGN KEY (user_id, concern_id)
    REFERENCES diet.concerns(user_id, id)
    ON DELETE CASCADE,
  CONSTRAINT weekly_plans_analysis_fkey
    FOREIGN KEY (analysis_id)
    REFERENCES diet.concern_analyses(id)
    ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS weekly_plans_user_concern_created_idx
  ON diet.weekly_plans (user_id, concern_id, created_at DESC);

-- 计划项：仅属于草稿计划的可编辑安排；category = 'activity' 只是计划，
-- 不是 activity_logs 中的实际运动记录。
CREATE TABLE IF NOT EXISTS diet.weekly_plan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES diet.users(id) ON DELETE CASCADE,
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
    REFERENCES diet.weekly_plans(user_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS weekly_plan_items_user_plan_position_idx
  ON diet.weekly_plan_items (user_id, plan_id, position);

ALTER TABLE diet.concerns ENABLE ROW LEVEL SECURITY;
ALTER TABLE diet.concern_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE diet.weekly_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE diet.weekly_plan_items ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE diet.concerns IS '用户困扰，归属只来自匿名会话。';
COMMENT ON TABLE diet.concern_analyses IS '困扰的文字 Agent 分析结果（可能影响因素与可尝试行动），失败时不写库。';
COMMENT ON TABLE diet.weekly_plans IS '一周计划：draft 可编辑，adopted 幂等保存；recent_summary 仅在主动勾选时写入。';
COMMENT ON TABLE diet.weekly_plan_items IS '一周计划单项；运动项只是安排，不写入 activity_logs。';
