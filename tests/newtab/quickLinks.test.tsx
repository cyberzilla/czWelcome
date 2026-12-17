import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  DEFAULT_QUICK_LINKS,
  getMonogram,
  isValidQuickLinks,
  normalizeLinkUrl,
  resolveFaviconUrl,
} from '../../src/newtab/quickLinks';
import { QuickLinksGrid } from '../../src/newtab/components/QuickLinksGrid';

describe('Quick Links', () => {
  it('uses GitHub instead of Khan Academy in DEFAULT_QUICK_LINKS', () => {
    expect(DEFAULT_QUICK_LINKS.some((link) => /khanacademy/i.test(link.url))).toBe(false);
    expect(DEFAULT_QUICK_LINKS).toContainEqual(
      expect.objectContaining({
        id: 'ql-github',
        title: 'GitHub',
        url: 'https://github.com/',
      }),
    );
  });

  it('normalizes bare domains and rejects unsafe URI schemes', () => {
    expect(normalizeLinkUrl('github.com')).toBe('https://github.com/');
    expect(normalizeLinkUrl('https://khanacademy.org/math')).toBe('https://khanacademy.org/math');
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkUrl('data:text/html,x')).toBeNull();
    expect(normalizeLinkUrl('   ')).toBeNull();
  });

  it('uses direct favicon.ico by default and DuckDuckGo proxy only when opted in', () => {
    expect(resolveFaviconUrl('https://khanacademy.org/math', false)).toBe(
      'https://khanacademy.org/favicon.ico',
    );
    expect(resolveFaviconUrl('https://khanacademy.org/math', true)).toBe(
      'https://icons.duckduckgo.com/ip3/khanacademy.org.ico',
    );
    expect(getMonogram('Khan Academy', 'https://khanacademy.org')).toBe('KA');
  });

  it('falls back to monogram badge when favicon image fails to load', () => {
    render(
      <QuickLinksGrid
        links={[DEFAULT_QUICK_LINKS[0]]}
        columns={4}
        faviconProxy={false}
        locale="en"
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={vi.fn()}
      />,
    );

    const img = screen.getByRole('img', { name: DEFAULT_QUICK_LINKS[0].title });
    fireEvent.error(img);
    expect(screen.queryByRole('img', { name: DEFAULT_QUICK_LINKS[0].title })).not.toBeInTheDocument();
    expect(screen.getByTestId(`monogram-${DEFAULT_QUICK_LINKS[0].id}`)).toBeInTheDocument();
  });

  it('validates modal form submissions and rejects javascript: URLs', () => {
    const onAdd = vi.fn();
    render(
      <QuickLinksGrid
        links={DEFAULT_QUICK_LINKS}
        columns={4}
        faviconProxy={false}
        locale="en"
        onAdd={onAdd}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /add link/i }));
    const titleInput = screen.getByLabelText(/title/i);
    const urlInput = screen.getByLabelText(/website url/i);

    fireEvent.change(titleInput, { target: { value: 'Evil' } });
    fireEvent.change(urlInput, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: 'Scratch' } });
    fireEvent.change(urlInput, { target: { value: 'scratch.mit.edu' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(onAdd).toHaveBeenCalledWith({
      title: 'Scratch',
      url: 'https://scratch.mit.edu/',
    });
  });

  it('validates accentColor/createdAt in isValidQuickLinks and closes QuickLinkModal on Escape', () => {
    expect(
      isValidQuickLinks([{ id: '1', title: 'X', url: 'https://x.com', accentColor: 'red' }]),
    ).toBe(false);

    render(
      <QuickLinksGrid
        links={DEFAULT_QUICK_LINKS}
        columns={4}
        faviconProxy={false}
        locale="en"
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReorder={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /add link/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
