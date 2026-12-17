import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';

describe('App smoke', () => {
  it('renders the main newtab landmark and disables native context menu on non-editable UI', async () => {
    render(<App />);
    const main = await waitFor(() => screen.getByRole('main'));
    expect(main).toBeInTheDocument();

    const footerEl = main.querySelector('.cz-bottom-left') ?? main;
    const prevented = !fireEvent.contextMenu(footerEl, { button: 2 });
    expect(prevented).toBe(true);

    const searchInput = screen.getByRole('searchbox');
    const inputEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    searchInput.dispatchEvent(inputEvent);
    expect(inputEvent.defaultPrevented).toBe(false);
  });
});
