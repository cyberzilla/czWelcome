import { useEffect, useMemo, useRef, useState } from 'react';
import { makeUniqueId } from '../../core/id';
import { createStorageAdapter } from '../../core/storage';
import type { GameProps } from '../types';
import { ChallengePanel } from './ChallengePanel';
import { MixingSlabCanvas } from './MixingSlabCanvas';
import { SwatchBookPanel } from './SwatchBookPanel';
import { evaluateChallengeAttempt } from './challengeLogic';
import type { AttemptEvaluation } from './challengeLogic';
import { CHALLENGES } from './challenges';
import type { ChallengeTier, ColorChallenge } from './challenges';
import { findClosestColorName } from './colorDictionary';
import { rgbToHsl } from './colorSpace';
import { analyzeColorEducation } from './colorTheory';
import {
  DEFAULT_COLORMIXING_STATE,
  INSPIRATION_PROMPTS,
  addSwatchToState,
  loadColormixingState,
  saveColormixingState,
} from './colormixingStore';
import type { ColormixingSaveState } from './colormixingStore';
import {
  MAX_DABS,
  PIGMENTS,
  PIGMENT_ORDER,
  countDabsByPigment,
  mixPigments,
} from './pigmentEngine';
import type { PigmentDab, PigmentId, PigmentParts } from './pigmentEngine';
import { playDabSound, playMixCompleteSound, playSuccessSound } from './soundFx';
import './ColormixingGame.css';

function createDabsFromRecipe(recipe: PigmentParts): PigmentDab[] {
  const created: PigmentDab[] = [];
  for (const [id, rawCount] of Object.entries(recipe)) {
    const count = Math.max(0, Math.floor(rawCount ?? 0));
    for (let i = 0; i < count && created.length < MAX_DABS; i++) {
      const idx = created.length;
      const angle = idx * 1.15;
      const radius = 0.14 + (idx % 3) * 0.05;
      created.push({
        id: makeUniqueId('dab'),
        pigmentId: id as PigmentId,
        x: Math.max(0.24, Math.min(0.76, 0.5 + Math.cos(angle) * radius)),
        y: Math.max(0.24, Math.min(0.76, 0.5 + Math.sin(angle) * radius)),
      });
    }
  }
  return created;
}

export function ColormixingGame({ locale, onExit, storage }: GameProps) {
  const resolvedStorage = useMemo(() => storage ?? createStorageAdapter(), [storage]);
  const [saveState, setSaveState] = useState<ColormixingSaveState>(DEFAULT_COLORMIXING_STATE);
  const mutatedRef = useRef(false);

  const [mode, setMode] = useState<'studio' | 'challenge'>('studio');
  const [dabs, setDabs] = useState<PigmentDab[]>([]);
  const [baseMixHex, setBaseMixHex] = useState<string | null>(null);
  const [mixProgress, setMixProgress] = useState(0);
  const mixProgressRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [tier, setTier] = useState<ChallengeTier>('explorer');
  const [activeChallenge, setActiveChallenge] = useState<ColorChallenge>(CHALLENGES[0]);
  const [lastResult, setLastResult] = useState<AttemptEvaluation | null>(null);
  const [roundPassed, setRoundPassed] = useState(false);

  useEffect(() => {
    let active = true;
    mutatedRef.current = false;
    loadColormixingState(resolvedStorage).then((loaded) => {
      if (!active || mutatedRef.current) return;
      setSaveState(loaded);
    });
    return () => {
      active = false;
    };
  }, [resolvedStorage]);

  const updateSaveState = (updater: (prev: ColormixingSaveState) => ColormixingSaveState) => {
    mutatedRef.current = true;
    setSaveState((prev) => {
      const next = updater(prev);
      void saveColormixingState(resolvedStorage, next);
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const syncMixProgress = (next: number) => {
    const clamped = Math.max(0, Math.min(100, next));
    mixProgressRef.current = clamped;
    setMixProgress(clamped);
  };

  const parts = useMemo(() => countDabsByPigment(dabs), [dabs]);
  const targetMix = useMemo(() => mixPigments(parts), [parts]);
  const isMixComplete = targetMix !== null && mixProgress >= 100;

  const closestColor = useMemo(() => {
    if (!isMixComplete || !targetMix) return null;
    return findClosestColorName(targetMix.hex, locale);
  }, [isMixComplete, targetMix, locale]);

  const education = useMemo(() => {
    if (!isMixComplete || !targetMix) return null;
    return analyzeColorEducation(targetMix, locale);
  }, [isMixComplete, targetMix, locale]);

  const handleWipe = () => {
    setDabs([]);
    setBaseMixHex(null);
    syncMixProgress(0);
    setSaveNotice(null);
    setLastResult(null);
  };

  const handleAddDab = (pigmentId: PigmentId) => {
    if (dabs.length >= MAX_DABS) return;

    // Preserve previous mixed color as base puddle if iteratively adjusting an already-mixed puddle
    if (mixProgressRef.current >= 100 && targetMix) {
      setBaseMixHex(targetMix.hex);
      syncMixProgress(35);
    } else if (mixProgressRef.current > 0) {
      syncMixProgress(Math.max(20, mixProgressRef.current - 25));
    }

    const idx = dabs.length;
    const angle = idx * 1.15;
    const radius = 0.14 + (idx % 3) * 0.05;

    setDabs((prev) => [
      ...prev,
      {
        id: makeUniqueId('dab'),
        pigmentId,
        x: Math.max(0.24, Math.min(0.76, 0.5 + Math.cos(angle) * radius)),
        y: Math.max(0.24, Math.min(0.76, 0.5 + Math.sin(angle) * radius)),
      },
    ]);
    setLastResult(null);
    setSaveNotice(null);
    playDabSound(saveState.muted);
  };

  const handleProgressDelta = (delta: number) => {
    if (!targetMix) return;
    const prev = mixProgressRef.current;
    if (prev >= 100) return;
    const next = Math.min(100, prev + delta);
    syncMixProgress(next);
    if (prev < 100 && next >= 100) {
      setBaseMixHex(targetMix.hex);
      playMixCompleteSound(saveState.muted);
    }
  };

  const handleQuickMix = () => {
    if (!targetMix) return;
    const prev = mixProgressRef.current;
    syncMixProgress(100);
    setBaseMixHex(targetMix.hex);
    if (prev < 100) {
      playMixCompleteSound(saveState.muted);
    }
  };

  const handleCopyHex = async (hex: string) => {
    try {
      await navigator.clipboard?.writeText(hex);
    } catch {
      // Clipboard may be unavailable in restricted or headless contexts
    }
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedNotice(hex);
    copyTimerRef.current = window.setTimeout(() => setCopiedNotice(null), 1600);
  };

  const handleSaveSwatch = () => {
    if (!isMixComplete || !targetMix || !closestColor) return;
    const palette =
      education?.temperature === 'cool'
        ? 'Nature'
        : education?.roleKind === 'tint'
          ? 'Pastels'
          : 'Studio';
    const result = addSwatchToState(saveState, {
      hex: targetMix.hex,
      name: closestColor.name,
      recipe: parts,
      palette,
      favorite: false,
    });
    if (result.added) {
      updateSaveState(() => result.state);
      setSaveNotice(locale === 'id' ? 'Disimpan ke Buku Warna!' : 'Saved to Swatch Book!');
      playSuccessSound(saveState.muted);
    } else {
      setSaveNotice(locale === 'id' ? 'Warna & resep ini sudah tersimpan.' : 'Already in your Swatch Book.');
    }
  };

  const handleLoadRecipe = (recipe: PigmentParts) => {
    setMode('studio');
    setDabs(createDabsFromRecipe(recipe));
    setBaseMixHex(null);
    syncMixProgress(0);
    setLastResult(null);
    setSaveNotice(null);
  };

  const selectChallenge = (ch: ColorChallenge) => {
    setActiveChallenge(ch);
    setLastResult(null);
    setRoundPassed(false);
    handleWipe();
  };

  const handleChangeTier = (nextTier: ChallengeTier) => {
    setTier(nextTier);
    const firstInTier = CHALLENGES.find((c) => c.tier === nextTier) ?? CHALLENGES[0];
    selectChallenge(firstInTier);
  };

  const handleCheckMix = () => {
    if (!isMixComplete || !targetMix) return;
    const alreadyCleared =
      roundPassed || Boolean(saveState.challengeStats.starsByChallenge[activeChallenge.id]);
    const evalRes = evaluateChallengeAttempt(
      activeChallenge,
      targetMix.hex,
      saveState.challengeStats,
      alreadyCleared,
      locale,
    );
    setLastResult(evalRes);
    if (evalRes.passed) {
      setRoundPassed(true);
      playSuccessSound(saveState.muted);
    }
    updateSaveState((prev) => ({
      ...prev,
      challengeStats: evalRes.nextStats,
    }));
  };

  const handleNextChallenge = () => {
    const tierList = CHALLENGES.filter((c) => c.tier === tier);
    const idx = tierList.findIndex((c) => c.id === activeChallenge.id);
    const next = tierList[(idx + 1) % tierList.length] ?? CHALLENGES[0];
    selectChallenge(next);
  };

  return (
    <div className="cz-cm-shell">
      <header className="cz-cm-header">
        <div className="cz-cm-title-group">
          <button type="button" className="cz-btn-ghost" onClick={onExit}>
            ← {locale === 'id' ? 'Kembali' : 'Back to Hub'}
          </button>
          <h1>{locale === 'id' ? 'Lab Campur Warna' : 'Colormixing Lab'}</h1>
        </div>

        <div className="cz-cm-mode-tabs" role="tablist">
          <button
            type="button"
            className={mode === 'studio' ? 'is-active' : ''}
            onClick={() => {
              setMode('studio');
              setLastResult(null);
            }}
          >
            {locale === 'id' ? 'Studio Bebas' : 'Free Studio'}
          </button>
          <button
            type="button"
            className={mode === 'challenge' ? 'is-active' : ''}
            onClick={() => {
              setMode('challenge');
              handleWipe();
            }}
          >
            {locale === 'id' ? 'Tantangan Warna' : 'Color Challenge'}
          </button>
        </div>

        <div className="cz-cm-header-actions">
          <button
            type="button"
            className="cz-btn-secondary"
            onClick={() =>
              updateSaveState((prev) => ({ ...prev, muted: !prev.muted }))
            }
          >
            {saveState.muted
              ? locale === 'id'
                ? '🔇 Suara Mati'
                : '🔇 Muted'
              : locale === 'id'
                ? '🔊 Suara Nyala'
                : '🔊 Sound On'}
          </button>
        </div>
      </header>

      <div className="cz-cm-workspace">
        <aside className="cz-cm-panel">
          <h2>{locale === 'id' ? 'Tube Cat Pigmen' : 'Paint Tubes'}</h2>
          <div className="cz-tube-rack">
            {PIGMENT_ORDER.map((id) => {
              const pigment = PIGMENTS[id];
              const count = parts[id] ?? 0;
              return (
                <button
                  key={id}
                  type="button"
                  className="cz-tube-btn"
                  disabled={dabs.length >= MAX_DABS}
                  onClick={() => handleAddDab(id)}
                >
                  <span
                    className="cz-tube-dot"
                    style={{ backgroundColor: pigment.hex }}
                    aria-hidden="true"
                  />
                  <span className="cz-tube-name">{pigment.name[locale]}</span>
                  {count > 0 && <span className="cz-tube-count">{count}×</span>}
                </button>
              );
            })}
          </div>

          {mode === 'studio' && (
            <>
              <h3>{locale === 'id' ? 'Inspirasi Cepat' : 'Try a Recipe'}</h3>
              <div className="cz-prompts-row">
                {INSPIRATION_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    className="cz-chip-toggle"
                    onClick={() => handleLoadRecipe(prompt.recipe)}
                  >
                    {prompt.label[locale]}
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>

        <section className="cz-cm-panel">
          <MixingSlabCanvas
            dabs={dabs}
            baseMixHex={baseMixHex}
            targetMix={targetMix}
            mixProgress={mixProgress}
            isStirringMode={dabs.length > 0 && mixProgress < 100}
            locale={locale}
            onProgressDelta={handleProgressDelta}
            onQuickMix={handleQuickMix}
            onWipe={handleWipe}
          />
        </section>

        <aside className="cz-cm-panel">
          {mode === 'challenge' ? (
            <ChallengePanel
              locale={locale}
              tier={tier}
              challenge={activeChallenge}
              stats={saveState.challengeStats}
              canSubmit={isMixComplete}
              lastResult={lastResult}
              onChangeTier={handleChangeTier}
              onSelectChallenge={selectChallenge}
              onCheckMix={handleCheckMix}
              onNextChallenge={handleNextChallenge}
              onStartRefine={() => setLastResult(null)}
            />
          ) : (
            <div className="cz-discovery-card">
              <h2>{locale === 'id' ? 'Hasil Warna' : 'Color Discovery'}</h2>
              {isMixComplete && targetMix && closestColor && education ? (
                <>
                  <div
                    className="cz-discovery-swatch"
                    style={{ backgroundColor: targetMix.hex }}
                  >
                    <button
                      type="button"
                      className="cz-hex-btn"
                      data-testid="discovery-hex"
                      onClick={() => handleCopyHex(targetMix.hex)}
                    >
                      {copiedNotice === targetMix.hex
                        ? locale === 'id'
                          ? 'Tersalin!'
                          : 'Copied!'
                        : targetMix.hex}
                    </button>
                  </div>
                  <div>
                    <h3>{closestColor.name}</h3>
                    <small>
                      RGB({targetMix.rgb.join(', ')}) · HSL({rgbToHsl(targetMix.rgb).h}°,{' '}
                      {rgbToHsl(targetMix.rgb).s}%, {rgbToHsl(targetMix.rgb).l}%)
                    </small>
                  </div>

                  <ul className="cz-recipe-list">
                    {targetMix.ratios.map((r) => (
                      <li key={r.pigmentId}>
                        <span>{PIGMENTS[r.pigmentId].name[locale]}</span>
                        <strong>{r.percent}% ({r.parts}×)</strong>
                      </li>
                    ))}
                  </ul>

                  <div className="cz-theory-box">
                    <strong>
                      {education.roleLabel} ·{' '}
                      {education.temperature === 'warm'
                        ? locale === 'id'
                          ? 'Hangat'
                          : 'Warm'
                        : education.temperature === 'cool'
                          ? locale === 'id'
                            ? 'Sejuk'
                            : 'Cool'
                          : locale === 'id'
                            ? 'Netral'
                            : 'Neutral'}
                    </strong>
                    <span>{education.lesson}</span>
                  </div>

                  <button
                    type="button"
                    className="cz-btn-primary"
                    onClick={handleSaveSwatch}
                  >
                    {locale === 'id' ? 'Simpan ke Buku Warna' : 'Save to Swatch Book'}
                  </button>
                  {saveNotice && <small>{saveNotice}</small>}
                </>
              ) : (
                <p className="cz-swatch-empty">
                  {locale === 'id'
                    ? 'Teteskan cat lalu aduk dengan pisau palet (atau klik Quick Mix) sampai 100% untuk melihat nama warna dan teorinya!'
                    : 'Squeeze paint drops onto the slab and stir to 100% (or click Quick Mix) to reveal its name, HEX, and color science!'}
                </p>
              )}
            </div>
          )}
        </aside>
      </div>

      <SwatchBookPanel
        locale={locale}
        swatches={saveState.swatches}
        palettes={saveState.palettes}
        onLoadRecipe={handleLoadRecipe}
        onToggleFavorite={(id) =>
          updateSaveState((prev) => ({
            ...prev,
            swatches: prev.swatches.map((s) =>
              s.id === id ? { ...s, favorite: !s.favorite } : s,
            ),
          }))
        }
        onDeleteSwatch={(id) =>
          updateSaveState((prev) => ({
            ...prev,
            swatches: prev.swatches.filter((s) => s.id !== id),
          }))
        }
        onCopyHex={handleCopyHex}
      />
    </div>
  );
}

export default ColormixingGame;
