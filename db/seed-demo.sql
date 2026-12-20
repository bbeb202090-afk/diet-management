-- Demo foods for local development only. Safe to run repeatedly.
INSERT INTO diet.foods (
  name,
  source_name,
  kcal_per_100g,
  protein_g_per_100g,
  carbs_g_per_100g,
  fat_g_per_100g
)
SELECT
  v.name,
  v.source_name,
  v.kcal,
  v.protein,
  v.carbs,
  v.fat
FROM (
  VALUES
    ('米饭', '演示食物库', 116, 2.6, 25.9, 0.3),
    ('番茄炒蛋', '演示食物库', 85, 4.8, 3.9, 5.6),
    ('苹果', '演示食物库', 52, 0.3, 13.8, 0.2),
    ('鸡胸肉', '演示食物库', 133, 24.6, 0, 2.5)
) AS v(name, source_name, kcal, protein, carbs, fat)
WHERE NOT EXISTS (
  SELECT 1 FROM diet.foods f WHERE f.name = v.name
);
