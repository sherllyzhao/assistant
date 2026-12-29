const holidayDates = require("../shared/chinaHolidays.json");
const holidayDateSet = new Set(Object.values(holidayDates).flat());

function isChinaHolidayDate(dateKey) {
  return holidayDateSet.has(String(dateKey || ""));
}

module.exports = { isChinaHolidayDate };
