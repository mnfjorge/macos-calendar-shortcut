import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } from "electron";
import path from "node:path";
import started from "electron-squirrel-startup";
import dotenv from "dotenv";
import {
  connectGoogleCalendar,
  getCalendarStatus,
  getCalendarsList,
  getCalendarEvents,
  initOAuth2Client,
  loadSavedToken,
  setOAuth2Client,
  CalendarEvent,
} from "./auth";
import {
  loadSelectedCalendars,
  saveSelectedCalendars,
} from "./calendar-storage";

// Load environment variables
dotenv.config();

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Global error handlers to catch crashes
process.on("uncaughtException", (error) => {
  console.error("[App] Uncaught Exception:", error);
  if (error instanceof Error) {
    console.error("[App] Error message:", error.message);
    console.error("[App] Stack trace:", error.stack);
  }
  // Don't exit - let the app try to continue
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[App] Unhandled Rejection at:", promise, "reason:", reason);
});

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let refreshInterval: NodeJS.Timeout | null = null;

const createWindow = () => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // Open the DevTools.
  mainWindow.webContents.openDevTools();
};

// Format time for display
const formatTime = (dateString: string): string => {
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

// Format time until event (e.g., "in 2 hours", "in 30 minutes")
const formatTimeUntil = (dateString: string): string => {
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
    return `in ${diffDays} day${diffDays > 1 ? "s" : ""}`;
  } else if (diffHours > 0) {
    const remainingMinutes = diffMinutes % 60;
    if (remainingMinutes === 0) {
      return `in ${diffHours} hour${diffHours > 1 ? "s" : ""}`;
    } else {
      return `in ${diffHours}h ${remainingMinutes}m`;
    }
  } else {
    return `in ${diffMinutes} minute${diffMinutes !== 1 ? "s" : ""}`;
  }
};

// Format event for menu display
const formatEventForMenu = (event: CalendarEvent): string => {
  const time = formatTime(event.start);
  // Truncate long event names (max 50 chars)
  const summary =
    event.summary.length > 50
      ? event.summary.substring(0, 47) + "..."
      : event.summary;
  return `${time} - ${summary}`;
};

// Get events for today and tomorrow
const getUpcomingEvents = async (): Promise<{
  today: CalendarEvent[];
  tomorrow: CalendarEvent[];
}> => {
  try {
    console.log("[Events] Fetching upcoming events...");
    const calendarIds = await loadSelectedCalendars();
    console.log("[Events] Selected calendars:", calendarIds.length);
    if (calendarIds.length === 0) {
      console.log("[Events] No calendars selected");
      return { today: [], tomorrow: [] };
    }

    const now = new Date();
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const endOfTomorrow = new Date(startOfToday);
    endOfTomorrow.setDate(endOfTomorrow.getDate() + 2);

    console.log("[Events] Calling getCalendarEvents...");
    const allEvents = await getCalendarEvents(
      calendarIds,
      startOfToday,
      endOfTomorrow,
    );
    console.log("[Events] Got", allEvents.length, "total events");

    const today: CalendarEvent[] = [];
    const tomorrow: CalendarEvent[] = [];
    const tomorrowDate = new Date(startOfToday);
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);

    allEvents.forEach((event) => {
      const eventDate = new Date(event.start);
      if (eventDate.toDateString() === startOfToday.toDateString()) {
        today.push(event);
      } else if (eventDate.toDateString() === tomorrowDate.toDateString()) {
        tomorrow.push(event);
      }
    });

    console.log("[Events] Categorized:", {
      today: today.length,
      tomorrow: tomorrow.length,
    });
    return { today, tomorrow };
  } catch (error) {
    console.error("[Events] Error fetching upcoming events:", error);
    if (error instanceof Error) {
      console.error("[Events] Error message:", error.message);
      console.error("[Events] Stack trace:", error.stack);
    }
    return { today: [], tomorrow: [] };
  }
};

// Update tray menu with events
const updateTrayMenu = async () => {
  if (!tray) {
    console.log("[Tray] updateTrayMenu called but tray is null");
    return;
  }

  try {
    console.log("[Tray] Updating menu...");
    const { today, tomorrow } = await getUpcomingEvents();
    console.log("[Tray] Events fetched:", {
      today: today.length,
      tomorrow: tomorrow.length,
    });
    const eventsToShow = today.length > 0 ? today : tomorrow;
    const dayLabel =
      today.length > 0 ? "Today" : tomorrow.length > 0 ? "Tomorrow" : "Today";

    // Get next upcoming event
    const allEvents = [...today, ...tomorrow];
    const nextEvent = allEvents.length > 0 ? allEvents[0] : null;

    // Update tray title based on events (macOS only)
    // Always set a title to keep tray visible
    if (process.platform === "darwin" && tray) {
      try {
        // Sanitize function to remove problematic characters
        const sanitizeTitle = (text: string): string => {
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

        let title = "Calendar"; // Default title to keep tray visible
        if (nextEvent) {
          const timeUntil = formatTimeUntil(nextEvent.start);
          // Truncate event name if too long (menu bar has limited space)
          let eventName =
            nextEvent.summary.length > 30
              ? nextEvent.summary.substring(0, 27) + "..."
              : nextEvent.summary;
          // Trim whitespace to avoid double spaces
          eventName = eventName.trim();
          title = sanitizeTitle(`${eventName} ${timeUntil}`);
        } else {
          title = "No upcoming events";
        }

        console.log("[Tray] Setting title to:", title);
        tray.setTitle(title);

        try {
          if (nextEvent) {
            tray.setToolTip(
              `${nextEvent.summary} - ${formatTime(nextEvent.start)}`,
            );
          } else {
            tray.setToolTip("No upcoming events");
          }
        } catch (tooltipError) {
          console.error("[Tray] Error setting tooltip:", tooltipError);
        }
      } catch (titleError) {
        console.error("[Tray] Error updating title:", titleError);
        if (titleError instanceof Error) {
          console.error("[Tray] Error message:", titleError.message);
          console.error("[Tray] Error stack:", titleError.stack);
        }
        // Always set a fallback title to keep tray visible
        if (tray) {
          try {
            tray.setTitle("Calendar");
            if (nextEvent) {
              tray.setToolTip(
                `${nextEvent.summary} - ${formatTime(nextEvent.start)}`,
              );
            } else {
              tray.setToolTip("No upcoming events");
            }
          } catch (fallbackError) {
            console.error(
              "[Tray] Error setting fallback title:",
              fallbackError,
            );
          }
        }
      }
    } else {
      // On non-macOS, just update tooltip
      if (tray) {
        try {
          if (nextEvent) {
            tray.setToolTip(
              `${nextEvent.summary} - ${formatTime(nextEvent.start)}`,
            );
          } else {
            tray.setToolTip("No upcoming events");
          }
        } catch (tooltipError) {
          console.error("[Tray] Error setting tooltip:", tooltipError);
        }
      }
    }

    // Build menu
    const menuItems: Electron.MenuItemConstructorOptions[] = [];

    if (eventsToShow.length === 0) {
      if (today.length === 0 && tomorrow.length === 0) {
        menuItems.push({
          label: "No events today or tomorrow",
          enabled: false,
        });
      } else {
        menuItems.push({
          label: `No events ${dayLabel.toLowerCase()}`,
          enabled: false,
        });
      }
    } else {
      menuItems.push({
        label: dayLabel,
        enabled: false,
      });
      menuItems.push({ type: "separator" });

      eventsToShow.forEach((event) => {
        menuItems.push({
          label: formatEventForMenu(event),
          toolTip: `${event.calendarName}: ${event.summary}`,
        });
      });
    }

    menuItems.push({ type: "separator" });
    menuItems.push({
      label: "Refresh",
      click: () => {
        updateTrayMenu();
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
        const errorMenu = Menu.buildFromTemplate([
          { label: "Error loading events", enabled: false },
          { type: "separator" },
          { label: "Refresh", click: () => updateTrayMenu() },
          { label: "Quit", click: () => app.quit() },
        ]);
        tray.setContextMenu(errorMenu);
        if (process.platform === "darwin" && tray) {
          try {
            tray.setTitle("Error loading events");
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

// Create tray with text instead of icon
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
      tray.setToolTip("Calendar Shortcut");
    } catch (tooltipError) {
      console.error("[Tray] Error setting tooltip:", tooltipError);
    }

    // Set up initial menu first (will be empty until connection is ready)
    console.log("[Tray] Setting up initial menu...");
    const initialMenu = Menu.buildFromTemplate([
      { label: "Loading...", enabled: false },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]);
    tray.setContextMenu(initialMenu);
    console.log("[Tray] Initial menu set");

    // Set initial title to "Loading..." after menu is set (macOS only - shows text in menu bar)
    // Setting title after menu ensures tray stays visible
    if (process.platform === "darwin") {
      // Use a small delay to ensure menu is fully set first
      setTimeout(() => {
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
      }, 50);
    }

    // Set up periodic refresh (every 5 minutes)
    if (refreshInterval) {
      clearInterval(refreshInterval);
    }
    refreshInterval = setInterval(
      () => {
        if (tray) {
          updateTrayMenu();
        }
      },
      5 * 60 * 1000,
    );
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

// Register all IPC handlers
const registerIpcHandlers = () => {
  ipcMain.handle("connect-google-calendar", async () => {
    const result = await connectGoogleCalendar(mainWindow);
    // Refresh tray menu after connection
    if (result.success && tray) {
      setTimeout(() => updateTrayMenu(), 1000);
    }
    return result;
  });

  ipcMain.handle("get-calendar-status", async () => {
    return getCalendarStatus();
  });

  ipcMain.handle("get-calendars-list", async () => {
    try {
      return { success: true, calendars: await getCalendarsList() };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
        calendars: [],
      };
    }
  });

  ipcMain.handle(
    "save-selected-calendars",
    async (_event, calendarIds: string[]) => {
      try {
        await saveSelectedCalendars(calendarIds);
        // Refresh tray menu after saving calendars
        if (tray) {
          setTimeout(() => updateTrayMenu(), 500);
        }
        return { success: true };
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        };
      }
    },
  );

  ipcMain.handle("load-selected-calendars", async () => {
    try {
      const calendarIds = await loadSelectedCalendars();
      return { success: true, calendarIds };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
        calendarIds: [],
      };
    }
  });
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on("ready", async () => {
  // Register IPC handlers
  registerIpcHandlers();

  createWindow();
  const client = initOAuth2Client();
  setOAuth2Client(client);

  // Create tray icon first
  createTray();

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

  // Update tray menu after token is loaded (only if tray was created successfully)
  if (tray) {
    console.log("[App] Scheduling tray menu update...");
    setTimeout(() => {
      try {
        console.log("[App] Calling updateTrayMenu...");
        updateTrayMenu().catch((error) => {
          console.error("[App] Unhandled error in updateTrayMenu:", error);
        });
      } catch (error) {
        console.error("[App] Error calling updateTrayMenu:", error);
      }
    }, 1000);
  } else {
    console.log("[App] Tray not created, skipping menu update");
  }
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
// On macOS with tray, keep the app running even when windows are closed
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
  // On macOS, don't quit - let the tray icon keep the app alive
});

app.on("activate", () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

app.on("before-quit", () => {
  // Clean up interval
  if (refreshInterval) {
    clearInterval(refreshInterval);
    refreshInterval = null;
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
