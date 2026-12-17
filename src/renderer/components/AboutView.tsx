import { useId, useState } from 'react';

import { DATA_DIR_NAME } from '../../shared/features.generated';
import { LICENSE_TEXT, THIRD_PARTY_NOTICES } from '../legal-texts';
import { Button, Modal, ToolPage } from './ui';

const TITLE = 'Über Kryptris';
const DESCRIPTION = 'Version, Lizenz und Hinweise zu verwendeten Komponenten.';
/** The same line as package.json build.copyright, which the exe carries as LegalCopyright. */
export const COPYRIGHT = 'Copyright © 2026 Kryptris contributors';

/** Werkzeuge › Über Kryptris: version, licence and third-party notices, all offline. */
export function AboutView({ version }: { version: string }) {
  return (
    <ToolPage title={TITLE} description={DESCRIPTION} className="about-view">
      <AboutContent version={version} headingLevel={2} />
    </ToolPage>
  );
}

/** The same content before the unlock, from the footer of the start screen. */
export function AboutDialog({
  open,
  version,
  onClose,
}: {
  open: boolean;
  version: string;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      title={TITLE}
      description={DESCRIPTION}
      size="wide"
      dismissOnBackdrop
      onClose={onClose}
    >
      <AboutContent version={version} headingLevel={3} />
    </Modal>
  );
}

function AboutContent({ version, headingLevel }: { version: string; headingLevel: 2 | 3 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="about-view__sections">
      <section className="about-view__section">
        <Heading>Kryptris {version}</Heading>
        <p>Lokaler Passwort-Manager für Windows, der vollständig offline arbeitet.</p>
        <p>{COPYRIGHT}</p>
        <p>{`Deine Daten liegen in %APPDATA%\\${DATA_DIR_NAME}.`}</p>
      </section>

      <section className="about-view__section">
        <Heading>Lizenz</Heading>
        <p>
          Kryptris ist freie Software: Du kannst es unter den Bedingungen der GNU General Public
          License, wie von der Free Software Foundation veröffentlicht, weitergeben und/oder
          verändern, entweder gemäß Version 3 der Lizenz oder (nach deiner Wahl) jeder späteren
          Version.
        </p>
        <p>
          Kryptris wird in der Hoffnung verbreitet, dass es nützlich ist, aber OHNE JEDE
          GEWÄHRLEISTUNG – sogar ohne die implizite Gewährleistung der MARKTGÄNGIGKEIT oder der
          EIGNUNG FÜR EINEN BESTIMMTEN ZWECK. Einzelheiten stehen in der GNU General Public License.
          Rechtsverbindlich ist allein der englische Originaltext.
        </p>
        <LegalText
          showLabel="Lizenztext anzeigen"
          hideLabel="Lizenztext ausblenden"
          label="Lizenztext"
          text={LICENSE_TEXT}
        />
        <p>
          Quellcode: Den vollständigen Quellcode dieser Version findest du im öffentlichen
          GitHub-Repository github.com/Kryptris/Kryptris unter dem Tag v{version}.
        </p>
      </section>

      <section className="about-view__section">
        <Heading>Komponenten Dritter</Heading>
        <p>
          Kryptris enthält Open-Source-Komponenten anderer Projekte, darunter Electron, React, zod
          und zxcvbn-ts. Ihre Lizenzen und Urheberrechtshinweise sind hier vollständig enthalten.
        </p>
        <p>
          Die Passwortbewertung nutzt Daten aus der EFF-Wortliste (CC BY 4.0), der Passwortsammlung
          von Mark Burnett (gemeinfrei) und deutschen Worthäufigkeiten aus OpenSubtitles 2024 über
          OPUS (ODC-BY).
        </p>
        <p>
          Die Lizenzen von Chromium und den darin enthaltenen Komponenten liegen im Programmordner
          in LICENSES.chromium.html, die von Electron in LICENSE.electron.txt.
        </p>
        <LegalText
          showLabel="Hinweise anzeigen"
          hideLabel="Hinweise ausblenden"
          label="Hinweise zu Komponenten Dritter"
          text={THIRD_PARTY_NOTICES}
        />
      </section>
    </div>
  );
}

/** A long legal text behind a button, shown as plain text: never as HTML or Markdown, no links. */
function LegalText({
  showLabel,
  hideLabel,
  label,
  text,
}: {
  showLabel: string;
  hideLabel: string;
  label: string;
  text: string;
}) {
  const textId = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        aria-expanded={open}
        aria-controls={open ? textId : undefined}
        onClick={() => setOpen(!open)}
      >
        {open ? hideLabel : showLabel}
      </Button>
      {open && (
        <pre id={textId} className="legal-text" tabIndex={0} aria-label={label}>
          {text}
        </pre>
      )}
    </>
  );
}
