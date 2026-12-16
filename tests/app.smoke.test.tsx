import { render, screen } from '@testing-library/react';
import { App } from '../src/App';

describe('App smoke', () => {
  it('renders the main newtab landmark', () => {
    render(<App />);
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
