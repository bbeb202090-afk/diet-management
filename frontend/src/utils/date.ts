export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Parses YYYY-MM-DD at local noon so DST shifts can never move the day. */
export function parseDateString(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12, 0, 0, 0);
}

export function addDays(value: string, days: number): string {
  const date = parseDateString(value);
  date.setDate(date.getDate() + days);
  return toDateString(date);
}

export function todayString(): string {
  return toDateString(new Date());
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function formatDayLabel(value: string): string {
  const date = parseDateString(value);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()] ?? ""}`;
}

export function relativeDayLabel(value: string): string {
  const today = todayString();
  if (value === today) {
    return "今天";
  }
  if (value === addDays(today, -1)) {
    return "昨天";
  }
  if (value === addDays(today, 1)) {
    return "明天";
  }
  return "";
}

export function nowTimeString(): string {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

/** Combines a local date and local time into an offset-aware ISO timestamp. */
export function combineDateAndTime(date: string, time: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(
    year ?? 1970,
    (month ?? 1) - 1,
    day ?? 1,
    hour ?? 0,
    minute ?? 0,
    0,
    0,
  ).toISOString();
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "--:--";
  }
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function formatNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Math.round(value * 100) / 100);
}

export function formatDateTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

const DATE_QUERY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True only for a real calendar day in `YYYY-MM-DD` form. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = DATE_QUERY_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Reads a date from a URL query value. Missing or malformed values fall back
 * to today so every page always has a usable local day.
 */
export function normalizeDateQuery(
  value: unknown,
  fallback: string = todayString(),
): string {
  return isValidDateString(value) ? value : fallback;
}
