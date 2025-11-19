// See the Electron documentation for details on how to use preload scripts:
// https://www.electronjs.org/docs/latest/tutorial/process-model#preload-scripts

import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  connectGoogleCalendar: () => ipcRenderer.invoke('connect-google-calendar'),
  disconnectGoogleCalendar: () => ipcRenderer.invoke('disconnect-google-calendar'),
  getCalendarStatus: () => ipcRenderer.invoke('get-calendar-status'),
  onCalendarStatusChange: (callback: (status: string) => void) => {
    ipcRenderer.on('calendar-status-change', (_event, status) => callback(status));
  },
  getCalendarsList: () => ipcRenderer.invoke('get-calendars-list'),
  saveSelectedCalendars: (calendarIds: string[]) => ipcRenderer.invoke('save-selected-calendars', calendarIds),
  loadSelectedCalendars: () => ipcRenderer.invoke('load-selected-calendars'),
  copyToken: () => ipcRenderer.invoke('copy-token'),
  saveTokenFromClipboard: () => ipcRenderer.invoke('save-token-from-clipboard'),
});
