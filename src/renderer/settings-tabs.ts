/** The tabs of Einstellungen, in the order the tab bar shows them. */
export type SettingsTab = 'security' | 'clipboard' | 'windows' | 'backup' | 'factors' | 'advanced';

export const SETTINGS_TAB_ORDER: readonly SettingsTab[] = [
  'security',
  'clipboard',
  'windows',
  'backup',
  'factors',
  'advanced',
];

export const SETTINGS_TAB_LABELS: Record<SettingsTab, string> = {
  security: 'Sicherheit',
  clipboard: 'Zwischenablage',
  windows: 'Windows & Sichtschutz',
  backup: 'Backups',
  factors: 'Zugang & Faktoren',
  advanced: 'Erweitert',
};
