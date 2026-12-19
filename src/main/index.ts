import path from 'node:path';

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  session,
  shell,
  Tray,
} from 'electron';

import { toVaultaError } from '../shared/errors';
import {
  APP_ID,
  BROWSER_BRIDGE_AVAILABLE,
  BUILD_VARIANT,
  DATA_DIR_NAME,
  LANGUAGE_CHOICE_AVAILABLE,
  PRODUCT_NAME,
} from '../shared/features.generated';
import { getLanguage, messages, subscribeLanguage } from '../shared/i18n';
import {
  installDiagnosticSink,
  reportDiagnostic,
  reportDiagnosticSync,
  type DiagnosticArea,
} from './diagnostics/diagnostics';
import { ErrorLog } from './diagnostics/error-log';
import {
  createE2EBrowserBridge,
  createE2EWindowsHello,
  runInstallerRegistrationTest,
} from './e2e-adapters.generated';
import {
  dataFolderMove,
  resolveDataFolder,
  stillSameFolder,
  type DataFolderDecision,
} from './data-folder';
import {
  legacyFolderHint,
  markDataFolderHintWhenSeen,
  noteDataFolderDecision,
} from './data-folder-note';
import { IPC_CHANNELS } from '../shared/ipc';
import { loadStoredLanguage, settleFirstLanguage, switchLanguage } from './language-preference';
import type { AppState } from '../shared/models';
import { BrowserHostRegistration, createRegExe } from './browser-registration';
import { registerIpcHandlers } from './ipc/register-handlers';
import { handleUncaughtException, handleUnhandledRejection } from './process-failures';
import { browserPipeName, createBrowserPipeLoader } from './native/browser-pipe';
import { RendererRecovery } from './renderer-recovery';
import { RendererServer } from './renderer-server';
import { BackgroundWarningDelivery } from './services/background-warnings';
import { LocalReminderService } from './services/local-reminder-service';
import {
  createDesktopIntegrationErrorReporter,
  WindowsIntegrationService,
  wasStartedMinimized,
} from './services/windows-integration-service';
import { createKryptrisTrayIcon } from './tray-icon';
import { TrustedActivityReporter } from './trusted-activity-reporter';
import { type BrowserBridgeAdapters, VaultaController } from './vaulta-controller';

let mainWindow: BrowserWindow | null = null;
let controller: VaultaController | null = null;
let rendererServer: RendererServer | null = null;
let allowedOrigin = '';
let closingWindow = false;
let hidingToTray = false;
let quitting = false;
/** Set once the app quits: controller is gone, but an error now is no failed start. */
let shuttingDown = false;
/** How long quitting waits for the clipboard to be cleared. */
const QUIT_CLIPBOARD_TIMEOUT_MS = 1_000;
/** Marks the one restart after another start replaced the old data folder (ADR-0009). */
const RELAUNCHED_ARGUMENT = '--kryptris-relaunched';
let windowsIntegration: WindowsIntegrationService | null = null;
let localReminders: LocalReminderService | null = null;
let reminderPreferencesSignature: string | null = null;
const startMinimized = wasStartedMinimized(process.argv);
const backgroundWarnings = new BackgroundWarningDelivery((warning) =>
  sendValue(IPC_CHANNELS.eventBackgroundWarning, warning),
);

app.setName(PRODUCT_NAME);
// ADR-0009: nothing may read app.getPath('userData') before it is set below. Electron creates
// the default <appData>\kryptris on the first read, and NTFS treats that as the new folder.
const e2eDataDir = process.env.KRYPTRIS_E2E_DATA_DIR;
let dataFolder: DataFolderDecision | null = null;
if (process.env.VAULTA_E2E_MODE === undefined && e2eDataDir === undefined) {
  if (BUILD_VARIANT === 'release') {
    dataFolder = resolveDataFolder({ appData: app.getPath('appData') });
    app.setPath('userData', dataFolder.folder);
  } else {
    // A test build has its own folder and never looks at, moves or hints at Vaulta or Kryptris.
    app.setPath('userData', path.join(app.getPath('appData'), DATA_DIR_NAME));
  }
} else if (e2eDataDir !== undefined) {
  // Chromium state and the single-instance lock stay inside the test's own folder.
  app.setPath('userData', path.join(e2eDataDir, 'chromium'));
}
// Installed before anything else can fail, so that a failed start leaves a line, too.
const errorLog = new ErrorLog({
  directory: path.join(e2eDataDir ?? app.getPath('userData'), 'logs'),
  appRoot: app.getAppPath(),
  version: app.getVersion(),
});
installDiagnosticSink(errorLog);
// ADR 0013: the language lies in the folder of the session, path.dirname(rootDir), and is read only
// after the setPath block above. A stored one also sets --lang, which must happen before ready.
const preferenceDir = e2eDataDir ?? app.getPath('userData');
const storedLanguage = LANGUAGE_CHOICE_AVAILABLE
  ? loadStoredLanguage(preferenceDir, app.commandLine, (error) =>
      reportDiagnostic('startup.language', error, { reason: 'read' }),
    )
  : 'stored';
let dataFolderHintPending =
  dataFolder !== null &&
  noteDataFolderDecision(dataFolder, (reason, error) =>
    reportDiagnosticSync('startup.data-folder', error, { reason }),
  );
// Held until the page has loaded, like every other warning from main.
if (dataFolderHintPending) backgroundWarnings.push(legacyFolderHint());
app.enableSandbox();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-sync');

// e2e-flags only: the installer test of windows-release.yml registers the installed relay and
// ends (src/e2e-support/installer-registration.ts). A release build has no such path.
const installerTest = runInstallerRegistrationTest?.(process.argv) ?? null;
const ownsInstance = installerTest === null && app.requestSingleInstanceLock();
// A session on the old folder needs the same folder after the lock: if another start renamed it
// meanwhile, the lock has just created an empty Vaulta. Start once more, then Kryptris is found.
const dataFolderReplaced = ownsInstance && dataFolder !== null && !stillSameFolder(dataFolder);
if (installerTest !== null) {
  void installerTest.then((code) => app.exit(code));
} else if (dataFolderReplaced) {
  reportDiagnosticSync('startup.data-folder', undefined, { reason: 'identity-changed' });
  app.releaseSingleInstanceLock();
  if (!process.argv.includes(RELAUNCHED_ARGUMENT)) {
    app.relaunch({ args: [...process.argv.slice(1), RELAUNCHED_ARGUMENT] });
  }
  app.exit(0);
} else if (!ownsInstance) {
  app.quit();
}
const startsApp = ownsInstance && !dataFolderReplaced;

/** A crashed page has no frame to send to; the reloaded page asks for the state itself. */
function canSend(window: BrowserWindow | null): window is BrowserWindow {
  return window !== null && !window.isDestroyed() && !window.webContents.isCrashed();
}

function sendEvent(channel: string): void {
  const window = mainWindow;
  if (canSend(window)) window.webContents.send(channel);
}

function sendValue<T>(channel: string, value: T): void {
  const window = mainWindow;
  if (canSend(window)) window.webContents.send(channel, value);
}

/**
 * ADR 0011: the Windows Hello device file lies outside the data folder, below
 * %LOCALAPPDATA%\<data folder name>\device, so it never roams and is never in a backup. Test runs
 * use their own folder; the device file of the installed Kryptris is never touched by them.
 */
function windowsHelloDeviceDir(e2eDataRoot: string | undefined): string | null {
  if (e2eDataRoot !== undefined) return path.join(e2eDataRoot, 'device');
  if (process.env.VAULTA_E2E_MODE !== undefined) return null;
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData === undefined || !path.isAbsolute(localAppData)) return null;
  return path.join(localAppData, DATA_DIR_NAME, 'device');
}

/** Handover notifications stay referenced until closed, so Windows can still show them. */
const shownNotifications = new Set<Notification>();

/** The Windows notification of a handover (ADR 0012); its text never names the host. */
function notifyHandover(text: string): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: PRODUCT_NAME, body: text });
  shownNotifications.add(notification);
  notification.on('close', () => shownNotifications.delete(notification));
  notification.show();
}

/**
 * The registration writes HKCU through reg.exe; the pipe name follows %APPDATA% as the relay
 * derives it.
 */
function nativeBrowserBridge(): Pick<
  BrowserBridgeAdapters,
  'registration' | 'loadTransport' | 'pipeName'
> {
  return {
    registration: new BrowserHostRegistration({
      execPath: process.execPath,
      resourcesPath: process.resourcesPath,
      appData: app.getPath('appData'),
      localAppData: process.env.LOCALAPPDATA,
      dataFolder: app.getPath('userData'),
      registry: createRegExe(),
    }),
    loadTransport: createBrowserPipeLoader(),
    pipeName: () => {
      const appData = process.env.APPDATA;
      return appData === undefined || appData === '' ? null : browserPipeName(appData);
    },
  };
}

/** ADR 0012: the browser bridge exists only while BROWSER_BRIDGE_AVAILABLE is on. */
function browserBridgeAdapters(): BrowserBridgeAdapters | null {
  if (!BROWSER_BRIDGE_AVAILABLE) return null;
  // Only the e2e-flags build has a fake: a node:net pipe and a registration in memory.
  const fake = createE2EBrowserBridge?.() ?? null;
  return {
    ...(fake ?? nativeBrowserBridge()),
    notify: notifyHandover,
    // The dialog does not take the focus; the taskbar button flashes until it ends.
    flash: (on) => {
      const window = mainWindow;
      if (window === null || window.isDestroyed()) return;
      window.flashFrame(on && !window.isFocused());
    },
    onPairingRequest: (request) => sendValue(IPC_CHANNELS.eventBrowserPairingRequest, request),
    onChanged: () => sendEvent(IPC_CHANNELS.eventBrowserBridgeChanged),
  };
}

function showMainWindow(): void {
  const window = mainWindow;
  if (window === null || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function quitApplication(): Promise<void> {
  if (quitting) return;
  quitting = true;
  try {
    await (controller?.lock() ?? Promise.resolve());
  } finally {
    app.quit();
  }
}

function resolveTrayIcon() {
  return createKryptrisTrayIcon(nativeImage);
}

const reportTrayError = createDesktopIntegrationErrorReporter({
  platform: process.platform,
  warn: (error) =>
    controller?.reportBackgroundWarning('tray', messages().desktop.warnings.tray, error),
  log: (error) => reportDiagnostic('background.tray', error),
});

function reportReminderError(error: unknown): void {
  controller?.reportBackgroundWarning('reminders', messages().desktop.warnings.reminders, error);
}

function syncLocalReminders(state: AppState): void {
  const reminders = localReminders;
  if (reminders === null) return;
  if (state.locked || state.settings === null) {
    reminders.stop();
    reminderPreferencesSignature = null;
    return;
  }
  const preferences = state.settings.localReminders;
  const signature = JSON.stringify(preferences);
  if (signature === reminderPreferencesSignature) return;
  reminderPreferencesSignature = signature;
  reminders.start(preferences, (context) => {
    const currentController = controller;
    if (currentController === null) {
      return Promise.resolve({ rotationDue: 0, expirationDue: 0, staleBackup: false });
    }
    return currentController.getLocalReminderSnapshot(context.assertActive);
  });
}

function onControllerStateChanged(state: AppState): void {
  sendValue(IPC_CHANNELS.eventStateChanged, state);
  windowsIntegration?.updateState({ locked: state.locked, settings: state.settings });
  syncLocalReminders(state);
}

function parseDevelopmentUrl(): URL | null {
  if (app.isPackaged) return null;
  const value = process.env.VITE_DEV_SERVER_URL;
  if (value === undefined) return null;
  const parsed = new URL(value);
  if (
    parsed.protocol !== 'http:' ||
    parsed.hostname !== 'localhost' ||
    (parsed.port.length > 0 && parsed.port !== '5173')
  ) {
    throw new Error(
      'Die Entwicklungsoberfläche muss über http://localhost:5173 bereitgestellt werden.',
    );
  }
  return parsed;
}

function isAllowedSubresource(rawUrl: string, development: boolean): boolean {
  try {
    const target = new URL(rawUrl);
    if (target.protocol === 'data:' || target.protocol === 'blob:') return true;
    if (target.origin === allowedOrigin) return true;
    if (
      development &&
      target.protocol === 'ws:' &&
      target.hostname === 'localhost' &&
      target.port === '5173'
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isAllowedNavigation(rawUrl: string): boolean {
  try {
    const target = new URL(rawUrl);
    return target.protocol === 'http:' && target.origin === allowedOrigin;
  } catch {
    return false;
  }
}

function hardenSession(window: BrowserWindow, development: boolean): void {
  const currentSession = window.webContents.session;
  currentSession.setPermissionCheckHandler(() => false);
  currentSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false),
  );
  currentSession.setDevicePermissionHandler(() => false);
  currentSession.on('will-download', (event) => event.preventDefault());
  currentSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    callback({ cancel: !isAllowedSubresource(details.url, development) });
  });
}

function hardenWebContents(
  window: BrowserWindow,
  development: boolean,
  onActivity: () => void,
): void {
  const activity = new TrustedActivityReporter(onActivity);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
      window.webContents.stop();
    }
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
      window.webContents.stop();
    }
  });
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.webContents.on('before-input-event', (event, input) => {
    activity.reportKeyboardInput();
    if (
      !development &&
      (input.key === 'F12' ||
        (input.control && input.shift && input.key.toLocaleLowerCase('en') === 'i'))
    ) {
      event.preventDefault();
    }
  });
  window.webContents.on('before-mouse-event', (_event, input) => {
    activity.reportMouseInput(input.type);
  });
}

async function resolveRendererUrl(): Promise<{ url: string; development: boolean }> {
  const developmentUrl = parseDevelopmentUrl();
  if (developmentUrl !== null) {
    allowedOrigin = developmentUrl.origin;
    return { url: developmentUrl.toString(), development: true };
  }
  rendererServer = new RendererServer(path.resolve(__dirname, '../../renderer'));
  allowedOrigin = await rendererServer.start();
  return { url: `${allowedOrigin}/`, development: false };
}

/** Loads the page again, but only the renderer's own page: a reload never leaves the origin. */
function reloadRenderer(window: BrowserWindow, url: string): void {
  if (window.isDestroyed()) return;
  if (isAllowedNavigation(window.webContents.getURL())) window.webContents.reload();
  else void window.loadURL(url);
}

async function askAfterRepeatedCrashes(window: BrowserWindow): Promise<'reload' | 'quit'> {
  const copy = messages().desktop.crash;
  const options = {
    type: 'error' as const,
    title: 'Kryptris',
    message: copy.message,
    detail: copy.detail,
    buttons: [copy.reload, copy.quit],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
  const { response } = window.isDestroyed()
    ? await dialog.showMessageBox(options)
    : await dialog.showMessageBox(window, options);
  return response === 0 ? 'reload' : 'quit';
}

async function createWindow(): Promise<void> {
  const renderer = await resolveRendererUrl();
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#111418',
    title: PRODUCT_NAME,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
      safeDialogs: true,
      navigateOnDragDrop: false,
      devTools: renderer.development,
    },
  });
  mainWindow = window;
  window.setContentProtection(true);
  hardenSession(window, renderer.development);

  windowsIntegration ??= new WindowsIntegrationService({
    app,
    createTray: () => new Tray(resolveTrayIcon()),
    buildMenu: (template) => Menu.buildFromTemplate(template),
    onOpen: showMainWindow,
    onLock: () => controller?.lock() ?? Promise.resolve(),
    onQuit: quitApplication,
    onError: reportTrayError,
  });
  localReminders ??= new LocalReminderService({
    createNotification: (options) =>
      Notification.isSupported() ? new Notification(options) : null,
    onOpenLocked: async () => {
      const integration = windowsIntegration;
      if (integration !== null) {
        await integration.showAfterLock(showMainWindow);
        return;
      }
      await (controller?.lock() ?? Promise.resolve());
      showMainWindow();
    },
    onError: reportReminderError,
  });

  const recovery = new RendererRecovery({
    lock: () => controller?.lock() ?? Promise.resolve(),
    reload: () => reloadRenderer(window, renderer.url),
    crashRenderer: () => {
      if (!window.isDestroyed()) window.webContents.forcefullyCrashRenderer();
    },
    // A page that is still loading starts locked; executeJavaScript would wait for the load.
    probe: () =>
      window.isDestroyed() || window.webContents.isLoadingMainFrame()
        ? Promise.resolve()
        : window.webContents.executeJavaScript('0'),
    askAfterRepeatedCrashes: () => askAfterRepeatedCrashes(window),
    quit: () => void quitApplication(),
  });
  const e2eDataRoot = process.env.KRYPTRIS_E2E_DATA_DIR;
  const e2eWindowsHello = createE2EWindowsHello?.() ?? null;
  controller = new VaultaController({
    // The folder of the session, which also holds preferences.json (ADR 0013).
    rootDir: path.join(preferenceDir, 'data'),
    version: app.getVersion(),
    getWindow: () => mainWindow,
    getOrigin: () => allowedOrigin,
    onStateChanged: onControllerStateChanged,
    onVaultChanged: (event) => sendValue(IPC_CHANNELS.eventVaultChanged, event),
    onAutoLockDeadlineChanged: (event) => sendValue(IPC_CHANNELS.eventAutoLockDeadline, event),
    onLocked: () => {
      localReminders?.stop();
      reminderPreferencesSignature = null;
      windowsIntegration?.onLocked();
      backgroundWarnings.sessionEnded();
      sendEvent(IPC_CHANNELS.eventLocked);
      recovery.afterLock();
    },
    onClipboardCleared: () => sendEvent(IPC_CHANNELS.eventClipboardCleared),
    onBackgroundWarning: (warning) => backgroundWarnings.push(warning),
    desktopSettingsPolicy: windowsIntegration,
    movedDataFolder: dataFolder === null ? null : dataFolderMove(dataFolder),
    windowsHello: {
      deviceDir: windowsHelloDeviceDir(e2eDataRoot),
      // Only the e2e-flags build has a fake; every other build loads the native module.
      ...(e2eWindowsHello === null ? {} : { loadAdapter: () => e2eWindowsHello }),
    },
    browserBridge: browserBridgeAdapters(),
  });
  // Created once the reporter exists; its warning waits for the page like every other one.
  windowsIntegration.initialize();
  window.webContents.on('did-start-loading', () =>
    backgroundWarnings.rendererLoading(window.webContents.isLoadingMainFrame()),
  );
  window.webContents.on('did-finish-load', () => {
    backgroundWarnings.rendererLoaded();
    if (dataFolderHintPending && dataFolder !== null) {
      dataFolderHintPending = false;
      markDataFolderHintWhenSeen(window, dataFolder);
    }
  });
  hardenWebContents(window, renderer.development, () => controller?.activity());
  window.webContents.on('render-process-gone', (_event, details) => {
    console.error(`Kryptris: renderer gone (${details.reason}, exit code ${details.exitCode})`);
    reportDiagnostic('renderer.gone', undefined, {
      reason: details.reason,
      exitCode: details.exitCode,
    });
    void recovery.onRenderProcessGone(details.reason);
  });
  window.webContents.on('unresponsive', () => {
    // The window reports the same hang; one line is enough.
    reportDiagnostic('renderer.unresponsive');
    recovery.onUnresponsive();
  });
  window.on('unresponsive', () => recovery.onUnresponsive());
  window.webContents.on('responsive', () => recovery.onResponsive());
  window.on('responsive', () => recovery.onResponsive());
  registerIpcHandlers({
    ipcMain,
    controller,
    getWindow: () => mainWindow,
    getAllowedOrigin: () => allowedOrigin,
    openErrorLog: () => errorLog.reveal((file) => shell.showItemInFolder(file)),
    ...(LANGUAGE_CHOICE_AVAILABLE
      ? {
          language: {
            get: getLanguage,
            set: (language) => switchLanguage(preferenceDir, language),
          },
        }
      : {}),
  });
  const initialState = await controller.initialize();
  onControllerStateChanged(initialState);

  window.once('ready-to-show', () => {
    if (startMinimized) {
      window.showInactive();
      window.minimize();
      return;
    }
    window.show();
  });
  window.on('minimize', () => {
    controller?.onWindowMinimized();
    if (windowsIntegration?.shouldHideOnMinimize() === true) window.hide();
  });
  window.on('blur', () => controller?.onWindowBlur());
  window.on('close', (event) => {
    if (closingWindow || quitting) return;
    event.preventDefault();
    if (windowsIntegration?.shouldHideOnClose() === true) {
      if (hidingToTray) return;
      hidingToTray = true;
      void windowsIntegration
        .hideAfterLock(() => window.hide())
        .catch(reportTrayError)
        .finally(() => {
          hidingToTray = false;
        });
      return;
    }
    closingWindow = true;
    void (controller?.lock() ?? Promise.resolve())
      // lock() erases the keys in a finally and does not reject; the window closes either way.
      .catch(() => undefined)
      .finally(() => {
        if (!window.isDestroyed()) window.destroy();
      });
  });
  window.on('closed', () => {
    recovery.dispose();
    mainWindow = null;
    hidingToTray = false;
  });
  await window.loadURL(renderer.url);
}

function exitWithStartupError(error: unknown, area: DiagnosticArea = 'startup.failed'): void {
  reportDiagnosticSync(area, error);
  // Raw file-system errors carry paths; show the catalogue's message and action instead.
  const reason = toVaultaError(error);
  const message = reason.action === null ? reason.message : `${reason.message}\n\n${reason.action}`;
  dialog.showErrorBox(messages().desktop.startupFailed, message);
  app.exit(1);
}

if (startsApp) {
  // Main keeps running after an error nobody caught; the session is locked and the user told.
  process.on('uncaughtException', (error) =>
    handleUncaughtException(controller, error, () => {
      if (shuttingDown) reportDiagnosticSync('main.uncaught', error);
      else exitWithStartupError(error, 'main.uncaught');
    }),
  );
  process.on('unhandledRejection', (reason) => handleUnhandledRejection(controller, reason));
  app.on('child-process-gone', (_event, details) => {
    console.error(
      `Kryptris: child process gone (${details.type}, ${details.reason}, exit code ${details.exitCode})`,
    );
    reportDiagnostic('child.gone', undefined, {
      reason: details.reason,
      exitCode: details.exitCode,
    });
  });
  app.on('second-instance', () => {
    showMainWindow();
  });

  app
    .whenReady()
    .then(async () => {
      app.setAppUserModelId(APP_ID);
      Menu.setApplicationMenu(null);
      session.defaultSession.setUserAgent('Kryptris Desktop');
      powerMonitor.on('lock-screen', () => controller?.onSystemLock());
      powerMonitor.on('unlock-screen', () => controller?.onSystemUnlock());
      powerMonitor.on('suspend', () => controller?.onSystemSuspend());
      if (LANGUAGE_CHOICE_AVAILABLE) {
        // Before the window: the first start decides once from the display language of Windows.
        if (storedLanguage !== 'stored') {
          settleFirstLanguage(preferenceDir, storedLanguage, app, (error) =>
            reportDiagnostic('startup.language', error, { reason: 'write' }),
          );
        }
        subscribeLanguage(() => windowsIntegration?.refreshLabels());
      }
      await createWindow();
    })
    .catch(exitWithStartupError);

  app.on('window-all-closed', () => app.quit());
  let quitReady = false;
  app.on('will-quit', (event) => {
    if (!quitReady) {
      // Electron 44+ reads the clipboard asynchronously: a copied secret is cleared before the
      // process ends. The quit waits for that at most QUIT_CLIPBOARD_TIMEOUT_MS, then continues.
      event.preventDefault();
      let timeout: NodeJS.Timeout | undefined;
      void Promise.race([
        controller?.clearClipboardBeforeQuit() ?? Promise.resolve(),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, QUIT_CLIPBOARD_TIMEOUT_MS);
        }),
      ])
        .catch((error: unknown) =>
          reportDiagnosticSync('main.rejection', error, { reason: 'clipboard-clear' }),
        )
        .finally(() => {
          clearTimeout(timeout);
          quitReady = true;
          app.quit();
        });
      return;
    }
    shuttingDown = true;
    localReminders?.dispose();
    localReminders = null;
    reminderPreferencesSignature = null;
    windowsIntegration?.dispose();
    windowsIntegration = null;
    controller?.dispose();
    controller = null;
    void rendererServer?.close();
    rendererServer = null;
  });
}
