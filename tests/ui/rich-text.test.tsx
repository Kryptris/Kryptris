// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { richText } from '../../src/renderer/rich-text';

afterEach(cleanup);

describe('richText (ADR 0013)', () => {
  it('setzt die Knoten an die Stellen des Satzes', () => {
    const { container } = render(
      <p>
        {richText('Du hast bereits ein Backup? {restore} oder {help}.', {
          restore: <button type="button">Wiederherstellen</button>,
          help: <a href="#hilfe">Hilfe</a>,
        })}
      </p>,
    );
    expect(container.innerHTML).toBe(
      '<p>Du hast bereits ein Backup? <button type="button">Wiederherstellen</button> oder <a href="#hilfe">Hilfe</a>.</p>',
    );
  });

  it('lässt einen Satz ohne Stellen unverändert', () => {
    const { container } = render(<p>{richText('Keine Stellen.', {})}</p>);
    expect(container.innerHTML).toBe('<p>Keine Stellen.</p>');
  });

  it('wirft bei einer Stelle ohne Knoten', () => {
    expect(() => richText('Öffne {link}.', {})).toThrow('{link}');
  });

  it('wirft bei einem Knoten ohne Stelle', () => {
    expect(() => richText('Öffne die Hilfe.', { link: <a href="#hilfe">Hilfe</a> })).toThrow(
      '{link}',
    );
  });
});
