const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Strictly validates that a string is a real calendar date in YYYY-MM-DD format.
 * Rejects JavaScript Date coercion such as "2026-02-30" or "2026-13-01".
 */
function isValidCalendarDate(dateString) {
  if (typeof dateString !== "string" || !ISO_DATE_REGEX.test(dateString)) {
    return false;
  }

  const [year, month, day] = dateString.split("-").map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Returns today's date as YYYY-MM-DD in the configured IANA timezone.
 */
function getTodayInTimezone(timezone = "UTC") {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(new Date());
}

function isFutureDate(dateString, timezone = "UTC") {
  return dateString > getTodayInTimezone(timezone);
}

function getMonthToDateBounds(dateString) {
  const [year, month] = dateString.split("-").map(Number);
  const startDate = `${year}-${String(month).padStart(2, "0")}-01`;
  return {
    startDate,
    endDate: dateString,
  };
}

function getPreviousMonthBounds(dateString) {
  const [year, month] = dateString.split("-").map(Number);
  // Day 0 of current month (0-indexed month - 1) is the last day of previous month.
  const prevEndDate = new Date(Date.UTC(year, month - 1, 0));
  const prevYear = prevEndDate.getUTCFullYear();
  const prevMonth = prevEndDate.getUTCMonth() + 1;
  const prevLastDay = prevEndDate.getUTCDate();

  return {
    startDate: `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`,
    endDate: `${prevYear}-${String(prevMonth).padStart(2, "0")}-${String(
      prevLastDay
    ).padStart(2, "0")}`,
  };
}

module.exports = {
  ISO_DATE_REGEX,
  isValidCalendarDate,
  getTodayInTimezone,
  isFutureDate,
  getMonthToDateBounds,
  getPreviousMonthBounds,
};
