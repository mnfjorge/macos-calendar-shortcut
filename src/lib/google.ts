import { BrowserWindow, shell } from "electron";
import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { saveToken, loadToken, deleteToken } from "../stores/token";
import { deleteSelectedCalendars } from "../stores/calendars";
import { CalendarEvent } from "../types";

let oauth2Client: OAuth2Client | null = null;
let isConnected = false;

// Initialize OAuth2 client
const initOAuth2Client = (): OAuth2Client | null => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/oauth2callback";

  if (!clientId || !clientSecret) {
    console.warn("Google OAuth credentials not found in environment variables");
    return null;
  }

  return new OAuth2Client({
    clientId,
    clientSecret,
    redirectUri,
  });
};

// Get authorization URL
const getAuthUrl = (oauth2Client: OAuth2Client): string => {
  const scopes = [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/calendar.events",
  ];

  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: scopes,
    prompt: "consent",
  });
};

// Refresh access token if expired
export const refreshTokenIfNeeded = async (
  client: OAuth2Client,
): Promise<boolean> => {
  try {
    const credentials = client.credentials;

    // Check if token is expired (with 5 minute buffer)
    if (
      credentials.expiry_date &&
      credentials.expiry_date <= Date.now() + 5 * 60 * 1000
    ) {
      if (credentials.refresh_token) {
        console.log("Access token expired, refreshing...");
        const { credentials: newCredentials } =
          await client.refreshAccessToken();
        client.setCredentials(newCredentials);
        await saveToken(newCredentials);
        return true;
      } else {
        console.warn("Token expired and no refresh token available");
        return false;
      }
    }
    return true;
  } catch (error) {
    console.error("Error refreshing token:", error);
    return false;
  }
};

export async function initGoogleClient(mainWindow: BrowserWindow | null) {
  if (!oauth2Client) {
    oauth2Client = initOAuth2Client();
  }

  // Try to load saved token
  try {
    console.log("[App] Loading saved token...");
    await loadSavedToken(mainWindow).catch((error) => {
      console.error("[App] Error in loadSavedToken promise:", error);
      if (error instanceof Error) {
        console.error("[App] Error message:", error.message);
        console.error("[App] Stack trace:", error.stack);
      }
    });
    console.log("[App] Token loaded (or no token to load)");
  } catch (error) {
    console.error("[App] Error loading token (sync):", error);
    if (error instanceof Error) {
      console.error("[App] Error message:", error.message);
      console.error("[App] Stack trace:", error.stack);
    }
  }
}

// Connect to Google Calendar (OAuth flow)
export const connectGoogleCalendar = async (
  mainWindow: BrowserWindow | null,
): Promise<{ success: boolean; error?: string; message?: string }> => {
  try {
    if (!oauth2Client) {
      oauth2Client = initOAuth2Client();
    }

    if (!oauth2Client) {
      return {
        success: false,
        error:
          "Google OAuth credentials not configured. Please set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET environment variables.",
      };
    }

    const authUrl = getAuthUrl(oauth2Client);

    // Open OAuth URL in a new window
    const authWindow = new BrowserWindow({
      width: 500,
      height: 600,
      show: true,
    });

    authWindow.loadURL(authUrl);

    // Listen for the OAuth callback
    return new Promise((resolve, reject) => {
      const handleNavigation = (url: string) => {
        try {
          const urlObj = new URL(url);
          if (
            urlObj.pathname === "/oauth2callback" ||
            urlObj.searchParams.has("code")
          ) {
            const code = urlObj.searchParams.get("code");

            if (code && oauth2Client) {
              oauth2Client.getToken(code, (err, token) => {
                authWindow.close();

                if (err) {
                  reject({
                    success: false,
                    error: `Failed to retrieve access token: ${err.message}`,
                  });
                  return;
                }

                if (token && oauth2Client) {
                  oauth2Client.setCredentials(token);

                  // Save token to disk for future use
                  // The token includes refresh_token when access_type is 'offline'
                  saveToken(token).catch((err) => {
                    console.error("Failed to save token:", err);
                  });

                  isConnected = true;

                  // Notify renderer of status change
                  if (mainWindow) {
                    mainWindow.webContents.send(
                      "calendar-status-change",
                      "connected",
                    );
                  }

                  resolve({
                    success: true,
                    message: "Successfully connected to Google Calendar",
                  });
                }
              });
            } else if (urlObj.searchParams.has("error")) {
              authWindow.close();
              reject({
                success: false,
                error: `Authentication failed: ${urlObj.searchParams.get("error")}`,
              });
            }
          }
        } catch (error) {
          // Invalid URL, ignore
        }
      };

      authWindow.webContents.on("will-redirect", (event, navigationUrl) => {
        handleNavigation(navigationUrl);
      });

      authWindow.webContents.on(
        "did-fail-load",
        (event, errorCode, errorDescription, validatedURL) => {
          // Handle failed loads
          if (validatedURL && validatedURL.includes("oauth2callback")) {
            handleNavigation(validatedURL);
          }
        },
      );

      authWindow.on("closed", () => {
        if (!isConnected) {
          reject({
            success: false,
            error: "Authentication window was closed",
          });
        }
      });
    });
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error occurred",
    };
  }
};

// Get calendar connection status
export const getCalendarStatus = async (): Promise<{
  connected: boolean;
  message: string;
}> => {
  if (oauth2Client) {
    try {
      // Refresh token if needed
      const tokenValid = await refreshTokenIfNeeded(oauth2Client);

      if (!tokenValid) {
        isConnected = false;
        return { connected: false, message: "Connection expired or invalid" };
      }

      // Test the connection by getting calendar list
      const calendar = google.calendar({ version: "v3", auth: oauth2Client });
      await calendar.calendarList.list({ maxResults: 1 });
      isConnected = true;
      return { connected: true, message: "Connected to Google Calendar" };
    } catch (error) {
      isConnected = false;
      return { connected: false, message: "Connection expired or invalid" };
    }
  }
  return { connected: false, message: "Not connected to Google Calendar" };
};

// Load saved token on startup
export const loadSavedToken = async (
  mainWindow: BrowserWindow | null,
): Promise<void> => {
  try {
    if (!oauth2Client) {
      oauth2Client = initOAuth2Client();
    }

    if (!oauth2Client) {
      console.log("[Auth] No OAuth2 client available");
      return;
    }

    const savedToken = await loadToken();
    if (savedToken) {
      console.log("[Auth] Loading saved token...");
      oauth2Client.setCredentials(savedToken);

      // Refresh token if needed
      const tokenValid = await refreshTokenIfNeeded(oauth2Client);

      if (tokenValid) {
        // Test the connection
        try {
          const calendar = google.calendar({
            version: "v3",
            auth: oauth2Client,
          });
          await calendar.calendarList.list({ maxResults: 1 });
          isConnected = true;
          console.log(
            "[Auth] Successfully restored Google Calendar connection",
          );

          // Notify renderer of status change (wait for window to be ready)
          if (mainWindow && !mainWindow.isDestroyed()) {
            try {
              const sendStatusUpdate = () => {
                try {
                  if (
                    mainWindow &&
                    !mainWindow.isDestroyed() &&
                    !mainWindow.webContents.isDestroyed()
                  ) {
                    mainWindow.webContents.send(
                      "calendar-status-change",
                      "connected",
                    );
                  }
                } catch (sendError) {
                  console.error(
                    "[Auth] Error sending status update:",
                    sendError,
                  );
                }
              };

              // Wait for window to finish loading before sending message
              if (mainWindow.webContents.isLoading()) {
                mainWindow.webContents.once(
                  "did-finish-load",
                  sendStatusUpdate,
                );
              } else {
                // Window already loaded, send immediately
                sendStatusUpdate();
              }
            } catch (windowError) {
              console.error("[Auth] Error accessing window:", windowError);
            }
          }
        } catch (error) {
          console.error("[Auth] Failed to restore connection:", error);
          isConnected = false;
        }
      } else {
        isConnected = false;
      }
    } else {
      console.log("[Auth] No saved token found");
    }
  } catch (error) {
    console.error("[Auth] Error in loadSavedToken:", error);
    if (error instanceof Error) {
      console.error("[Auth] Error message:", error.message);
      console.error("[Auth] Stack trace:", error.stack);
    }
    // Don't throw - allow app to continue without token
  }
};

// Get list of calendars
export const getCalendarsList = async (): Promise<
  Array<{ id: string; summary: string }>
> => {
  if (!oauth2Client) {
    throw new Error("Not connected to Google Calendar");
  }

  try {
    // Refresh token if needed
    const tokenValid = await refreshTokenIfNeeded(oauth2Client);
    if (!tokenValid) {
      throw new Error("Token expired or invalid");
    }

    const calendar = google.calendar({ version: "v3", auth: oauth2Client });
    const response = await calendar.calendarList.list();

    if (!response.data.items) {
      return [];
    }

    return response.data.items.map((item) => ({
      id: item.id || "",
      summary: item.summary || "Untitled Calendar",
    }));
  } catch (error) {
    console.error("Error fetching calendars:", error);
    throw error;
  }
};

// Get calendar events for selected calendars
export const getCalendarEvents = async (
  calendarIds: string[],
  timeMin?: Date,
  timeMax?: Date,
): Promise<CalendarEvent[]> => {
  if (!oauth2Client) {
    throw new Error("Not connected to Google Calendar");
  }

  try {
    // Refresh token if needed
    const tokenValid = await refreshTokenIfNeeded(oauth2Client);
    if (!tokenValid) {
      throw new Error("Token expired or invalid");
    }

    const calendar = google.calendar({ version: "v3", auth: oauth2Client });
    const allEvents: CalendarEvent[] = [];

    // Get calendar names for display
    const calendarList = await calendar.calendarList.list();
    const calendarMap = new Map<string, string>();
    if (calendarList.data.items) {
      calendarList.data.items.forEach((item) => {
        if (item.id) {
          calendarMap.set(item.id, item.summary || "Untitled Calendar");
        }
      });
    }

    // Fetch events from each selected calendar
    for (const calendarId of calendarIds) {
      try {
        const response = await calendar.events.list({
          calendarId,
          timeMin: timeMin?.toISOString(),
          timeMax: timeMax?.toISOString(),
          maxResults: 50,
          singleEvents: true,
          orderBy: "startTime",
        });

        if (response.data.items) {
          response.data.items.forEach((item) => {
            if (item.start && item.summary) {
              const startDate = item.start.dateTime || item.start.date;
              const endDate = item.end?.dateTime || item.end?.date;
              if (startDate) {
                // Extract meeting URL from various possible locations
                let meetingUrl: string | undefined;

                // Check for hangoutLink (legacy format) on the event item
                if (item.hangoutLink) {
                  meetingUrl = item.hangoutLink;
                }
                // Check conferenceData for newer format
                else if (item.conferenceData?.entryPoints) {
                  // Try entryPoints for video conference links
                  const videoEntry = item.conferenceData.entryPoints.find(
                    (entry) => entry.entryPointType === "video",
                  );
                  if (videoEntry?.uri) {
                    meetingUrl = videoEntry.uri;
                  }
                }

                allEvents.push({
                  id: item.id || "",
                  summary: item.summary,
                  start: startDate,
                  end: endDate || startDate,
                  calendarId,
                  calendarName:
                    calendarMap.get(calendarId) || "Unknown Calendar",
                  meetingUrl,
                });
              }
            }
          });
        }
      } catch (error) {
        console.error(
          `Error fetching events from calendar ${calendarId}:`,
          error,
        );
        // Continue with other calendars even if one fails
      }
    }

    // Sort all events by start time
    allEvents.sort((a, b) => {
      return new Date(a.start).getTime() - new Date(b.start).getTime();
    });

    return allEvents;
  } catch (error) {
    console.error("Error fetching calendar events:", error);
    throw error;
  }
};

export const openEventInCalendar = async (event: CalendarEvent) => {
  if (event.meetingUrl) {
    shell.openExternal(event.meetingUrl);
  } else {
    console.error("No meeting URL found for event:", event);
  }
};

// Disconnect from Google Calendar (clear all stores)
export const disconnectGoogleCalendar = async (
  mainWindow: BrowserWindow | null,
): Promise<{ success: boolean; error?: string }> => {
  try {
    // Clear OAuth2 client
    oauth2Client = null;
    isConnected = false;

    // Delete token file
    await deleteToken();

    // Delete selected calendars file
    await deleteSelectedCalendars();

    // Notify renderer of status change
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("calendar-status-change", "disconnected");
    }

    console.log("Disconnected from Google Calendar and cleared all stores");
    return { success: true };
  } catch (error) {
    console.error("Error disconnecting from Google Calendar:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error occurred",
    };
  }
};
