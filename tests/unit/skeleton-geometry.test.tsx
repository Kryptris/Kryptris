// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SkeletonRows } from '../../src/renderer/components/ui';

afterEach(() => {
  cleanup();
  document.head.replaceChildren();
  vi.useRealTimers();
});

describe('Ladezeilen', () => {
  it('haben die Geometrie der Listenzeile und pulsieren nur auf Wunsch', () => {
    vi.useFakeTimers();
    const style = document.createElement('style');
    style.textContent = readFileSync('src/renderer/styles.css', 'utf8');
    document.head.append(style);
    const { rerender } = render(<SkeletonRows />);
    act(() => {
      vi.advanceTimersByTime(150);
    });

    const row = screen.getByRole('status').querySelector('.skeleton-row') as HTMLElement;
    expect(getComputedStyle(row).height).toBe('60px');
    expect(getComputedStyle(row.querySelector('.skeleton--square')!).width).toBe('32px');
    expect(getComputedStyle(row.querySelector('.skeleton--square')!).height).toBe('32px');
    const [long, short] = Array.from(row.querySelectorAll('.skeleton--line'));
    expect(getComputedStyle(long!).height).toBe('12px');
    expect(getComputedStyle(long!).width).toBe('60%');
    expect(getComputedStyle(short!).width).toBe('40%');
    expect(getComputedStyle(long!).animation).not.toContain('skeleton-pulse');

    rerender(<SkeletonRows pulse />);
    expect(getComputedStyle(long!).animation).toContain('skeleton-pulse');
  });
});
