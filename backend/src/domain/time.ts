import { DateTime, IANAZone } from "luxon";
import { z } from "zod";
import { ApiError } from "../http/errors";

export const dateSchema = /^\d{4}-\d{2}-\d{2}$/;

export const dateQuerySchema = z.object({
  date: z
    .string()
    .regex(dateSchema, "日期格式必须是 YYYY-MM-DD"),
});

export function isIanaTimeZone(timeZone: string): boolean {
  return IANAZone.isValidZone(timeZone);
}

export function assertValidTimeZone(timeZone: string): void {
  if (!isIanaTimeZone(timeZone)) {
    throw new ApiError(422, "VALIDATION_ERROR", "输入不合法", {
      timeZone: "必须是合法的 IANA 时区，例如 Asia/Shanghai",
    });
  }
}

export type LocalDayRange = {
  start: Date;
  end: Date;
};

/**
 * Converts a local calendar date (YYYY-MM-DD) in the user's time zone into a
 * half-open UTC interval [start, next midnight). DST transitions are handled by
 * Luxon, so a 23/25 hour day is still exactly one local day.
 */
export function getLocalDayRange(
  date: string,
  timeZone: string,
): LocalDayRange {
  if (!isIanaTimeZone(timeZone)) {
    throw new ApiError(
      500,
      "INVALID_USER_TIME_ZONE",
      "用户时区配置不合法，请联系管理员",
    );
  }

  const start = DateTime.fromISO(date, { zone: timeZone }).startOf("day");
  if (!start.isValid || start.toISODate() !== date) {
    throw new ApiError(422, "VALIDATION_ERROR", "输入不合法", {
      date: "日期不合法，必须是 YYYY-MM-DD",
    });
  }

  const end = start.plus({ days: 1 });
  return {
    start: start.toUTC().toJSDate(),
    end: end.toUTC().toJSDate(),
  };
}
