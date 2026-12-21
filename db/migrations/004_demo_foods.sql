-- 004: 演示食物库（幂等）。
-- 为已有数据库补齐与测试库一致的 4 条演示食物；固定 UUID 与
-- backend/scripts/prepare-test-db.ts 及前端 E2E 中“米饭”的 ID 保持一致。
-- 按 id 或 name 去重，可在已有库/测试库上重复执行。
INSERT INTO diet.foods (
  id,
  name,
  source_name,
  kcal_per_100g,
  protein_g_per_100g,
  carbs_g_per_100g,
  fat_g_per_100g
)
SELECT
  v.id::uuid,
  v.name,
  '演示食物库',
  v.kcal,
  v.protein,
  v.carbs,
  v.fat
FROM (
  VALUES
    ('06230515-ca98-45b8-a4eb-9dc008085ee6', '米饭', 116, 2.6, 25.9, 0.3),
    ('6b9dbfb8-4192-4a1a-9c3b-d000197a5dad', '番茄炒蛋', 85, 4.8, 3.9, 5.6),
    ('1f0c125c-6257-40aa-b051-0a370836e98c', '苹果', 52, 0.3, 13.8, 0.2),
    ('2d1d1244-a1b4-47bb-a0d5-d0a2c1a915da', '鸡胸肉', 133, 24.6, 0, 2.5)
) AS v(id, name, kcal, protein, carbs, fat)
WHERE NOT EXISTS (
  SELECT 1
  FROM diet.foods f
  WHERE f.id = v.id::uuid OR f.name = v.name
);
