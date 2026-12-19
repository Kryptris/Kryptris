/**
 * The heuristic for German text (ADR 0013), shared by the literal ratchet in user-copy.test.ts and
 * the English UI smoke test in tests/ui/english-smoke.test.tsx.
 */
const WORD_START = '(?<![\\p{L}\\p{N}_])';
const WORD_END = '(?![\\p{L}\\p{N}_])';
/** Frequent German words that English text does not use; each also with a capital letter. */
const GERMAN_WORDS = `
  der die das den dem des und oder nicht ist sind ein eine einen einem einer eines kein keine
  keinen keinem wird werden wurde wurden mit von vom auf bitte noch du dich dir dein deine deinen
  deinem deiner zu zum zur im beim bei nach aus kann konnte wenn auch nur jetzt schon alle alles
  diese dieser dieses hier neu neue neuer neues haben sich wie als bereits erneut gibt bis
  ohne mehr erinnern loslegen
`
  .trim()
  .split(/\s+/u);
/** German nouns and adjectives of the interface that English does not share. */
const GERMAN_TERMS = `
  Eintrag Tresor Tresore Passwort Ordner Datei Notiz Benutzername Webseite Fehler Weiter Kopieren
  Speichern Abbrechen Einstellungen Sicherheit Anzeigen Ausblenden Ja Nein Titel Zahl Datum
  Geheimnis Sperren Entsperren Suchen Suche Typ Ansicht Bericht Protokoll Zugang Faktoren Sprache
  Vorlage Vorlagen Anhang Feld Felder Wert Kennwort Konto Anmeldung Erinnerung Ablauf Hinweis
  Unbekannt Importiert Offen Andere Privat Gleiche Gleicher Gleiches Automatisch Automatische
  Lokal Lokale Lokaler Lokales Sehr Strg Weitere Leer Leere Gut Gute Aktiv Aktive Sicher Anzahl
  Auswahl Lizenz Farbe Adresse Favoriten Treffer Quelle Gruppe Befunde Befehle Werkzeuge
  Papierkorb Dubletten Vorname Nachname Anrede Hersteller Herausgeber Telefon Produkt Zeichen
  Sonderzeichen fehlt gilt Beenden Inhalt Fingerabdruck Kreditkarte Notizen Kommentar Kommentare
  Schwach Ausreichend Stark Zahlen Sekunden Tage Tagen Dateien Elemente Bilder Sonstige Manuell
  Inaktiv Zeitpunkt Ereignisse Aussteller Algorithmus Stellen Typen Tastatur Anwenden Bereich
  Bereiche Befund Verweis Bereit Zeile Hinweise Anderes Daten Firma Etage Favorit Adressen Sperre
  Sperrt Vorrang Durchsuchbar Aktuell Aktuelle Profil Zugeordnet Quellversion Kategorie
`
  .trim()
  .split(/\s+/u);
const GERMAN_VOCABULARY = [
  ...GERMAN_WORDS,
  ...GERMAN_WORDS.map((word) => word.charAt(0).toUpperCase() + word.slice(1)),
  ...GERMAN_TERMS,
].join('|');
/**
 * A heuristic for German text: umlauts, ß, „, German words, and word shapes English rarely has
 * (suffixes such as -ung or -keit, verb prefixes such as ent- or ver-, participles with ge-,
 * compounds of German stems). It misses some German words and flags a few English ones, so an
 * empty ratchet is not proof that no German is left (ADR 0013).
 */
export const GERMAN_LOOKING = new RegExp(
  [
    '[äöüÄÖÜß„]',
    `${WORD_START}(?:${GERMAN_VOCABULARY})${WORD_END}`,
    `\\p{Ll}(?:ung|ungen|keit|heit|lich|liche[nmrs]?|ieren|iert|ierte[nmrs]?)${WORD_END}`,
    `[Ss]ch(?:[aiulnrtw]|${WORD_END})`,
    '\\p{L}tz',
    `${WORD_START}\\p{Lu}\\p{Ll}{5,}[^e]en${WORD_END}`,
    `${WORD_START}(?:[Ee]nt|[Vv]er(?!sion)|[Zz]er|auf|aus|ein|vor|[Ww]ieder|[Hh]inzu|[Dd]urch|[Ee]r(?!r)|[Bb]e(?!tween)|[Gg]e)\\p{Ll}{3,}(?:en|t)${WORD_END}`,
    `${WORD_START}(?:an(?:zeig|ge|wend|leg|meld|pass)|sperr)\\p{Ll}*`,
    `\\p{Ll}(?:nummer|nummern|datum|adresse|daten|preis|typ|inhaber|liste|schlüssel|monat|jahr|tresor|ordner|bereich|bereiche|zustand|wert|anzahl|fehler|protokoll|umfang|inhalt|feld|lizenz|passwort|datei|telefon|assistent|modus|lauf|karte|zyklus|gibt|(?<=en|ge|or)name)${WORD_END}`,
    '\\p{Ll}(?:heits|keits|ungs)\\p{Ll}{3,}',
    `${WORD_START}(?:[Tt]resor|[Pp]asswort|[Oo]rdner|[Kk]lartext|[Zz]wischen|[Hh]aupt|[Hh]och|[Ll]izenz|[Zz]iel)\\p{Ll}+`,
  ].join('|'),
  'u',
);

/**
 * English words that the heuristic takes for German, removed before the English catalogue is
 * checked; each group with its reason.
 */
const ENGLISH_ALLOWLIST: ReadonlyArray<{
  readonly words: readonly string[];
  readonly reason: string;
}> = [
  {
    words: ['Forgotten', 'Overwritten', 'Rewritten', 'Strengthen'],
    reason: 'English -en forms with the shape of a German infinitive',
  },
  { words: ['benefit', 'verdict'], reason: 'English words that start like be- or ver- verbs' },
  { words: ['Bitwarden'], reason: 'product names that an import source is named by' },
];
const ENGLISH_ALLOWED = new RegExp(
  `${WORD_START}(?:${ENGLISH_ALLOWLIST.flatMap(({ words }) => words).join('|')})${WORD_END}`,
  'gu',
);

/** Whether a text of the English catalogue looks German. */
export function looksGermanInEnglish(text: string): boolean {
  return GERMAN_LOOKING.test(text.replace(ENGLISH_ALLOWED, ' '));
}
