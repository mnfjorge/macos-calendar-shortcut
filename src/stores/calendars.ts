import { app, safeStorage } from "electron";
import path from "node:path";
import fs from "fs/promises";

// Get selected calendars file path in user data directory
export const getSelectedCalendarsPath = (): string => {
  return path.join(app.getPath("userData"), "selected-calendars.json");
};

// Save selected calendar IDs
export const saveSelectedCalendars = async (
  calendarIds: string[],
): Promise<void> => {
  try {
    if (!app.isReady()) {
      throw new Error("App must be ready before using safeStorage");
    }

    const filePath = getSelectedCalendarsPath();
    const dataJson = JSON.stringify(calendarIds);

    if (safeStorage.isEncryptionAvailable()) {
      // Encrypt and store using OS secure storage
      const encrypted = safeStorage.encryptString(dataJson);
      await fs.writeFile(filePath, encrypted);
      console.log("Selected calendars saved securely");
    } else {
      // Fallback to file storage
      console.warn("Encryption not available, falling back to file storage");
      await fs.writeFile(filePath, dataJson, "utf-8");
      console.log("Selected calendars saved to file (unencrypted)");
    }
  } catch (error) {
    console.error("Error saving selected calendars:", error);
    throw error;
  }
};

// Load selected calendar IDs from secure storage
export const loadSelectedCalendars = async (): Promise<string[]> => {
  try {
    if (!app.isReady()) {
      return [];
    }

    const filePath = getSelectedCalendarsPath();
    const fileData = await fs.readFile(filePath);

    if (safeStorage.isEncryptionAvailable()) {
      try {
        // Try to decrypt (safeStorage format)
        const decrypted = safeStorage.decryptString(fileData);
        return JSON.parse(decrypted) as string[];
      } catch (decryptError) {
        // If decryption fails, try parsing as plain JSON (migration from old format)
        try {
          const plainText = fileData.toString("utf-8");
          const calendarIds = JSON.parse(plainText) as string[];
          // Migrate to encrypted storage
          console.log("Migrating selected calendars to secure storage...");
          await saveSelectedCalendars(calendarIds);
          return calendarIds;
        } catch {
          // If both fail, the file is invalid
          throw decryptError;
        }
      }
    } else {
      // Fallback: read as plain JSON
      const plainText = fileData.toString("utf-8");
      return JSON.parse(plainText) as string[];
    }
  } catch (error) {
    // File doesn't exist or is invalid, return empty array
    return [];
  }
};

// Delete selected calendars file
export const deleteSelectedCalendars = async (): Promise<void> => {
  try {
    if (!app.isReady()) {
      throw new Error("App must be ready before deleting selected calendars");
    }

    const filePath = getSelectedCalendarsPath();
    await fs.unlink(filePath).catch((error) => {
      // Ignore error if file doesn't exist
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    });
    console.log("Selected calendars deleted");
  } catch (error) {
    console.error("Error deleting selected calendars:", error);
    throw error;
  }
};
