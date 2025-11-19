import { app, safeStorage } from "electron";
import path from "node:path";
import fs from "fs/promises";
import { Credentials } from "google-auth-library";

// Get token file path in user data directory
export const getTokenPath = (): string => {
  return path.join(app.getPath("userData"), "google-calendar-token.json");
};

// Save token using Electron's safeStorage (OS keychain/credential manager)
export const saveToken = async (token: Credentials): Promise<void> => {
  try {
    // Check if safeStorage is available
    if (!app.isReady()) {
      throw new Error("App must be ready before using safeStorage");
    }

    const tokenPath = getTokenPath();
    const tokenJson = JSON.stringify(token);

    if (safeStorage.isEncryptionAvailable()) {
      // Encrypt and store the token using OS secure storage
      const encrypted = safeStorage.encryptString(tokenJson);
      // Store encrypted data in a file (the encryption key is managed by the OS)
      await fs.writeFile(tokenPath, encrypted);
      console.log("Token saved securely using OS keychain");
    } else {
      // Fallback to file storage if encryption is not available
      console.warn("Encryption not available, falling back to file storage");
      await fs.writeFile(tokenPath, tokenJson, "utf-8");
      console.log("Token saved to file (unencrypted)");
    }
  } catch (error) {
    console.error("Error saving token:", error);
  }
};

// Load token from secure storage
export const loadToken = async (): Promise<Credentials | null> => {
  try {
    if (!app.isReady()) {
      return null;
    }

    const tokenPath = getTokenPath();
    const fileData = await fs.readFile(tokenPath);

    if (safeStorage.isEncryptionAvailable()) {
      try {
        // Try to decrypt (safeStorage format)
        const decrypted = safeStorage.decryptString(fileData);
        return JSON.parse(decrypted) as Credentials;
      } catch (decryptError) {
        // If decryption fails, try parsing as plain JSON (migration from old format)
        try {
          const plainText = fileData.toString("utf-8");
          const token = JSON.parse(plainText) as Credentials;
          // Migrate to encrypted storage
          console.log("Migrating token to secure storage...");
          await saveToken(token);
          return token;
        } catch {
          // If both fail, the file is invalid
          throw decryptError;
        }
      }
    } else {
      // Fallback: read as plain JSON
      const plainText = fileData.toString("utf-8");
      return JSON.parse(plainText) as Credentials;
    }
  } catch (error) {
    // File doesn't exist or is invalid
    return null;
  }
};

// Delete token file
export const deleteToken = async (): Promise<void> => {
  try {
    if (!app.isReady()) {
      throw new Error("App must be ready before deleting token");
    }

    const tokenPath = getTokenPath();
    await fs.unlink(tokenPath).catch((error) => {
      // Ignore error if file doesn't exist
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    });
    console.log("Token deleted");
  } catch (error) {
    console.error("Error deleting token:", error);
    throw error;
  }
};
