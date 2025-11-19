// Calendar event type
export interface CalendarEvent {
  id: string;
  summary: string;
  start: string;
  end: string;
  calendarId: string;
  calendarName: string;
  meetingUrl?: string;
}
