import { Check, RefreshCw, WandSparkles } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { GeneratedSecret, PasswordGeneratorOptions } from '../../shared/models';
import type { Notify } from '../types';
import { describeError } from '../utils';
import { Button, Disclosure, Field, Modal } from './ui';

const DEFAULT_GENERATOR_OPTIONS: PasswordGeneratorOptions = {
  mode: 'password',
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeSimilar: true,
  excludedCharacters: '',
  requiredCharacters: '',
  minimumUppercase: 1,
  minimumLowercase: 1,
  minimumNumbers: 1,
  minimumSymbols: 1,
  wordCount: 5,
  separator: '-',
  capitalizeWords: false,
  includeNumber: true,
};

/** Pause after the last option change before a new value is generated. */
const REGENERATE_DELAY_MS = 150;

interface SecretGeneratorProps {
  open: boolean;
  notify: Notify;
  onClose: () => void;
  onUse: (value: string) => void;
}

export function SecretGenerator({ open, notify, onClose, onUse }: SecretGeneratorProps) {
  const [options, setOptionsState] = useState<PasswordGeneratorOptions>(DEFAULT_GENERATOR_OPTIONS);
  const [result, setResult] = useState<GeneratedSecret | null>(null);
  const [busy, setBusy] = useState(false);
  // True from an option change until the value for the changed options has arrived.
  const [regenerationPending, setRegenerationPending] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  // Only the latest request may show its value; closing or a newer request invalidates older ones.
  const requestRef = useRef(0);
  const optionsChangedRef = useRef(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // A closed generator keeps no value: the next opening never offers one shown before.
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) {
      setResult(null);
      setBusy(false);
      setRegenerationPending(false);
    }
  }

  const generate = async (nextOptions: PasswordGeneratorOptions) => {
    requestRef.current += 1;
    const request = requestRef.current;
    setBusy(true);
    try {
      const generated = await window.vaulta.generator.generate(nextOptions);
      if (request === requestRef.current) setResult(generated);
    } catch (error: unknown) {
      if (request === requestRef.current) {
        notify('error', 'Generierung fehlgeschlagen', describeError(error));
      }
    } finally {
      if (request === requestRef.current) {
        setBusy(false);
        setRegenerationPending(false);
      }
    }
  };
  const generateForEffect = useEffectEvent((nextOptions: PasswordGeneratorOptions) => {
    void generate(nextOptions);
  });

  // Every opening generates a fresh value at once; option changes regenerate after a short pause.
  useEffect(() => {
    if (!open) return;
    const delay = optionsChangedRef.current ? REGENERATE_DELAY_MS : 0;
    optionsChangedRef.current = false;
    const timer = window.setTimeout(() => generateForEffect(options), delay);
    return () => {
      window.clearTimeout(timer);
      requestRef.current += 1;
    };
  }, [open, options]);

  const setOptions = (update: (current: PasswordGeneratorOptions) => PasswordGeneratorOptions) => {
    optionsChangedRef.current = true;
    setRegenerationPending(true);
    setOptionsState(update);
  };

  const use = () => {
    if (result && !busy && !regenerationPending) onUse(result.value);
  };

  return (
    <Modal
      open={open}
      title="Passwort- und Passphrasengenerator"
      description="Die Zufallswerte werden lokal über den kryptografisch sicheren Systemgenerator erzeugt und erst mit dem Eintrag gespeichert."
      size="large"
      onClose={onClose}
      footer={
        <div className="modal__inline-actions">
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            icon={<Check />}
            disabled={!result || busy || regenerationPending}
            onClick={use}
          >
            Übernehmen
          </Button>
        </div>
      }
    >
      <div className="generator-layout">
        <div className="generator-result">
          <WandSparkles />
          <code>{result?.value ?? 'Wird sicher erzeugt …'}</code>
          {result && (
            <div className="generator-score">
              <span style={{ width: `${String(Math.max(8, result.score * 20))}%` }} />
              <strong>{result.label}</strong>
              <small>Geschätzte Knackzeit: {result.crackTime}</small>
            </div>
          )}
        </div>

        <div className="generator-controls">
          <div className="segmented-control" role="group" aria-label="Generatorart">
            <button
              type="button"
              className={options.mode === 'password' ? 'is-active' : ''}
              aria-pressed={options.mode === 'password'}
              onClick={() => setOptions((current) => ({ ...current, mode: 'password' }))}
            >
              Passwort
            </button>
            <button
              type="button"
              className={options.mode === 'passphrase' ? 'is-active' : ''}
              aria-pressed={options.mode === 'passphrase'}
              onClick={() => setOptions((current) => ({ ...current, mode: 'passphrase' }))}
            >
              Passphrase
            </button>
          </div>
          <Button icon={<RefreshCw />} busy={busy} onClick={() => void generate(options)}>
            Neu erzeugen
          </Button>
        </div>

        {options.mode === 'password' ? (
          <div className="stack">
            <Field label={`Länge: ${String(options.length)}`}>
              <input
                type="range"
                min={8}
                max={128}
                value={options.length}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setOptions((current) => ({
                    ...current,
                    length: Number(value),
                  }));
                }}
              />
            </Field>
            <div className="generator-checks">
              {(
                [
                  ['uppercase', 'A–Z', 'Großbuchstaben'],
                  ['lowercase', 'a–z', 'Kleinbuchstaben'],
                  ['numbers', '0–9', 'Zahlen'],
                  ['symbols', 'Sonderzeichen', 'Sonderzeichen'],
                ] as const
              ).map(([key, label, name]) => (
                <label className="check-row check-row--compact" key={key}>
                  <input
                    type="checkbox"
                    aria-label={name}
                    checked={options[key]}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setOptions((current) => ({ ...current, [key]: checked }));
                    }}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <Disclosure
              title="Erweitert"
              expanded={advancedOpen}
              onToggle={() => setAdvancedOpen((current) => !current)}
            >
              <label className="check-row check-row--compact">
                <input
                  type="checkbox"
                  checked={options.excludeSimilar}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setOptions((current) => ({ ...current, excludeSimilar: checked }));
                  }}
                />
                <span>Ähnliche Zeichen vermeiden</span>
              </label>
              <div className="form-grid form-grid--two">
                <Field label="Zeichen ausschließen">
                  <input
                    value={options.excludedCharacters}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setOptions((current) => ({
                        ...current,
                        excludedCharacters: value,
                      }));
                    }}
                  />
                </Field>
                <Field label="Zwingend enthalten">
                  <input
                    value={options.requiredCharacters}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setOptions((current) => ({
                        ...current,
                        requiredCharacters: value,
                      }));
                    }}
                  />
                </Field>
              </div>
              <div className="form-grid form-grid--four">
                <NumberField
                  label="Min. A–Z"
                  value={options.minimumUppercase}
                  onChange={(value) =>
                    setOptions((current) => ({ ...current, minimumUppercase: value }))
                  }
                />
                <NumberField
                  label="Min. a–z"
                  value={options.minimumLowercase}
                  onChange={(value) =>
                    setOptions((current) => ({ ...current, minimumLowercase: value }))
                  }
                />
                <NumberField
                  label="Min. Zahlen"
                  value={options.minimumNumbers}
                  onChange={(value) =>
                    setOptions((current) => ({ ...current, minimumNumbers: value }))
                  }
                />
                <NumberField
                  label="Min. Symbole"
                  value={options.minimumSymbols}
                  onChange={(value) =>
                    setOptions((current) => ({ ...current, minimumSymbols: value }))
                  }
                />
              </div>
            </Disclosure>
          </div>
        ) : (
          <div className="stack">
            <Field label={`Wortanzahl: ${String(options.wordCount)}`}>
              <input
                type="range"
                min={3}
                max={12}
                value={options.wordCount}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setOptions((current) => ({
                    ...current,
                    wordCount: Number(value),
                  }));
                }}
              />
            </Field>
            <Field label="Trennzeichen">
              <input
                value={options.separator}
                maxLength={4}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setOptions((current) => ({ ...current, separator: value }));
                }}
              />
            </Field>
            <label className="check-row check-row--compact">
              <input
                type="checkbox"
                checked={options.capitalizeWords}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setOptions((current) => ({
                    ...current,
                    capitalizeWords: checked,
                  }));
                }}
              />
              <span>Wörter großschreiben</span>
            </label>
            <label className="check-row check-row--compact">
              <input
                type="checkbox"
                checked={options.includeNumber}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setOptions((current) => ({
                    ...current,
                    includeNumber: checked,
                  }));
                }}
              />
              <span>Zahl ergänzen</span>
            </label>
          </div>
        )}
      </div>
    </Modal>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        min={0}
        max={20}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </Field>
  );
}
