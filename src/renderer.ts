/**
 * This file will automatically be loaded by vite and run in the "renderer" context.
 * To learn more about the differences between the "main" and the "renderer" context in
 * Electron, visit:
 *
 * https://electronjs.org/docs/tutorial/process-model
 *
 * By default, Node.js integration in this file is disabled. When enabling Node.js integration
 * in a renderer process, please be aware of potential security implications. You can read
 * more about security risks here:
 *
 * https://electronjs.org/docs/tutorial/security
 *
 * To enable Node.js integration in this file, open up `main.ts` and enable the `nodeIntegration`
 * flag:
 *
 * ```
 *  // Create the browser window.
 *  mainWindow = new BrowserWindow({
 *    width: 800,
 *    height: 600,
 *    webPreferences: {
 *      nodeIntegration: true
 *    }
 *  });
 * ```
 */

import "./index.css";

// TypeScript declaration for electronAPI
declare global {
  interface Window {
    electronAPI: {
      connectGoogleCalendar: () => Promise<{
        success: boolean;
        error?: string;
        message?: string;
      }>;
      getCalendarStatus: () => Promise<{ connected: boolean; message: string }>;
      onCalendarStatusChange: (callback: (status: string) => void) => void;
      getCalendarsList: () => Promise<{
        success: boolean;
        calendars: Array<{ id: string; summary: string }>;
        error?: string;
      }>;
      saveSelectedCalendars: (
        calendarIds: string[],
      ) => Promise<{ success: boolean; error?: string }>;
      loadSelectedCalendars: () => Promise<{
        success: boolean;
        calendarIds: string[];
        error?: string;
      }>;
      disconnectGoogleCalendar: () => Promise<{
        success: boolean;
        error?: string;
      }>;
      copyToken: () => Promise<{
        success: boolean;
        error?: string;
      }>;
      saveTokenFromClipboard: () => Promise<{
        success: boolean;
        error?: string;
      }>;
    };
  }
}

const statusText = document.getElementById("status-text");
const connectButton = document.getElementById(
  "connect-google-btn",
) as HTMLButtonElement;
const disconnectButton = document.getElementById(
  "disconnect-google-btn",
) as HTMLButtonElement;
const calendarSelection = document.getElementById("calendar-selection");
const calendarSelectionStatus = document.getElementById(
  "calendar-selection-status",
);
const calendarCheckboxes = document.getElementById("calendar-checkboxes");
const saveCalendarsBtn = document.getElementById(
  "save-calendars-btn",
) as HTMLButtonElement;
const copyTokenBtn = document.getElementById(
  "copy-token-btn",
) as HTMLButtonElement;
const pasteTokenBtn = document.getElementById(
  "paste-token-btn",
) as HTMLButtonElement;

if (
  !statusText ||
  !connectButton ||
  !disconnectButton ||
  !calendarSelection ||
  !calendarSelectionStatus ||
  !calendarCheckboxes ||
  !saveCalendarsBtn ||
  !copyTokenBtn ||
  !pasteTokenBtn
) {
  throw new Error("Required DOM elements not found");
}

// Update UI based on connection status
const updateUI = (connected: boolean, message: string) => {
  statusText.textContent = message;
  connectButton.textContent = "Connect to Google Calendar";
  connectButton.classList.toggle("connected", connected);
  connectButton.disabled = connected;
  connectButton.style.display = connected ? "none" : "block";
  
  disconnectButton.style.display = connected ? "block" : "none";

  // Show/hide calendar selection based on connection status
  if (connected) {
    calendarSelection.style.display = "block";
    loadAndDisplayCalendars();
  } else {
    calendarSelection.style.display = "none";
  }
};

// Load and display calendars
const loadAndDisplayCalendars = async () => {
  calendarSelectionStatus.textContent = "Loading calendars...";
  calendarCheckboxes.innerHTML = "";
  saveCalendarsBtn.style.display = "none";

  try {
    const result = await window.electronAPI.getCalendarsList();

    if (!result.success) {
      calendarSelectionStatus.textContent = `Error: ${result.error || "Failed to load calendars"}`;
      return;
    }

    if (result.calendars.length === 0) {
      calendarSelectionStatus.textContent = "No calendars found";
      return;
    }

    calendarSelectionStatus.textContent = `Found ${result.calendars.length} calendar(s). Select the ones you want to use:`;

    // Load previously selected calendars
    const savedResult = await window.electronAPI.loadSelectedCalendars();
    const selectedIds = savedResult.success ? savedResult.calendarIds : [];

    // Create checkboxes for each calendar
    result.calendars.forEach((calendar) => {
      const item = document.createElement("div");
      item.className = "calendar-checkbox-item";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.id = `calendar-${calendar.id}`;
      checkbox.value = calendar.id;
      checkbox.checked = selectedIds.includes(calendar.id);

      const labelContainer = document.createElement("div");
      labelContainer.style.display = "flex";
      labelContainer.style.flexDirection = "column";

      const label = document.createElement("label");
      label.htmlFor = `calendar-${calendar.id}`;
      label.textContent = calendar.summary;

      labelContainer.appendChild(label);

      // For primary calendars, the id is the email address
      if (calendar.id && calendar.id.includes("@")) {
        const emailSpan = document.createElement("span");
        emailSpan.textContent = calendar.id;
        emailSpan.style.fontSize = "0.875rem";
        emailSpan.style.color = "#666";
        emailSpan.style.marginTop = "0.25rem";
        labelContainer.appendChild(emailSpan);
      }

      item.appendChild(checkbox);
      item.appendChild(labelContainer);
      calendarCheckboxes.appendChild(item);
    });

    saveCalendarsBtn.style.display = "block";
  } catch (error) {
    calendarSelectionStatus.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
  }
};

// Save selected calendars
const saveSelectedCalendars = async () => {
  const checkboxes = calendarCheckboxes.querySelectorAll<HTMLInputElement>(
    'input[type="checkbox"]',
  );
  const selectedIds = Array.from(checkboxes)
    .filter((cb) => cb.checked)
    .map((cb) => cb.value);

  saveCalendarsBtn.disabled = true;
  saveCalendarsBtn.textContent = "Saving...";

  try {
    const result = await window.electronAPI.saveSelectedCalendars(selectedIds);

    if (result.success) {
      saveCalendarsBtn.textContent = "Saved!";
      setTimeout(() => {
        saveCalendarsBtn.textContent = "Save Selection";
        saveCalendarsBtn.disabled = false;
      }, 2000);
    } else {
      saveCalendarsBtn.textContent = `Error: ${result.error || "Failed to save"}`;
      saveCalendarsBtn.disabled = false;
    }
  } catch (error) {
    saveCalendarsBtn.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
    saveCalendarsBtn.disabled = false;
  }
};

// Load initial status
window.electronAPI.getCalendarStatus().then((status) => {
  updateUI(status.connected, status.message);
});

// Listen for status changes
window.electronAPI.onCalendarStatusChange((status) => {
  if (status === "connected") {
    updateUI(true, "Connected to Google Calendar");
  } else if (status === "disconnected") {
    updateUI(false, "Disconnected from Google Calendar");
  }
});

// Handle save button click
saveCalendarsBtn.addEventListener("click", saveSelectedCalendars);

// Handle connect button click
connectButton.addEventListener("click", async () => {
  connectButton.disabled = true;
  connectButton.textContent = "Connecting...";
  statusText.textContent = "Connecting to Google Calendar...";

  try {
    const result = await window.electronAPI.connectGoogleCalendar();

    if (result.success) {
      updateUI(true, result.message || "Connected to Google Calendar");
    } else {
      updateUI(false, result.error || "Failed to connect to Google Calendar");
      connectButton.disabled = false;
    }
  } catch (error) {
    updateUI(
      false,
      `Error: ${error instanceof Error ? error.message : "Unknown error"}`,
    );
    connectButton.disabled = false;
  }
});

// Handle disconnect button click
disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  disconnectButton.textContent = "Disconnecting...";
  statusText.textContent = "Disconnecting from Google Calendar...";

  try {
    const result = await window.electronAPI.disconnectGoogleCalendar();

    if (result.success) {
      updateUI(false, "Disconnected from Google Calendar");
    } else {
      statusText.textContent = `Error: ${result.error || "Failed to disconnect"}`;
      disconnectButton.disabled = false;
    }
  } catch (error) {
    statusText.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
    disconnectButton.disabled = false;
  } finally {
    disconnectButton.textContent = "Disconnect";
  }
});

// Handle copy token button click
copyTokenBtn.addEventListener("click", async () => {
  copyTokenBtn.disabled = true;
  copyTokenBtn.textContent = "Copying...";

  try {
    const result = await window.electronAPI.copyToken();

    if (result.success) {
      copyTokenBtn.textContent = "Copied!";
      setTimeout(() => {
        copyTokenBtn.textContent = "Copy Token";
        copyTokenBtn.disabled = false;
      }, 2000);
    } else {
      copyTokenBtn.textContent = `Error: ${result.error || "Failed to copy"}`;
      setTimeout(() => {
        copyTokenBtn.textContent = "Copy Token";
        copyTokenBtn.disabled = false;
      }, 3000);
    }
  } catch (error) {
    copyTokenBtn.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
    setTimeout(() => {
      copyTokenBtn.textContent = "Copy Token";
      copyTokenBtn.disabled = false;
    }, 3000);
  }
});

// Handle paste token button click
pasteTokenBtn.addEventListener("click", async () => {
  pasteTokenBtn.disabled = true;
  pasteTokenBtn.textContent = "Pasting...";
  statusText.textContent = "Pasting token from clipboard...";

  try {
    const result = await window.electronAPI.saveTokenFromClipboard();

    if (result.success) {
      pasteTokenBtn.textContent = "Pasted!";
      statusText.textContent = "Token saved successfully. Refreshing connection...";
      
      // Refresh the UI to show connected status
      setTimeout(async () => {
        const status = await window.electronAPI.getCalendarStatus();
        updateUI(status.connected, status.message);
        pasteTokenBtn.textContent = "Paste Token from Clipboard";
        pasteTokenBtn.disabled = false;
      }, 1000);
    } else {
      pasteTokenBtn.textContent = `Error: ${result.error || "Failed to paste"}`;
      statusText.textContent = `Error: ${result.error || "Failed to paste token"}`;
      setTimeout(() => {
        pasteTokenBtn.textContent = "Paste Token from Clipboard";
        pasteTokenBtn.disabled = false;
      }, 3000);
    }
  } catch (error) {
    pasteTokenBtn.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
    statusText.textContent = `Error: ${error instanceof Error ? error.message : "Unknown error"}`;
    setTimeout(() => {
      pasteTokenBtn.textContent = "Paste Token from Clipboard";
      pasteTokenBtn.disabled = false;
    }, 3000);
  }
});

console.log(
  '👋 This message is being logged by "renderer.ts", included via Vite',
);
