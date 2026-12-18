import { useId, useState } from 'react';

import { DATA_DIR_NAME } from '../../shared/features.generated';
import { useMessages } from '../i18n';
import { LICENSE_TEXT, THIRD_PARTY_NOTICES } from '../legal-texts';
import { Button, Modal, ToolPage } from './ui';

/** The same line as package.json build.copyright, which the exe carries as LegalCopyright. */
export const COPYRIGHT = 'Copyright © 2026 Kryptris contributors';

/** Werkzeuge › Über Kryptris: version, licence and third-party notices, all offline. */
export function AboutView({ version }: { version: string }) {
  const m = useMessages();
  return (
    <ToolPage title={m.about.title} description={m.about.description} className="about-view">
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
  const m = useMessages();
  return (
    <Modal
      open={open}
      title={m.about.title}
      description={m.about.description}
      size="wide"
      dismissOnBackdrop
      onClose={onClose}
    >
      <AboutContent version={version} headingLevel={3} />
    </Modal>
  );
}

function AboutContent({ version, headingLevel }: { version: string; headingLevel: 2 | 3 }) {
  const m = useMessages();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="about-view__sections">
      <section className="about-view__section">
        <Heading>Kryptris {version}</Heading>
        <p>{m.about.tagline}</p>
        <p>{COPYRIGHT}</p>
        <p>{m.about.dataFolder(`%APPDATA%\\${DATA_DIR_NAME}`)}</p>
      </section>

      <section className="about-view__section">
        <Heading>{m.about.licence.title}</Heading>
        <p>{m.about.licence.notice}</p>
        <p>{m.about.licence.warranty}</p>
        <LegalText
          showLabel={m.about.licence.show}
          hideLabel={m.about.licence.hide}
          label={m.about.licence.label}
          text={LICENSE_TEXT}
        />
        <p>{m.about.licence.source(version)}</p>
      </section>

      <section className="about-view__section">
        <Heading>{m.about.thirdParty.title}</Heading>
        <p>{m.about.thirdParty.intro}</p>
        <p>{m.about.thirdParty.scoring}</p>
        <p>{m.about.thirdParty.chromium}</p>
        <LegalText
          showLabel={m.about.thirdParty.show}
          hideLabel={m.about.thirdParty.hide}
          label={m.about.thirdParty.label}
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
