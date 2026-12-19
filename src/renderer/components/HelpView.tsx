import {
  ArchiveRestore,
  EyeOff,
  FileWarning,
  Info,
  Keyboard,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';

import { useMessages } from '../i18n';
import { Button, InlineNotice, ToolPage } from './ui';

export function HelpView({
  onOpenSettings,
  onOpenRecovery,
  onOpenBackups,
  onOpenAbout,
}: {
  onOpenSettings: () => void;
  onOpenRecovery: () => void;
  onOpenBackups: () => void;
  onOpenAbout: () => void;
}) {
  const m = useMessages();
  const h = m.help;
  // The places the help points to, by the names the navigation shows (ADR 0013).
  const { tools, settings } = m.nav;
  const tabs = m.settingsTabs;
  const transfer = m.workspace.transferPage;
  const factors = m.settings.factors;
  return (
    <ToolPage title={m.nav.help} description={h.description} className="help-view">
      <InlineNotice kind="info" title={h.offline.title}>
        {h.offline.message}
      </InlineNotice>

      <div className="help-view__sections">
        <section className="help-view__section" aria-labelledby="help-lock-title">
          <h2 id="help-lock-title">
            <ShieldCheck aria-hidden="true" />
            {h.lock.title}
          </h2>
          <p>{h.lock.intro}</p>
          <ul>
            <li>{h.lock.masterPassword}</li>
            <li>{h.lock.settings(settings, tabs.security, tabs.privacy)}</li>
            <li>{h.lock.overview(m.nav.security, m.workspace.securityPage.overview)}</li>
            <li>{h.lock.log(tools, m.auditLog.title, settings, tabs.advanced)}</li>
          </ul>
        </section>

        <section className="help-view__section" aria-labelledby="help-focus-title">
          <h2 id="help-focus-title">
            <EyeOff aria-hidden="true" />
            {h.privacy.title}
          </h2>
          <p>{h.privacy.focusMode}</p>
          <p>{h.privacy.contentProtection(settings, tabs.privacy)}</p>
          <Button variant="secondary" onClick={onOpenSettings}>
            {h.privacy.open}
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-recovery-title">
          <h2 id="help-recovery-title">
            <KeyRound aria-hidden="true" />
            {h.recovery.title}
          </h2>
          <p>{h.recovery.intro}</p>
          <p>
            {h.recovery.steps(
              settings,
              tabs.security,
              factors.title,
              factors.setUp,
              factors.replace,
            )}
          </p>
          <Button variant="secondary" onClick={onOpenRecovery}>
            {h.recovery.open}
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-backup-title">
          <h2 id="help-backup-title">
            <ArchiveRestore aria-hidden="true" />
            {h.backup.title}
          </h2>
          <p>{h.backup.create(tools, transfer.title, transfer.backup, settings, tabs.backup)}</p>
          <p>{h.backup.limits}</p>
          <Button variant="secondary" onClick={onOpenBackups}>
            {h.backup.open}
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-factors-title">
          <h2 id="help-factors-title">
            <ShieldCheck aria-hidden="true" />
            {h.factors.title}
          </h2>
          <p>{h.factors.description(settings, tabs.security, factors.title)}</p>
        </section>

        <section className="help-view__section" aria-labelledby="help-export-title">
          <h2 id="help-export-title">
            <FileWarning aria-hidden="true" />
            {h.export.title}
          </h2>
          <p>{h.export.where(tools, transfer.title, transfer.export)}</p>
          <p>{h.export.handling}</p>
        </section>

        <section className="help-view__section" aria-labelledby="help-shortcuts-title">
          <h2 id="help-shortcuts-title">
            <Keyboard aria-hidden="true" />
            {h.keyboard.title}
          </h2>
          <dl className="help-view__shortcuts">
            <div>
              <dt>{m.keys.ctrl} + F</dt>
              <dd>{m.workspace.search.label}</dd>
            </div>
            <div>
              <dt>{m.keys.ctrl} + K</dt>
              <dd>{m.shortcuts.openSwitcher}</dd>
            </div>
            <div>
              <dt>{m.keys.ctrl} + L</dt>
              <dd>{m.shortcuts.lock}</dd>
            </div>
            <div>
              <dt>Esc</dt>
              <dd>{h.keyboard.close}</dd>
            </div>
          </dl>
        </section>
      </div>

      <Button variant="ghost" icon={<Info />} className="help-view__about" onClick={onOpenAbout}>
        {m.about.title}
      </Button>
    </ToolPage>
  );
}
