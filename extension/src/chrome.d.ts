// The part of the extension APIs of Chrome and Edge that the Kryptris extension uses, typed by
// hand: the project adds no npm package for it (ADR 0012). Only what extension/src calls.

/** Replaced by vite.extension.config.ts: the Native Messaging host of the build variant. */
declare const __KRYPTRIS_BROWSER_HOST__: string;
/** Replaced by vite.extension.config.ts: true only in the test variant, never in a store build. */
declare const __KRYPTRIS_EXTENSION_TEST__: boolean;
/** Replaced by vite.extension.config.ts: EXTENSION_TEST_MARKER in the test variant, else ''. */
declare const __KRYPTRIS_EXTENSION_TEST_MARKER__: string;

declare namespace chrome {
  namespace runtime {
    interface Port {
      postMessage(message: unknown): void;
      disconnect(): void;
      onMessage: { addListener(callback: (message: unknown) => void): void };
      onDisconnect: { addListener(callback: () => void): void };
    }
    const lastError: { message?: string } | undefined;
    function connectNative(application: string): Port;
    function getURL(path: string): string;
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
    }
    function query(filter: { active: boolean; currentWindow: boolean }): Promise<Tab[]>;
    function get(tabId: number): Promise<Tab>;
    /** Only for the extension's own pairing tab; needs no permission. */
    function create(properties: { url: string }): Promise<Tab>;
  }

  namespace scripting {
    interface InjectionResult<T> {
      frameId: number;
      result?: T;
    }
    function executeScript<Args extends unknown[], Result>(injection: {
      target: { tabId: number; frameIds: number[] };
      world: 'ISOLATED';
      func: (...args: Args) => Result;
      args?: Args;
    }): Promise<InjectionResult<Awaited<Result>>[]>;
  }

  namespace i18n {
    function getMessage(name: string, substitutions?: string | string[]): string;
  }

  namespace commands {
    const onCommand: {
      addListener(callback: (command: string, tab?: chrome.tabs.Tab) => void): void;
    };
  }

  namespace action {
    function openPopup(): Promise<void>;
  }
}
