# macOS Calendar Shortcut

An Electron application for managing calendar shortcuts with Google Calendar integration.

## Features

- Connect to Google Calendar via OAuth 2.0
- View and manage calendar events
- Modern, clean interface

## Setup

### Prerequisites

- Node.js and npm (or yarn)
- Google Cloud Console account

### Google Calendar API Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Google Calendar API**:
   - Navigate to "APIs & Services" > "Library"
   - Search for "Google Calendar API"
   - Click "Enable"
4. Create OAuth 2.0 credentials:
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "OAuth client ID"
   - Choose "Desktop app" as the application type
   - Add authorized redirect URI: `http://localhost:3000/oauth2callback`
   - Copy the Client ID and Client Secret

### Environment Variables

1. Copy `.env.example` to `.env`:

   ```bash
   cp .env.example .env
   ```

2. Edit `.env` and add your Google OAuth credentials:
   ```
   GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your-client-secret-here
   GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback
   ```

## Installation

```bash
npm install
# or
yarn install
```

## Running the Application

```bash
npm start
# or
yarn start
```

## Building for Production

When building the application with `yarn make`, the Google OAuth credentials are hardcoded into the built application. Make sure to set the environment variables before building:

```bash
export GOOGLE_CLIENT_ID=your-client-id-here.apps.googleusercontent.com
export GOOGLE_CLIENT_SECRET=your-client-secret-here
export GOOGLE_REDIRECT_URI=http://localhost:3000/oauth2callback  # optional

yarn make
```

The credentials will be baked into the built application, so you don't need to distribute a `.env` file with the built app.

## Usage

1. Start the application
2. Click the "Connect to Google Calendar" button
3. Authorize the application in the browser window that opens
4. Once connected, you can interact with your Google Calendar

## Development

The application uses:

- Electron with TypeScript
- Vite for building
- Google APIs client library for Calendar integration
