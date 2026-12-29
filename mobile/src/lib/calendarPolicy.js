export const LOCAL_CALENDAR_NAME = "Sherlly";

export function isWritableCalendar(calendar) {
  return Boolean(calendar?.id && calendar.allowsModifications !== false);
}

export function getLocalCalendarDetails({ entityType, accessLevel, timeZone }) {
  return {
    name: LOCAL_CALENDAR_NAME,
    title: LOCAL_CALENDAR_NAME,
    color: "#087F6A",
    ownerAccount: LOCAL_CALENDAR_NAME,
    accessLevel,
    source: { name: LOCAL_CALENDAR_NAME, isLocalAccount: true },
    entityType,
    timeZone,
    isVisible: true,
    isSynced: true,
    allowsModifications: true,
  };
}
