import { Tray, nativeImage, Menu, app } from "electron";
import { getUpcomingEvents } from "./calendar";
import { formatTime, formatEventForMenu, getTrayTitle } from "../utils";
import { openEventInCalendar } from "./google";
import { CalendarEvent } from "../types";

let tray: Tray | null = null;
let refreshInterval: NodeJS.Timeout | null = null;
let showWindowCallback: (() => void) | null = null;
let cachedEvents: CalendarEvent[] = [];
let lastFetchTime = 0;
const GOOGLE_CALENDAR_FETCH_INTERVAL = 30 * 60 * 1000; // 30 minutes

const createTray = () => {
  try {
    console.log("[Tray] Starting tray creation...");

    // On macOS, use an empty image to allow text display via setTitle()
    // The tray will show text instead of an icon
    let icon: Electron.NativeImage;

    if (process.platform === "darwin") {
      // On macOS, use createEmpty() for text-only tray
      console.log("[Tray] Creating empty icon for text display...");
      icon = nativeImage.createEmpty();
      // Add a minimal representation to ensure tray stays visible
      icon.addRepresentation({
        scaleFactor: 1,
        width: 1,
        height: 1,
        buffer: Buffer.from([0, 0, 0, 0]), // Fully transparent 1x1 pixel
      });
    } else {
      // On other platforms, create a minimal icon
      const size = 16;
      const canvas = Buffer.alloc(size * size * 4);
      for (let i = 0; i < size * size * 4; i += 4) {
        canvas[i] = 0;
        canvas[i + 1] = 0;
        canvas[i + 2] = 0;
        canvas[i + 3] = 0;
      }
      icon = nativeImage.createFromBuffer(canvas, {
        width: size,
        height: size,
      });
    }

    if (!icon) {
      throw new Error("Failed to create icon");
    }

    console.log("[Tray] Creating Tray object...");
    tray = new Tray(icon);
    console.log("[Tray] Tray object created");

    // Set tooltip first
    try {
      tray.setToolTip("My next meeting");
    } catch (tooltipError) {
      console.error("[Tray] Error setting tooltip:", tooltipError);
    }

    // Set up initial menu first (will be empty until connection is ready)
    console.log("[Tray] Setting up initial menu...");
    const initialMenuItems: Electron.MenuItemConstructorOptions[] = [
      { label: "Loading...", enabled: false },
      { type: "separator" },
    ];

    if (showWindowCallback) {
      initialMenuItems.push({
        label: "Settings",
        click: () => {
          showWindowCallback?.();
        },
      });
      initialMenuItems.push({ type: "separator" });
    }

    initialMenuItems.push({ label: "Quit", click: () => app.quit() });

    const initialMenu = Menu.buildFromTemplate(initialMenuItems);
    tray.setContextMenu(initialMenu);
    console.log("[Tray] Initial menu set");

    // Set initial title to "Loading..." after menu is set (macOS only - shows text in menu bar)
    // Setting title after menu ensures tray stays visible
    if (process.platform === "darwin") {
      // Use a small delay to ensure menu is fully set first
      if (tray) {
        try {
          tray.setTitle("Loading...");
          console.log("[Tray] Title set to 'Loading...'");
        } catch (titleError) {
          console.error("[Tray] Error setting title:", titleError);
          if (titleError instanceof Error) {
            console.error("[Tray] Error message:", titleError.message);
            console.error("[Tray] Error stack:", titleError.stack);
          }
          // Continue even if title setting fails
        }
      }
    }

    startTrayRefreshInterval();
    console.log("[Tray] Tray setup complete");
  } catch (error) {
    console.error("[Tray] Error creating tray:", error);
    if (error instanceof Error) {
      console.error("[Tray] Error message:", error.message);
      console.error("[Tray] Stack trace:", error.stack);
    }
    // Don't crash the app if tray creation fails
    // The app can still work without the tray icon
    tray = null;
  }
};

export function initTray(showWindow: () => void) {
  showWindowCallback = showWindow;
  createTray();
}

// Update tray menu with events
export const updateTrayMenu = async (forceRefresh = false) => {
  if (!tray) {
    console.log("[Tray] updateTrayMenu called but tray is null");
    return;
  }

  try {
    console.log("[Tray] Updating menu...");
    const now = Date.now();
    const timeSinceLastFetch = now - lastFetchTime;

    // Only fetch from Google Calendar if 30 minutes have passed or force refresh
    if (
      forceRefresh ||
      timeSinceLastFetch >= GOOGLE_CALENDAR_FETCH_INTERVAL ||
      lastFetchTime === 0
    ) {
      console.log("[Tray] Fetching events from Google Calendar...");
      const { today } = await getUpcomingEvents();
      cachedEvents = today;
      lastFetchTime = now;
      console.log("[Tray] Events fetched:", {
        today: today.length,
      });
    } else {
      console.log(
        "[Tray] Using cached events (last fetch was",
        Math.round(timeSinceLastFetch / 1000 / 60),
        "minutes ago)",
      );
    }

    // Filter out events that have ended (since we refresh every minute)
    const nowDate = new Date();
    const eventsToShow = cachedEvents.filter((event) => {
      const eventEnd = new Date(event.end);
      return eventEnd > nowDate;
    });

    // Get next upcoming event
    const nextEvent = eventsToShow.length > 0 ? eventsToShow[0] : null;

    // Update tray title based on events (macOS only)
    // Always set a title to keep tray visible
    if (process.platform === "darwin" && tray) {
      const title = getTrayTitle(nextEvent);
      console.log("[Tray] Setting title to:", title);
      tray.setTitle(title);
    }

    // Update tooltip
    if (nextEvent) {
      tray.setToolTip(`${nextEvent.summary} - ${formatTime(nextEvent.start)}`);
    } else {
      tray.setToolTip("No upcoming events");
    }

    // Build menu
    const menuItems: Electron.MenuItemConstructorOptions[] = [];
    if (eventsToShow.length === 0) {
      menuItems.push({
        label: `No more events today`,
        enabled: false,
      });
    } else {
      eventsToShow.forEach((event) => {
        menuItems.push({
          label: formatEventForMenu(event),
          toolTip: `${event.calendarName}: ${event.summary}`,
          click: () => {
            openEventInCalendar(event);
          },
        });
      });
    }

    menuItems.push({ type: "separator" });

    // Add Settings menu item if showWindow callback is available
    if (showWindowCallback) {
      menuItems.push({
        label: "Settings",
        click: () => {
          showWindowCallback?.();
        },
      });
    }

    menuItems.push({
      label: "Refresh",
      click: () => {
        updateTrayMenu(true); // Force refresh from Google Calendar
      },
    });
    menuItems.push({
      label: "Quit",
      click: () => {
        app.quit();
      },
    });

    console.log("[Tray] Building menu with", menuItems.length, "items");
    const contextMenu = Menu.buildFromTemplate(menuItems);
    tray.setContextMenu(contextMenu);
    console.log("[Tray] Menu updated successfully");
  } catch (error) {
    console.error("[Tray] Error updating tray menu:", error);
    if (error instanceof Error) {
      console.error("[Tray] Error message:", error.message);
      console.error("[Tray] Stack trace:", error.stack);
    }
    try {
      if (tray) {
        const errorMenuItems: Electron.MenuItemConstructorOptions[] = [
          { label: "Error loading events", enabled: false },
          { type: "separator" },
        ];

        if (showWindowCallback) {
          errorMenuItems.push({
            label: "Settings",
            click: () => {
              showWindowCallback?.();
            },
          });
        }

        errorMenuItems.push(
          { label: "Refresh", click: () => updateTrayMenu(true) }, // Force refresh from Google Calendar
          { label: "Quit", click: () => app.quit() },
        );

        const errorMenu = Menu.buildFromTemplate(errorMenuItems);
        tray.setContextMenu(errorMenu);
        if (process.platform === "darwin" && tray) {
          try {
            tray.setTitle("Error");
          } catch (titleError) {
            console.error("[Tray] Error setting error title:", titleError);
            if (titleError instanceof Error) {
              console.error("[Tray] Error message:", titleError.message);
            }
          }
        }
        if (tray) {
          try {
            tray.setToolTip("Error loading calendar events");
          } catch (tooltipError) {
            console.error("[Tray] Error setting error tooltip:", tooltipError);
          }
        }
      }
    } catch (menuError) {
      console.error("[Tray] Error creating error menu:", menuError);
    }
  }
};

function startTrayRefreshInterval() {
  stopTrayRefreshInterval();

  refreshInterval = setInterval(
    () => {
      if (tray) {
        updateTrayMenu();
      }
    },
    1 * 60 * 1000, // 1 minute
  );
  updateTrayMenu();
}

export function stopTrayRefreshInterval() {
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
}
