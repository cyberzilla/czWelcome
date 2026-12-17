import { render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';

describe('App smoke', () => {
  it('renders the main newtab landmark', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('main')).toBeInTheDocument();
    });
  });
});
