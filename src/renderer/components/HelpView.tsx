import {
  ArchiveRestore,
  EyeOff,
  FileWarning,
  Info,
  Keyboard,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';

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
  return (
    <ToolPage
      title="Hilfe & Datenschutz"
      description="Antworten zu Sicherheit, Wiederherstellung und Datenschutz."
      className="help-view"
    >
      <InlineNotice kind="info" title="Offline-Zusage">
        Kryptris lädt aus dieser Hilfe keine Bilder, Links oder Inhalte nach. Es werden keine
        Telemetriedaten übertragen.
      </InlineNotice>

      <div className="help-view__sections">
        <section className="help-view__section" aria-labelledby="help-lock-title">
          <h2 id="help-lock-title">
            <ShieldCheck aria-hidden="true" />
            Sicher arbeiten
          </h2>
          <p>
            Sperre Kryptris sofort, bevor du deinen Platz verlässt. Beim Sperren werden
            entschlüsselte Ansichten und laufende lokale Aufgaben beendet oder ungültig.
          </p>
          <ul>
            <li>Nutze ein langes, einzigartiges Master-Passwort.</li>
            <li>
              Prüfe die automatische Sperre unter Einstellungen › Sicherheit und die
              Zwischenablage-Frist unter Einstellungen › Zwischenablage & Sichtschutz.
            </li>
            <li>Unter Sicherheit › Übersicht siehst du, welche Einträge Handlungsbedarf haben.</li>
            <li>
              Was Kryptris lokal protokolliert, zeigt Werkzeuge › Aktivitätsprotokoll; Umfang und
              Aufbewahrung legst du unter Einstellungen › Erweitert fest.
            </li>
          </ul>
        </section>

        <section className="help-view__section" aria-labelledby="help-focus-title">
          <h2 id="help-focus-title">
            <EyeOff aria-hidden="true" />
            Sichtschutz
          </h2>
          <p>
            Der Fokusmodus blendet in Listen Zusatztexte, Tags und Vorschau-Aktionen aus. Er
            reduziert sichtbare Informationen, verschlüsselt den geöffneten Tresor aber nicht
            zusätzlich.
          </p>
          <p>
            Der Windows-Inhaltsschutz kann Bildschirmaufnahmen erschweren. Er verhindert keine
            Aufnahme durch jede Software oder ein anderes Gerät. Beides schaltest du unter
            Einstellungen › Zwischenablage & Sichtschutz ein.
          </p>
          <Button variant="secondary" onClick={onOpenSettings}>
            Sichtschutz öffnen
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-recovery-title">
          <h2 id="help-recovery-title">
            <KeyRound aria-hidden="true" />
            Wiederherstellung
          </h2>
          <p>
            Richte einen Wiederherstellungsschlüssel ein, solange du den Tresor sicher öffnen
            kannst. Er ist ein separater Zugang und ersetzt kein Master-Passwort.
          </p>
          <p>
            Öffne Einstellungen › Sicherheit › Zugang & Faktoren, wähle beim
            Wiederherstellungsschlüssel „Einrichten“ oder „Ersetzen“ und bewahre den neuen Schlüssel
            einmalig und getrennt vom Gerät auf. Teile ihn mit niemandem.
          </p>
          <Button variant="secondary" onClick={onOpenRecovery}>
            Wiederherstellung öffnen
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-backup-title">
          <h2 id="help-backup-title">
            <ArchiveRestore aria-hidden="true" />
            Backups & Wiederherstellung
          </h2>
          <p>
            Lege Backups unter Werkzeuge › Sichern & Exportieren › Backup an und prüfe dort mit
            einem Probelauf, ob ein aktuelles verschlüsseltes Backup lesbar ist. Automatische
            Backups stellst du unter Einstellungen › Backups ein.
          </p>
          <p>
            Ein Backup schützt nicht vor einem vergessenen Master-Passwort ohne gültigen
            Wiederherstellungsweg. Stelle nur aus einem erwarteten Backup wieder her und
            kontrolliere danach die Einträge. Bei endgültig gelöschten Papierkorb-Einträgen hilft
            nur ein zuvor erstelltes Backup.
          </p>
          <Button variant="secondary" onClick={onOpenBackups}>
            Backups öffnen
          </Button>
        </section>

        <section className="help-view__section" aria-labelledby="help-factors-title">
          <h2 id="help-factors-title">
            <ShieldCheck aria-hidden="true" />
            Zusätzliche Faktoren
          </h2>
          <p>
            TOTP und kompatible Sicherheitsschlüssel können den Zugang unter Einstellungen ›
            Sicherheit › Zugang & Faktoren zusätzlich absichern. Halte mindestens einen unabhängigen
            Wiederherstellungsweg bereit, bevor du einen Faktor entfernst oder ersetzt.
          </p>
        </section>

        <section className="help-view__section" aria-labelledby="help-export-title">
          <h2 id="help-export-title">
            <FileWarning aria-hidden="true" />
            Klartext-Exporte sind riskant
          </h2>
          <p>
            CSV- und ähnliche Klartext-Exporte unter Werkzeuge › Sichern & Exportieren › Export
            können Geheimnisse ohne Tresorverschlüsselung enthalten. Erstelle sie nur, wenn nötig,
            auf einem vertrauenswürdigen lokalen Ziel.
          </p>
          <p>
            Öffne sie nicht in synchronisierten Diensten, Messenger-Anhängen oder ungeschützten
            Tabellen und lösche sie anschließend sicher. Bevorzuge das verschlüsselte
            Kryptris-Backup, wenn kein Klartextformat erforderlich ist.
          </p>
        </section>

        <section className="help-view__section" aria-labelledby="help-shortcuts-title">
          <h2 id="help-shortcuts-title">
            <Keyboard aria-hidden="true" />
            Tastatur
          </h2>
          <dl className="help-view__shortcuts">
            <div>
              <dt>Strg + F</dt>
              <dd>Tresor durchsuchen</dd>
            </div>
            <div>
              <dt>Strg + K</dt>
              <dd>Schnellzugriff öffnen</dd>
            </div>
            <div>
              <dt>Strg + L</dt>
              <dd>Kryptris sofort sperren</dd>
            </div>
            <div>
              <dt>Esc</dt>
              <dd>Offene Auswahl oder Navigation schließen</dd>
            </div>
          </dl>
        </section>
      </div>

      <Button variant="ghost" icon={<Info />} className="help-view__about" onClick={onOpenAbout}>
        Über Kryptris
      </Button>
    </ToolPage>
  );
}
