import "dotenv/config";
import { app, BrowserWindow, ipcMain, clipboard } from "electron";
import path from "node:path";
import started from "electron-squirrel-startup";
import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getCalendarStatus,
  getCalendarsList,
  initGoogleClient,
} from "./lib/google";
import {
  loadSelectedCalendars,
  saveSelectedCalendars,
} from "./stores/calendars";
import { initTray, stopTrayRefreshInterval, updateTrayMenu } from "./lib/tray";
import { loadToken, saveToken } from "./stores/token";
import { Credentials } from "google-auth-library";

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

const createWindow = (show = true) => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    show: true, // show,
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
  // mainWindow.webContents.openDevTools();
};

// Function to show the main window (used by tray menu)
export const showMainWindow = () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
  } else {
    createWindow(true);
  }
};

// Register all IPC handlers
const registerIpcHandlers = () => {
  ipcMain.handle("connect-google-calendar", async () => {
    const result = await connectGoogleCalendar(mainWindow);
    // Refresh tray menu after connection
    if (result.success) {
      setTimeout(() => updateTrayMenu(true), 1000); // Force refresh after connecting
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
        setTimeout(() => updateTrayMenu(true), 500); // Force refresh after saving calendars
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

  ipcMain.handle("disconnect-google-calendar", async () => {
    const result = await disconnectGoogleCalendar(mainWindow);
    // Refresh tray menu after disconnection
    if (result.success) {
      setTimeout(() => updateTrayMenu(true), 500); // Force refresh after disconnecting
    }
    return result;
  });

  ipcMain.handle("copy-token", async () => {
    try {
      const token = await loadToken();
      if (!token) {
        return {
          success: false,
          error: "No token found",
        };
      }
      const tokenJson = JSON.stringify(token, null, 2);
      clipboard.writeText(tokenJson);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Unknown error occurred",
      };
    }
  });

  ipcMain.handle("save-token-from-clipboard", async () => {
    try {
      const clipboardText = clipboard.readText();
      if (!clipboardText) {
        return {
          success: false,
          error: "Clipboard is empty",
        };
      }

      // Try to parse the clipboard text as JSON
      let token: Credentials;
      try {
        token = JSON.parse(clipboardText) as Credentials;
      } catch (parseError) {
        return {
          success: false,
          error: "Invalid JSON format in clipboard",
        };
      }

      // Validate that it looks like a token
      if (!token.access_token && !token.refresh_token) {
        return {
          success: false,
          error: "Invalid token format: missing access_token or refresh_token",
        };
      }

      // Save the token
      await saveToken(token);

      // Reinitialize the Google client with the new token
      await initGoogleClient(mainWindow);

      // Refresh tray menu
      setTimeout(() => updateTrayMenu(true), 500); // Force refresh after saving token

      // Notify renderer of status change
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("calendar-status-change", "connected");
      }

      return { success: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Unknown error occurred",
      };
    }
  });
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(async () => {
  // Register IPC handlers
  registerIpcHandlers();

  await initGoogleClient(mainWindow);

  // Check if Google Calendar is already connected and token is valid
  const status = await getCalendarStatus();
  const shouldShowWindow = !status.connected;

  // Create window (hidden if already connected)
  createWindow(shouldShowWindow);

  app.on("activate", () => {
    // On OS X it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(true);
    } else {
      // If window exists but is hidden, show it
      showMainWindow();
    }
  });

  initTray(showMainWindow);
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

app.on("before-quit", () => {
  // Clean up interval
  stopTrayRefreshInterval();
});
