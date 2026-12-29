import holidayDates from "../../../shared/chinaHolidays.json";

const holidayDateSet = new Set(Object.values(holidayDates).flat());

export function isChinaHolidayDate(dateKey) {
  return holidayDateSet.has(String(dateKey || ""));
}
