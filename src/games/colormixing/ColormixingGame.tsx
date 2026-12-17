import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { IconArrowLeft, IconVolume } from '../../components/Icons';
import type { Locale } from '../../core/types';
import { createStorageAdapter } from '../../core/storage';
import { hexToRgb } from './colorSpace';
import { findClosestColorName } from './colorDictionary';
import { analyzeColorEducation } from './colorTheory';
import { CHALLENGES } from './challenges';
import type { ChallengeTier, ColorChallenge } from './challenges';
import { evaluateChallengeAttempt } from './challengeLogic';
import type { AttemptEvaluation } from './challengeLogic';
import {
  DEFAULT_COLORMIXING_STATE,
  INSPIRATION_PROMPTS,
  addSwatchToState,
  loadColormixingState,
  saveColormixingState,
} from './colormixingStore';
import type { ColormixingSaveState } from './colormixingStore';
import { MixingSlabCanvas } from './MixingSlabCanvas';
import type { SlabCommand } from './MixingSlabCanvas';
import type { PaintStats } from './paintSimTypes';
import {
  MAX_DABS,
  PIGMENT_ORDER,
  PIGMENTS,
  countDabsByPigment,
  mixPigments,
} from './pigmentEngine';
import type { PigmentDab, PigmentId, PigmentParts } from './pigmentEngine';
import { playDabSound, playMixCompleteSound, playSuccessSound } from './soundFx';
import { SwatchBookPanel } from './SwatchBookPanel';
import { ChallengePanel } from './ChallengePanel';
import './ColormixingGame.css';

export interface ColormixingGameProps {
  locale: Locale;
  onExit: () => void;
}

interface SlabSqueeze {
  id: string;
  hex: string;
  name: string;
  pigmentId?: PigmentId;
}

const EMPTY_PAINT_STATS: PaintStats = {
  hasPaint: false,
  coverage: 0,
  totalMass: 0,
  uniformity: 0,
  averageHex: null,
};

const STUDIO_MIX_THRESHOLD = 85;
const CHALLENGE_SUBMIT_THRESHOLD = 75;

function getChromeLocalArea() {
  try {
    return typeof chrome !== 'undefined' ? chrome.storage?.local : undefined;
  } catch {
    return undefined;
  }
}

function getDabDropPosition(index: number): { nx: number; ny: number } {
  const ringRadius = 0.11 + (index % 2) * 0.045;
  const angle = index * 2.25;
  return {
    nx: Math.max(0.32, Math.min(0.68, 0.5 + Math.cos(angle) * ringRadius)),
    ny: Math.max(0.4, Math.min(0.6, 0.5 + Math.sin(angle) * (ringRadius * 0.68))),
  };
}

export function ColormixingGame({ locale, onExit }: ColormixingGameProps) {
  const storage = useMemo(() => createStorageAdapter(getChromeLocalArea()), []);
  const seqRef = useRef(0);
  const squeezeCounterRef = useRef(0);
  const squeezesCountRef = useRef(0);
  const wasMixedRef = useRef(false);

  const [saveState, setSaveState] = useState<ColormixingSaveState>(DEFAULT_COLORMIXING_STATE);
  const [hydrated, setHydrated] = useState(false);

  const [mode, setMode] = useState<'studio' | 'challenge'>('studio');
  const [squeezes, setSqueezes] = useState<SlabSqueeze[]>([]);
  const [commands, setCommands] = useState<SlabCommand[]>([]);
  const [paintStats, setPaintStats] = useState<PaintStats>(EMPTY_PAINT_STATS);
  const [tossedSinceWipe, setTossedSinceWipe] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [hasMixedBlend, setHasMixedBlend] = useState(false);

  const [tier, setTier] = useState<ChallengeTier>('explorer');
  const [challengeId, setChallengeId] = useState<string>(CHALLENGES[0].id);
  const [lastResult, setLastResult] = useState<AttemptEvaluation | null>(null);
  const [roundPassed, setRoundPassed] = useState(false);

  useEffect(() => {
    let active = true;
    void loadColormixingState(storage).then((loaded) => {
      if (!active) return;
      setSaveState(loaded);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, [storage]);

  useEffect(() => {
    if (!hydrated) return;
    void saveColormixingState(storage, saveState);
  }, [hydrated, saveState, storage]);

  const pigmentDabs: PigmentDab[] = useMemo(
    () =>
      squeezes
        .filter((s): s is SlabSqueeze & { pigmentId: PigmentId } => Boolean(s.pigmentId))
        .map((s) => ({ id: s.id, pigmentId: s.pigmentId, x: 0.5, y: 0.5 })),
    [squeezes],
  );

  const tubeParts = useMemo(() => countDabsByPigment(pigmentDabs), [pigmentDabs]);
  const recipeMix = useMemo(() => mixPigments(tubeParts), [tubeParts]);

  const mutedRef = useRef(saveState.muted);
  const squeezesRef = useRef(squeezes);

  useEffect(() => {
    mutedRef.current = saveState.muted;
  }, [saveState.muted]);

  useEffect(() => {
    squeezesCountRef.current = squeezes.length;
    squeezesRef.current = squeezes;
  }, [squeezes]);

  const isStudioMixed =
    squeezes.length >= 2 &&
    paintStats.hasPaint &&
    paintStats.uniformity >= STUDIO_MIX_THRESHOLD &&
    Boolean(paintStats.averageHex);

  const revealedHex = isStudioMixed ? paintStats.averageHex : null;
  const closestNamedColor = useMemo(
    () => (revealedHex ? findClosestColorName(revealedHex, locale) : null),
    [revealedHex, locale],
  );

  const colorEducation = useMemo(() => {
    if (!revealedHex) return null;
    const rgb = hexToRgb(revealedHex);
    const hasCustomBase = squeezes.some((s) => !s.pigmentId);
    const ratios = hasCustomBase ? [] : recipeMix?.ratios ?? [];
    const distinctPigmentCount = ratios.length;
    const resolvedRatios =
      distinctPigmentCount === 1 && (hasMixedBlend || tossedSinceWipe)
        ? []
        : ratios;
    return analyzeColorEducation(
      {
        hex: revealedHex,
        rgb,
        linearRgb: recipeMix?.linearRgb ?? [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255],
        ratios: resolvedRatios,
        totalParts: recipeMix?.totalParts ?? squeezes.length,
      },
      locale,
    );
  }, [revealedHex, recipeMix, squeezes, hasMixedBlend, tossedSinceWipe, locale]);

  const tierChallenges = useMemo(
    () => CHALLENGES.filter((ch) => ch.tier === tier),
    [tier],
  );

  const activeChallenge: ColorChallenge = useMemo(
    () => tierChallenges.find((ch) => ch.id === challengeId) ?? tierChallenges[0] ?? CHALLENGES[0],
    [tierChallenges, challengeId],
  );

  const handleStatsChange = useCallback((nextStats: PaintStats) => {
    setPaintStats(nextStats);
    const hasVariety = new Set(squeezesRef.current.map((s) => s.pigmentId ?? s.hex)).size >= 2;
    const nextMixed =
      squeezesCountRef.current >= 2 &&
      nextStats.hasPaint &&
      nextStats.uniformity >= STUDIO_MIX_THRESHOLD &&
      Boolean(nextStats.averageHex);
    if (nextMixed) {
      setHasMixedBlend(hasVariety || squeezesCountRef.current >= 2);
    }
    if (nextMixed && !wasMixedRef.current) {
      wasMixedRef.current = true;
      playMixCompleteSound(mutedRef.current);
    } else if (!nextStats.hasPaint) {
      wasMixedRef.current = false;
      setHasMixedBlend(false);
    }
  }, []);

  const resetSlab = useCallback(() => {
    squeezesCountRef.current = 0;
    squeezesRef.current = [];
    setSqueezes([]);
    setPaintStats(EMPTY_PAINT_STATS);
    setTossedSinceWipe(false);
    setHasMixedBlend(false);
    setLastResult(null);
    wasMixedRef.current = false;
    setStatusNotice(null);
    setCommands([{ seq: ++seqRef.current, kind: 'clear' }]);
  }, []);

  const handleAddPigment = (pigmentId: PigmentId) => {
    const currentCount = squeezesCountRef.current;
    if (currentCount >= MAX_DABS) {
      setStatusNotice(
        locale === 'id'
          ? 'Palet penuh (maks 12 tetes). Gunakan Buang Setengah atau Bersihkan Palet.'
          : 'Slab full (max 12 dabs). Use Toss Half or Wipe Slab.',
      );
      return;
    }

    const pos = getDabDropPosition(currentCount);
    const pigment = PIGMENTS[pigmentId];
    playDabSound(mutedRef.current);
    wasMixedRef.current = false;
    squeezesCountRef.current = currentCount + 1;

    setSqueezes((prev) => {
      const next = [
        ...prev,
        {
          id: `sq-${++squeezeCounterRef.current}`,
          hex: pigment.hex,
          name: pigment.name[locale],
          pigmentId,
        },
      ];
      squeezesCountRef.current = next.length;
      squeezesRef.current = next;
      return next;
    });
    setLastResult(null);
    setStatusNotice(null);
    setCommands((prev) => [
      ...prev,
      {
        seq: ++seqRef.current,
        kind: 'splat',
        hex: pigment.hex,
        spectral: pigment.spectral,
        nx: pos.nx,
        ny: pos.ny,
        radius: 0.125,
      },
    ]);
  };

  const handleUseSwatchAsPaint = (hex: string, name: string) => {
    const currentCount = squeezesCountRef.current;
    if (currentCount >= MAX_DABS) {
      setStatusNotice(
        locale === 'id'
          ? 'Palet penuh (maks 12 tetes). Bersihkan Palet terlebih dahulu.'
          : 'Slab full (max 12 dabs). Wipe the slab first.',
      );
      return;
    }

    const pos = getDabDropPosition(currentCount);
    playDabSound(mutedRef.current);
    wasMixedRef.current = false;
    squeezesCountRef.current = currentCount + 1;
    setSqueezes((prev) => {
      const next = [
        ...prev,
        {
          id: `sq-${++squeezeCounterRef.current}`,
          hex,
          name,
        },
      ];
      squeezesCountRef.current = next.length;
      squeezesRef.current = next;
      return next;
    });
    setLastResult(null);
    setStatusNotice(
      locale === 'id'
        ? `"${name}" diteteskan ke palet. Seret pisau untuk mencampur!`
        : `Squeezed "${name}" onto slab. Drag knife to blend!`,
    );
    setCommands((prev) => [
      ...prev,
      {
        seq: ++seqRef.current,
        kind: 'splat',
        hex,
        nx: pos.nx,
        ny: pos.ny,
        radius: 0.125,
      },
    ]);
  };

  const handleTossHalf = () => {
    if (!paintStats.hasPaint) return;
    setTossedSinceWipe(true);
    setLastResult(null);
    wasMixedRef.current = false;
    setSqueezes((prev) => {
      const next =
        prev.length <= 1 ? prev : prev.slice(-Math.max(1, Math.floor(prev.length / 2)));
      squeezesCountRef.current = next.length;
      squeezesRef.current = next;
      return next;
    });
    setStatusNotice(
      locale === 'id'
        ? 'Setengah cat dibersihkan. Tambahkan pigmen lagi lalu aduk!'
        : 'Half of the paint cleared! Add more pigment and keep blending.',
    );
    setCommands((prev) => [...prev, { seq: ++seqRef.current, kind: 'tossHalf' }]);
  };

  const handleLoadRecipe = (recipe: PigmentParts) => {
    const nextSqueezes: SlabSqueeze[] = [];
    const nextCmds: SlabCommand[] = [{ seq: ++seqRef.current, kind: 'clear' }];

    for (const [id, count] of Object.entries(recipe)) {
      const pigmentId = id as PigmentId;
      const pigment = PIGMENTS[pigmentId];
      if (!pigment || typeof count !== 'number' || count <= 0) continue;

      const wholeParts = Math.min(MAX_DABS - nextSqueezes.length, Math.round(count));
      for (let i = 0; i < wholeParts; i++) {
        const pos = getDabDropPosition(nextSqueezes.length);
        nextSqueezes.push({
          id: `sq-${++squeezeCounterRef.current}`,
          hex: pigment.hex,
          name: pigment.name[locale],
          pigmentId,
        });
        nextCmds.push({
          seq: ++seqRef.current,
          kind: 'splat',
          hex: pigment.hex,
          spectral: pigment.spectral,
          nx: pos.nx,
          ny: pos.ny,
          radius: 0.125,
        });
      }
    }

    playDabSound(mutedRef.current);
    wasMixedRef.current = false;
    setPaintStats(EMPTY_PAINT_STATS);
    setTossedSinceWipe(false);
    setLastResult(null);
    squeezesCountRef.current = nextSqueezes.length;
    squeezesRef.current = nextSqueezes;
    setSqueezes(nextSqueezes);
    setCommands(nextCmds);
    setStatusNotice(
      locale === 'id'
        ? 'Resep diteteskan! Seret pisau palet untuk melihat warna hasilnya.'
        : 'Recipe squeezed onto slab! Drag the palette knife to mix.',
    );
  };

  const handleSaveToSwatchBook = () => {
    if (!revealedHex || !closestNamedColor) return;
    const recipe = Object.keys(tubeParts).length > 0 ? tubeParts : { white: 1 };
    const res = addSwatchToState(saveState, {
      hex: revealedHex,
      name: closestNamedColor.name,
      recipe,
      palette: 'Studio',
      favorite: false,
    });
    setSaveState(res.state);
    setStatusNotice(
      res.added
        ? locale === 'id'
          ? `Disimpan ke Buku Swatch: ${closestNamedColor.name}`
          : `Saved to Swatch Book: ${closestNamedColor.name}`
        : locale === 'id'
          ? 'Warna & resep ini sudah ada di Buku Swatch.'
          : 'This color and recipe is already in your Swatch Book.',
    );
  };

  const handleToggleFavorite = (id: string) => {
    setSaveState((prev) => ({
      ...prev,
      swatches: prev.swatches.map((s) => (s.id === id ? { ...s, favorite: !s.favorite } : s)),
    }));
  };

  const handleDeleteSwatch = (id: string) => {
    setSaveState((prev) => ({
      ...prev,
      swatches: prev.swatches.filter((s) => s.id !== id),
    }));
  };

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(hex).catch(() => {});
    }
    setStatusNotice(locale === 'id' ? `HEX disalin: ${hex}` : `Copied ${hex}`);
  };

  const handleSwitchMode = (nextMode: 'studio' | 'challenge') => {
    if (nextMode === mode) return;
    setMode(nextMode);
    resetSlab();
    setRoundPassed(false);
  };

  const handleChangeTier = (nextTier: ChallengeTier) => {
    setTier(nextTier);
    const first = CHALLENGES.find((c) => c.tier === nextTier) ?? CHALLENGES[0];
    setChallengeId(first.id);
    setRoundPassed(false);
    resetSlab();
  };

  const handleSelectChallenge = (challenge: ColorChallenge) => {
    setChallengeId(challenge.id);
    setRoundPassed(false);
    resetSlab();
  };

  const handleCheckMix = () => {
    if (!paintStats.hasPaint || paintStats.uniformity < CHALLENGE_SUBMIT_THRESHOLD || !paintStats.averageHex) {
      return;
    }

    const alreadyPassed =
      roundPassed || Boolean(saveState.challengeStats.starsByChallenge[activeChallenge.id]);

    const evaluation = evaluateChallengeAttempt(
      activeChallenge,
      paintStats.averageHex,
      saveState.challengeStats,
      alreadyPassed,
      locale,
    );

    setLastResult(evaluation);
    setSaveState((prev) => ({
      ...prev,
      challengeStats: evaluation.nextStats,
    }));

    if (evaluation.passed) {
      setRoundPassed(true);
      playSuccessSound(saveState.muted);
    }
  };

  const handleNextChallenge = () => {
    const idx = tierChallenges.findIndex((c) => c.id === activeChallenge.id);
    const next = tierChallenges[(idx + 1) % tierChallenges.length] ?? CHALLENGES[0];
    setChallengeId(next.id);
    setRoundPassed(false);
    resetSlab();
  };

  const handleStartRefine = () => {
    setLastResult(null);
    setStatusNotice(
      locale === 'id'
        ? 'Tambahkan tetesan pigmen atau Buang Setengah lalu aduk lagi untuk mendekati 3★!'
        : 'Add more dabs or Toss Half, then drag to refine toward 3★!',
    );
  };

  return (
    <div className="cz-cm-root" aria-label={locale === 'id' ? 'Studio Pencampur Warna' : 'Color Mixing Studio'}>
      <header className="cz-cm-header">
        <div className="cz-cm-brand">
          <button
            type="button"
            className="cz-cm-back-btn"
            onClick={onExit}
            aria-label={locale === 'id' ? 'Kembali ke New Tab' : 'Back to New Tab'}
          >
            <IconArrowLeft size={15} className="cz-arrow-slide-left" />
            <span>{locale === 'id' ? 'Kembali' : 'Back'}</span>
          </button>
          <div>
            <h1 className="cz-cm-title">Colormixing Studio</h1>
            <p className="cz-cm-subtitle">
              {locale === 'id'
                ? 'Teteskan pigmen dan seret pisau palet di atas kanvas'
                : 'Squeeze real pigments & drag the palette knife across the slab'}
            </p>
          </div>
        </div>

        <div className="cz-cm-controls">
          <div className="cz-cm-mode-tabs" role="group" aria-label={locale === 'id' ? 'Mode Permainan' : 'Game Mode'}>
            <button
              type="button"
              aria-pressed={mode === 'studio'}
              className={`cz-cm-tab ${mode === 'studio' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('studio')}
            >
              {locale === 'id' ? 'Studio Bebas' : 'Free Studio'}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'challenge'}
              className={`cz-cm-tab ${mode === 'challenge' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('challenge')}
            >
              {locale === 'id' ? 'Tantangan Warna' : 'Color Challenge'}
            </button>
          </div>

          <button
            type="button"
            className="cz-cm-mute-btn"
            aria-label={
              saveState.muted
                ? locale === 'id'
                  ? 'Nyalakan suara'
                  : 'Unmute audio'
                : locale === 'id'
                  ? 'Bisukan suara'
                  : 'Mute audio'
            }
            onClick={() => setSaveState((prev) => ({ ...prev, muted: !prev.muted }))}
          >
            <IconVolume muted={saveState.muted} size={16} />
          </button>
        </div>
      </header>

      {statusNotice && (
        <div className="cz-cm-notice" role="status" aria-live="polite">
          {statusNotice}
        </div>
      )}

      <div className="cz-cm-workspace">
        <aside className="cz-cm-panel cz-cm-tubes-panel" aria-label={locale === 'id' ? 'Tube Cat' : 'Pigment Tubes'}>
          <div className="cz-cm-panel-head">
            <h3>{locale === 'id' ? 'Tube Pigmen' : 'Pigment Tubes'}</h3>
            <span className="cz-cm-cap-hint">{locale === 'id' ? `Maks ${MAX_DABS}` : `Max ${MAX_DABS}`}</span>
          </div>

          <div className="cz-tube-grid">
            {PIGMENT_ORDER.map((id) => {
              const p = PIGMENTS[id];
              return (
                <button
                  key={p.id}
                  type="button"
                  className="cz-tube-btn"
                  disabled={squeezes.length >= MAX_DABS}
                  onClick={() => handleAddPigment(p.id)}
                >
                  <span className="cz-tube-cap" style={{ backgroundColor: p.hex }} aria-hidden="true" />
                  <span className="cz-tube-name">{p.name[locale]}</span>
                </button>
              );
            })}
          </div>

          {mode === 'studio' && (
            <div className="cz-inspiration-box">
              <h4>{locale === 'id' ? 'Inspirasi Campuran' : 'Starter Prompts'}</h4>
              <div className="cz-inspiration-chips">
                {INSPIRATION_PROMPTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="cz-inspiration-chip"
                    onClick={() => handleLoadRecipe(item.recipe)}
                  >
                    {item.label[locale]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <section className="cz-cm-slab-col" aria-label={locale === 'id' ? 'Area Palet' : 'Mixing Slab Workspace'}>
          <MixingSlabCanvas
            dabCount={squeezes.length}
            commands={commands}
            locale={locale}
            onStatsChange={handleStatsChange}
            onTossHalf={handleTossHalf}
            onWipe={resetSlab}
          />
        </section>

        <aside className="cz-cm-panel cz-cm-insights-panel">
          {mode === 'studio' ? (
            <div className="cz-discovery-card">
              <h3>{locale === 'id' ? 'Penemuan Warna' : 'Color Discovery'}</h3>

              {!isStudioMixed || !revealedHex || !closestNamedColor ? (
                <div className="cz-discovery-pending">
                  <p>
                    {paintStats.hasPaint
                      ? locale === 'id'
                        ? `Terus seret pisau palet hingga kehalusan minimal ${STUDIO_MIX_THRESHOLD}% (${paintStats.uniformity}%).`
                        : `Keep dragging the palette knife across the paint until smoothness reaches ${STUDIO_MIX_THRESHOLD}% (currently ${paintStats.uniformity}%).`
                      : locale === 'id'
                        ? 'Teteskan 2 pigmen atau lebih lalu seret pisau palet untuk menemukan nama & kode warnanya!'
                        : 'Squeeze 2 or more pigments and drag the palette knife to reveal your custom color name & HEX!'}
                  </p>
                </div>
              ) : (
                <div className="cz-discovery-revealed">
                  <div className="cz-discovery-swatch-row">
                    <div
                      className="cz-discovery-swatch"
                      style={{ backgroundColor: revealedHex }}
                      aria-hidden="true"
                    />
                    <div>
                      <strong className="cz-discovery-name">{closestNamedColor.name}</strong>
                      <div className="cz-discovery-hex-row">
                        <code data-testid="discovery-hex">{revealedHex}</code>
                        <button
                          type="button"
                          className="cz-copy-inline-btn"
                          onClick={() => handleCopyHex(revealedHex)}
                        >
                          {locale === 'id' ? 'Salin' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {!tossedSinceWipe && recipeMix && recipeMix.ratios.length > 0 && (
                    <div className="cz-ratio-pills" aria-label={locale === 'id' ? 'Komposisi pigmen' : 'Pigment ratios'}>
                      {recipeMix.ratios.map((r) => (
                        <span key={r.pigmentId} className="cz-ratio-pill">
                          <i style={{ backgroundColor: PIGMENTS[r.pigmentId].hex }} aria-hidden="true" />
                          {PIGMENTS[r.pigmentId].name[locale]} {r.percent}%
                        </span>
                      ))}
                    </div>
                  )}

                  {colorEducation && (
                    <div className="cz-education-note">
                      <span className="cz-education-badge">{colorEducation.roleLabel}</span>
                      <p>{colorEducation.lesson}</p>
                    </div>
                  )}

                  <button
                    type="button"
                    className="cz-save-swatch-btn"
                    onClick={handleSaveToSwatchBook}
                  >
                    {locale === 'id' ? 'Simpan ke Buku Swatch' : 'Save to Swatch Book'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <ChallengePanel
              locale={locale}
              tier={tier}
              challenge={activeChallenge}
              stats={saveState.challengeStats}
              canSubmit={
                paintStats.hasPaint &&
                paintStats.uniformity >= CHALLENGE_SUBMIT_THRESHOLD &&
                Boolean(paintStats.averageHex)
              }
              lastResult={lastResult}
              onChangeTier={handleChangeTier}
              onSelectChallenge={handleSelectChallenge}
              onCheckMix={handleCheckMix}
              onNextChallenge={handleNextChallenge}
              onStartRefine={handleStartRefine}
            />
          )}
        </aside>
      </div>

      {mode === 'studio' && (
        <SwatchBookPanel
          locale={locale}
          swatches={saveState.swatches}
          palettes={saveState.palettes}
          onLoadRecipe={handleLoadRecipe}
          onUseAsPaint={handleUseSwatchAsPaint}
          onToggleFavorite={handleToggleFavorite}
          onDeleteSwatch={handleDeleteSwatch}
          onCopyHex={handleCopyHex}
        />
      )}
    </div>
  );
}

export default ColormixingGame;
