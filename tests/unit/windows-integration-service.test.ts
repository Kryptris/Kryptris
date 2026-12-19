import type { App, Menu, MenuItemConstructorOptions, Tray } from 'electron';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import {
  createDesktopIntegrationErrorReporter,
  START_MINIMIZED_ARGUMENT,
  WindowsIntegrationService,
  wasStartedMinimized,
  type WindowsIntegrationSettings,
} from '../../src/main/services/windows-integration-service';
import { setLanguage } from '../../src/shared/i18n';

const DEFAULT_SETTINGS: WindowsIntegrationSettings = {
  minimizeToTray: false,
  closeToTray: false,
  startWithWindows: false,
  startMinimized: false,
  localReminders: { rotation: false, expiry: false, backup: false },
};

interface TrayHarness {
  readonly tray: Tray;
  readonly setToolTip: ReturnType<typeof vi.fn>;
  readonly click: () => void;
}

function createTrayHarness(): TrayHarness {
  const setToolTip = vi.fn();
  let click = (): void => undefined;
  const tray = {
    on: vi.fn((event: string, callback: () => void) => {
      if (event === 'click') click = callback;
      return tray;
    }),
    isDestroyed: vi.fn(() => false),
    setToolTip,
    setContextMenu: vi.fn((menu: Menu) => {
      void menu;
    }),
    destroy: vi.fn(),
  } as unknown as Tray;
  return { tray, setToolTip, click: () => click() };
}

function labels(template: readonly MenuItemConstructorOptions[]): string[] {
  return template.flatMap((item) =>
    'label' in item && item.label !== undefined ? [item.label] : [],
  );
}

function findMenuItem(
  template: readonly MenuItemConstructorOptions[],
  label: string,
): MenuItemConstructorOptions {
  const item = template.find((candidate) => 'label' in candidate && candidate.label === label);
  if (item === undefined) throw new Error(`Menüeintrag ${label} fehlt.`);
  return item;
}

describe('WindowsIntegrationService', () => {
  it('kennt kein openAsHidden mehr: Electron 44 hat es entfernt, minimiert startet über args', () => {
    expectTypeOf<Parameters<App['setLoginItemSettings']>[0]>().not.toHaveProperty('openAsHidden');
  });

  it('lässt den Start ohne Tray fortsetzen, wenn die optionale Shell-Oberfläche fehlschlägt', () => {
    const setLoginItemSettings = vi.fn();
    const onError = vi.fn();
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings },
      createTray: () => {
        throw new Error('Kein System-Tray verfügbar.');
      },
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => undefined,
      onQuit: () => undefined,
      onError,
    });

    expect(() => service.initialize()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
    expect(service.isTrayAvailable()).toBe(false);

    const settings = {
      ...DEFAULT_SETTINGS,
      minimizeToTray: true,
      closeToTray: true,
      startWithWindows: true,
    };
    service.apply(settings);

    // Without a tray icon a hidden window could only be found again by starting Kryptris anew.
    expect(service.shouldHideOnMinimize()).toBe(false);
    expect(service.shouldHideOnClose()).toBe(false);
    expect(setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      args: [],
    });
  });

  it('hält das Tray-Menü bei Statusänderungen frei von Tresor- und Eintragsdaten', async () => {
    const tray = createTrayHarness();
    const templates: MenuItemConstructorOptions[][] = [];
    const onOpen = vi.fn();
    const onLock = vi.fn(() => Promise.resolve());
    const onQuit = vi.fn(() => Promise.resolve());
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: (template) => {
        templates.push(template);
        return {} as Menu;
      },
      onOpen,
      onLock,
      onQuit,
    });

    service.initialize();
    service.updateState({ locked: false, settings: DEFAULT_SETTINGS });
    const unlocked = templates.at(-1);
    expect(unlocked).toBeDefined();
    expect(labels(unlocked ?? [])).toEqual([
      'Kryptris – entsperrt',
      'Öffnen',
      'Jetzt sperren',
      'Beenden',
    ]);
    expect(JSON.stringify(unlocked)).not.toMatch(/Tresor|Eintrag|Passwort|Geheim/i);

    const lockItem = findMenuItem(unlocked ?? [], 'Jetzt sperren');
    expect(lockItem.enabled).toBe(true);
    (lockItem.click as (() => void) | undefined)?.();
    await vi.waitFor(() => expect(tray.setToolTip).toHaveBeenLastCalledWith('Kryptris – gesperrt'));
    expect(onLock).toHaveBeenCalledOnce();

    tray.click();
    expect(onOpen).toHaveBeenCalledOnce();
    const locked = templates.at(-1);
    expect(findMenuItem(locked ?? [], 'Jetzt sperren').enabled).toBe(false);
  });

  it('baut Menü und Tooltip nach einem Sprachwechsel neu, ohne den Zustand zu ändern', () => {
    const tray = createTrayHarness();
    const templates: MenuItemConstructorOptions[][] = [];
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: (template) => {
        templates.push(template);
        return {} as Menu;
      },
      onOpen: vi.fn(),
      onLock: vi.fn(),
      onQuit: vi.fn(),
    });
    service.initialize();
    service.updateState({ locked: false, settings: DEFAULT_SETTINGS });
    const before = templates.length;

    service.refreshLabels();

    expect(templates).toHaveLength(before + 1);
    expect(labels(templates.at(-1) ?? [])[0]).toBe('Kryptris – entsperrt');
    expect(tray.setToolTip).toHaveBeenLastCalledWith('Kryptris – entsperrt');
  });

  it('beschriftet Menü und Tooltip nach dem Wechsel auf Englisch und wieder auf Deutsch', () => {
    const tray = createTrayHarness();
    const templates: MenuItemConstructorOptions[][] = [];
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: (template) => {
        templates.push(template);
        return {} as Menu;
      },
      onOpen: vi.fn(),
      onLock: vi.fn(),
      onQuit: vi.fn(),
    });
    service.initialize();
    service.updateState({ locked: false, settings: DEFAULT_SETTINGS });

    setLanguage('en');
    service.refreshLabels();
    expect(labels(templates.at(-1) ?? [])).toEqual([
      'Kryptris – unlocked',
      'Open',
      'Lock now',
      'Quit',
    ]);
    expect(tray.setToolTip).toHaveBeenLastCalledWith('Kryptris – unlocked');
    service.updateState({ locked: true, settings: DEFAULT_SETTINGS });
    expect(tray.setToolTip).toHaveBeenLastCalledWith('Kryptris – locked');
    expect(findMenuItem(templates.at(-1) ?? [], 'Lock now').enabled).toBe(false);

    setLanguage('de');
    service.refreshLabels();
    expect(labels(templates.at(-1) ?? [])).toEqual([
      'Kryptris – gesperrt',
      'Öffnen',
      'Jetzt sperren',
      'Beenden',
    ]);
  });

  it('lässt refreshLabels ohne Tray-Symbol folgenlos', () => {
    const buildMenu = vi.fn(() => ({}) as Menu);
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => {
        throw new Error('Kein System-Tray verfügbar.');
      },
      buildMenu,
      onOpen: vi.fn(),
      onLock: vi.fn(),
      onQuit: vi.fn(),
      onError: vi.fn(),
    });
    service.initialize();

    expect(() => service.refreshLabels()).not.toThrow();
    expect(buildMenu).not.toHaveBeenCalled();
  });

  it('setzt Autostart pro Benutzer reversibel und nur bei einer echten Änderung', () => {
    const tray = createTrayHarness();
    const setLoginItemSettings = vi.fn();
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings },
      createTray: () => tray.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => undefined,
      onQuit: () => undefined,
    });
    const enabled = {
      ...DEFAULT_SETTINGS,
      startWithWindows: true,
      startMinimized: true,
    };

    service.apply(enabled);
    service.apply(enabled);
    service.apply(DEFAULT_SETTINGS);

    expect(setLoginItemSettings).toHaveBeenCalledTimes(2);
    expect(setLoginItemSettings).toHaveBeenNthCalledWith(1, {
      openAtLogin: true,
      args: [START_MINIMIZED_ARGUMENT],
    });
    expect(setLoginItemSettings).toHaveBeenLastCalledWith({
      openAtLogin: false,
      args: [],
    });
  });

  it('übernimmt Tray-Policies erst nach erfolgreicher Windows-Policy', () => {
    const tray = createTrayHarness();
    const setLoginItemSettings = vi.fn(() => {
      throw new Error('Windows verweigert den Startwert.');
    });
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings },
      createTray: () => tray.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => undefined,
      onQuit: () => undefined,
    });

    expect(() =>
      service.apply({ ...DEFAULT_SETTINGS, minimizeToTray: true, startWithWindows: true }),
    ).toThrow(/Windows verweigert/i);
    expect(service.shouldHideOnMinimize()).toBe(false);
    expect(service.shouldHideOnClose()).toBe(false);
  });

  it('behält die entschlüsselten Fenster-Policies nur im laufenden Prozess nach einem Lock', () => {
    const tray = createTrayHarness();
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => undefined,
      onQuit: () => undefined,
    });
    const enabled = { ...DEFAULT_SETTINGS, minimizeToTray: true, closeToTray: true };
    service.initialize();

    service.updateState({ locked: false, settings: enabled });
    service.updateState({ locked: true, settings: null });

    expect(service.shouldHideOnMinimize()).toBe(true);
    expect(service.shouldHideOnClose()).toBe(true);
  });

  it('sperrt beim Schließen in den Infobereich vor dem Verbergen', async () => {
    const tray = createTrayHarness();
    const events: string[] = [];
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => {
        events.push('lock');
        return Promise.resolve();
      },
      onQuit: () => undefined,
    });

    await service.hideAfterLock(() => events.push('hide'));

    expect(events).toEqual(['lock', 'hide']);
  });

  it('zeigt erst nach einem gelungenen Sperren „gesperrt“ und verbirgt sonst nichts', async () => {
    const tray = createTrayHarness();
    const templates: MenuItemConstructorOptions[][] = [];
    const lockFailure = new Error('Sperren fehlgeschlagen');
    const onError = vi.fn();
    const hide = vi.fn();
    const show = vi.fn();
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: (template) => {
        templates.push(template);
        return {} as Menu;
      },
      onOpen: () => undefined,
      onLock: () => Promise.reject(lockFailure),
      onQuit: () => undefined,
      onError,
    });
    service.initialize();
    service.updateState({ locked: false, settings: DEFAULT_SETTINGS });
    tray.setToolTip.mockClear();

    await expect(service.hideAfterLock(hide)).rejects.toBe(lockFailure);
    await expect(service.showAfterLock(show)).rejects.toBe(lockFailure);
    const lockItem = findMenuItem(templates.at(-1) ?? [], 'Jetzt sperren');
    (lockItem.click as (() => void) | undefined)?.();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(lockFailure));

    expect(hide).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
    expect(tray.setToolTip).not.toHaveBeenCalledWith('Kryptris – gesperrt');
    expect(findMenuItem(templates.at(-1) ?? [], 'Jetzt sperren').enabled).toBe(true);
  });

  it('sperrt bei einer lokalen Benachrichtigung vor dem Zeigen des Fensters', async () => {
    const tray = createTrayHarness();
    const events: string[] = [];
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => tray.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => {
        events.push('lock');
        return Promise.resolve();
      },
      onQuit: () => undefined,
    });

    await service.showAfterLock(() => events.push('show'));

    expect(events).toEqual(['lock', 'show']);
  });

  it('erkennt ausschließlich das explizite minimierte Autostart-Argument', () => {
    expect(wasStartedMinimized(['electron', 'app', START_MINIMIZED_ARGUMENT])).toBe(true);
    expect(wasStartedMinimized(['electron', 'app', '--start-minimized-extra'])).toBe(false);
    expect(wasStartedMinimized(['electron', 'app'])).toBe(false);
  });

  it('meldet ein vorhandenes Tray-Symbol als verfügbar', () => {
    const harness = createTrayHarness();
    const service = new WindowsIntegrationService({
      app: { setLoginItemSettings: vi.fn() },
      createTray: () => harness.tray,
      buildMenu: () => ({}) as Menu,
      onOpen: () => undefined,
      onLock: () => undefined,
      onQuit: () => undefined,
    });

    expect(service.isTrayAvailable()).toBe(false);
    service.initialize();
    expect(service.isTrayAvailable()).toBe(true);
  });
});

describe('createDesktopIntegrationErrorReporter', () => {
  it('warnt nur unter Windows sichtbar und schreibt sonst nur eine Protokollzeile', () => {
    const error = new Error('Tray fehlt');
    for (const platform of ['linux', 'darwin'] as const) {
      const warn = vi.fn();
      const log = vi.fn();
      createDesktopIntegrationErrorReporter({ platform, warn, log })(error);
      expect(warn).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(error);
    }
    const warn = vi.fn();
    const log = vi.fn();
    createDesktopIntegrationErrorReporter({ platform: 'win32', warn, log })(error);
    expect(warn).toHaveBeenCalledWith(error);
    expect(log).not.toHaveBeenCalled();
  });
});
