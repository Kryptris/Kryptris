/** The tabs of Einstellungen, in the order the tab bar shows them. */
export type SettingsTab = 'security' | 'privacy' | 'backup' | 'advanced';

export const SETTINGS_TAB_ORDER: readonly SettingsTab[] = [
  'security',
  'privacy',
  'backup',
  'advanced',
];

export const SETTINGS_TAB_LABELS: Record<SettingsTab, string> = {
  security: 'Sicherheit',
  privacy: 'Zwischenablage & Sichtschutz',
  backup: 'Backups',
  advanced: 'Erweitert',
};

/** A section inside a tab that a link outside Einstellungen can scroll to. */
export type SettingsSection = 'factors';

/** A place a link outside Einstellungen asks for: a tab, or a section on one. */
export type SettingsLink = SettingsTab | SettingsSection;

/** The tab and, for a section, the section a link opens. */
export function resolveSettingsLink(link: SettingsLink): {
  tab: SettingsTab;
  section?: SettingsSection;
} {
  return link === 'factors' ? { tab: 'security', section: link } : { tab: link };
}

/** The element id of a section, the target of its scroll. */
export const settingsSectionId = (section: SettingsSection) => `settings-section-${section}`;
