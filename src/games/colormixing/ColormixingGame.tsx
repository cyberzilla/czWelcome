import type { GameProps } from '../types';

export function ColormixingGame({ locale, onExit }: GameProps) {
  return (
    <section className="cz-game-placeholder">
      <h2>Colormixing Studio Loading Ready ({locale})</h2>
      <button type="button" onClick={onExit}>
        Back
      </button>
    </section>
  );
}

export default ColormixingGame;
