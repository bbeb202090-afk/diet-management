import { z } from "zod";
import { validationError } from "../http/errors";

export function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw validationError(zodFields(result.error));
  }
  return result.data;
}

export function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        fields[key] = "不支持的字段";
      }
      continue;
    }
    const path = issue.path.length > 0 ? issue.path.join(".") : "_";
    if (!fields[path]) {
      fields[path] = issue.message;
    }
  }
  return fields;
}
