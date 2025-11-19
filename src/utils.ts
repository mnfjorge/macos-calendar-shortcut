import { CalendarEvent } from "./types";

// Format time for display
export const formatTime = (dateString: string): string => {
  const date = new Date(dateString);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const isTomorrow =
    date.toDateString() ===
    new Date(now.getTime() + 24 * 60 * 60 * 1000).toDateString();

  if (isToday) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } else if (isTomorrow) {
    return `Tomorrow ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  } else {
    return date.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
};

// Format time until event (e.g., "2h", "1h10m", "30m")
export const formatTimeUntil = (dateString: string): string => {
  const eventDate = new Date(dateString);
  const now = new Date();
  const diffMs = eventDate.getTime() - now.getTime();

  if (diffMs < 0) {
    return "now";
  }

  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) {
    return `${diffDays}d`;
  } else if (diffHours > 0) {
    const remainingMinutes = diffMinutes % 60;
    if (remainingMinutes === 0) {
      return `${diffHours}h`;
    } else {
      return `${diffHours}h${remainingMinutes}m`;
    }
  } else {
    return `${diffMinutes}m`;
  }
};

// Format event for menu display
export const formatEventForMenu = (event: CalendarEvent): string => {
  const time = formatTime(event.start);
  // Truncate long event names (max 50 chars)
  const summary =
    event.summary.length > 50
      ? event.summary.substring(0, 47) + "..."
      : event.summary;
  return `${time} - ${summary}`;
};

// Sanitize function to remove problematic characters
export const sanitizeTitle = (text: string): string => {
  // Remove control characters and limit length
  // Filter out control characters (0x00-0x1F and 0x7F)
  let sanitized = "";
  for (let i = 0; i < text.length && sanitized.length < 50; i++) {
    const charCode = text.charCodeAt(i);
    if (charCode >= 32 && charCode !== 127) {
      sanitized += text[i];
    }
  }
  return sanitized || "Calendar"; // Fallback to "Calendar" if empty
};

export function getTrayTitle(nextEvent: CalendarEvent | null): string {
  let title = "Calendar"; // Default title to keep tray visible
  const maxLength = 10;
  if (nextEvent) {
    const timeUntil = formatTimeUntil(nextEvent.start);
    // Truncate event name if too long (menu bar has limited space)
    const eventName =
      nextEvent.summary.length > maxLength
        ? nextEvent.summary.substring(0, maxLength - 3).trim() + "..."
        : nextEvent.summary;
    title = sanitizeTitle(`${eventName} ${timeUntil}`);
  } else {
    title = "No events";
  }
  return title;
}
