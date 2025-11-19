import { CalendarEvent } from "../types";
import { loadSelectedCalendars } from "../stores/calendars";
import { getCalendarEvents } from "./google";

// Get events for today
export const getUpcomingEvents = async (): Promise<{
  today: CalendarEvent[];
}> => {
  try {
    console.log("[Events] Fetching upcoming events...");
    const calendarIds = await loadSelectedCalendars();
    console.log("[Events] Selected calendars:", calendarIds.length);
    if (calendarIds.length === 0) {
      console.log("[Events] No calendars selected");
      return { today: [] };
    }

    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const endOfToday = new Date(startOfToday);
    endOfToday.setDate(endOfToday.getDate() + 1);

    console.log("[Events] Calling getCalendarEvents...");
    const allEvents = await getCalendarEvents(
      calendarIds,
      startOfToday,
      endOfToday,
    );
    console.log("[Events] Got", allEvents.length, "total events");

    const today: CalendarEvent[] = [];

    allEvents.forEach((event) => {
      const eventDate = new Date(event.start);
      const eventEnd = new Date(event.end);
      // Only include events that start today and haven't ended yet
      if (
        eventDate.toDateString() === startOfToday.toDateString() &&
        eventEnd > now
      ) {
        today.push(event);
      }
    });

    console.log("[Events] Categorized:", {
      today: today.length,
    });
    return { today };
  } catch (error) {
    console.error("[Events] Error fetching upcoming events:", error);
    if (error instanceof Error) {
      console.error("[Events] Error message:", error.message);
      console.error("[Events] Stack trace:", error.stack);
    }
    return { today: [] };
  }
};
