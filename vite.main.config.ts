import "dotenv/config";
import { defineConfig } from "vite";

// Warn if credentials are missing during build
if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
  console.warn(
    "⚠️  WARNING: GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set in environment variables.",
  );
  console.warn(
    "   The built app will not be able to connect to Google Calendar.",
  );
  console.warn(
    "   Set these variables before running 'yarn make' to hardcode them into the build.",
  );
}

// https://vitejs.dev/config
export default defineConfig({
  define: {
    // Hardcode Google OAuth credentials at build time
    // These values are read from environment variables during build
    "process.env.GOOGLE_CLIENT_ID": JSON.stringify(
      process.env.GOOGLE_CLIENT_ID || "",
    ),
    "process.env.GOOGLE_CLIENT_SECRET": JSON.stringify(
      process.env.GOOGLE_CLIENT_SECRET || "",
    ),
    "process.env.GOOGLE_REDIRECT_URI": JSON.stringify(
      process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/oauth2callback",
    ),
  },
});
