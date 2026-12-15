import { describe, expect, it, vi } from 'vitest';

import {
  KRYPTRIS_TRAY_ICON_2X_DATA_URL,
  KRYPTRIS_TRAY_ICON_DATA_URL,
  createKryptrisTrayIcon,
} from '../../src/main/tray-icon';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function decodePng(dataUrl: string): { width: number; height: number } {
  expect(dataUrl).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/u);
  const bytes = Buffer.from(dataUrl.split(',', 2)[1] ?? '', 'base64');
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  // The first chunk of every PNG is IHDR: length 13, then width and height as big-endian ints.
  expect(bytes.readUInt32BE(8)).toBe(13);
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('Kryptris-Tray-Symbol', () => {
  it('bettet ein PNG ein, das nativeImage auf jeder Plattform lesen kann', () => {
    // nativeImage decodes PNG and JPEG only; an SVG data URL gave an empty image (RA-6).
    expect(decodePng(KRYPTRIS_TRAY_ICON_DATA_URL)).toEqual({ width: 16, height: 16 });
    expect(decodePng(KRYPTRIS_TRAY_ICON_2X_DATA_URL)).toEqual({ width: 32, height: 32 });
    expect(KRYPTRIS_TRAY_ICON_DATA_URL).not.toMatch(/https?:/u);
  });

  it('verwendet die eingebettete Quelle und verweigert ein unsichtbares Tray-Symbol', () => {
    const addRepresentation = vi.fn();
    const createFromDataURL = vi.fn(() => ({ isEmpty: () => false, addRepresentation }));

    const icon = createKryptrisTrayIcon({ createFromDataURL });

    expect(icon.isEmpty()).toBe(false);
    expect(createFromDataURL).toHaveBeenCalledWith(KRYPTRIS_TRAY_ICON_DATA_URL);
    expect(addRepresentation).toHaveBeenCalledWith({
      scaleFactor: 2,
      dataURL: KRYPTRIS_TRAY_ICON_2X_DATA_URL,
    });
    expect(() =>
      createKryptrisTrayIcon({
        createFromDataURL: () => ({ isEmpty: () => true, addRepresentation }),
      }),
    ).toThrow(/Tray-Symbol/i);
  });
});
