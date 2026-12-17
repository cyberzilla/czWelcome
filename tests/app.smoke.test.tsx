import { render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';

describe('App smoke', () => {
  it('renders the main newtab landmark and disables native context menu on non-editable UI', async () => {
    render(<App />);
    const main = await waitFor(() => screen.getByRole('main'));
    expect(main).toBeInTheDocument();

    const bodyEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    const footerEl = main.querySelector('.cz-bottom-left') ?? main;
    footerEl.dispatchEvent(bodyEvent);
    expect(bodyEvent.defaultPrevented).toBe(true);

    const searchInput = screen.getByRole('searchbox');
    const inputEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    searchInput.dispatchEvent(inputEvent);
    expect(inputEvent.defaultPrevented).toBe(false);
  });
});
