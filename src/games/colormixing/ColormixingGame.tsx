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

const pickText = (locale: Locale, en: string, id: string, ar: string) =>
  locale === 'id' ? id : locale === 'ar' ? ar : en;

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
        pickText(
          locale,
          'Slab full (max 12 dabs). Use Toss Half or Wipe Slab.',
          'Palet penuh (maks 12 tetes). Gunakan Buang Setengah atau Bersihkan Palet.',
          'اللوحة ممتلئة (الحد الأقصى 12 قطرة). استخدم إزالة النصف أو مسح اللوحة.',
        ),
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
        pickText(
          locale,
          'Slab full (max 12 dabs). Wipe the slab first.',
          'Palet penuh (maks 12 tetes). Bersihkan Palet terlebih dahulu.',
          'اللوحة ممتلئة (الحد الأقصى 12 قطرة). امسح اللوحة أولًا.',
        ),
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
      pickText(
        locale,
        `Squeezed "${name}" onto slab. Drag knife to blend!`,
        `"${name}" diteteskan ke palet. Seret pisau untuk mencampur!`,
        `تمت إضافة "${name}" إلى اللوحة. اسحب السكين للمزج!`,
      ),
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
      pickText(
        locale,
        'Half of the paint cleared! Add more pigment and keep blending.',
        'Setengah cat dibersihkan. Tambahkan pigmen lagi lalu aduk!',
        'تمت إزالة نصف الطلاء! أضف مزيدًا من اللون وواصل المزج.',
      ),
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
      pickText(
        locale,
        'Recipe squeezed onto slab! Drag the palette knife to mix.',
        'Resep diteteskan! Seret pisau palet untuk melihat warna hasilnya.',
        'تمت إضافة الوصفة إلى اللوحة! اسحب السكين للمزج.',
      ),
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
        ? pickText(
            locale,
            `Saved to Swatch Book: ${closestNamedColor.name}`,
            `Disimpan ke Buku Swatch: ${closestNamedColor.name}`,
            `تم الحفظ في دفتر الألوان: ${closestNamedColor.name}`,
          )
        : pickText(
            locale,
            'This color and recipe is already in your Swatch Book.',
            'Warna & resep ini sudah ada di Buku Swatch.',
            'هذا اللون والوصفة محفوظان بالفعل في دفتر الألوان.',
          ),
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
    setStatusNotice(
      pickText(locale, `Copied ${hex}`, `HEX disalin: ${hex}`, `تم نسخ ${hex}`),
    );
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
      pickText(
        locale,
        'Add more dabs or Toss Half, then drag to refine toward 3★!',
        'Tambahkan tetesan pigmen atau Buang Setengah lalu aduk lagi untuk mendekati 3★!',
        'أضف قطرات جديدة أو أزل النصف ثم امزج للوصول إلى 3★!',
      ),
    );
  };

  return (
    <div
      className="cz-cm-root"
      aria-label={pickText(locale, 'Color Mixing Studio', 'Studio Pencampur Warna', 'استوديو مزج الألوان')}
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className="cz-cm-header">
        <div className="cz-cm-brand">
          <button
            type="button"
            className="cz-cm-back-btn"
            onClick={onExit}
            aria-label={pickText(locale, 'Back to New Tab', 'Kembali ke New Tab', 'العودة إلى التبويب الجديد')}
          >
            <IconArrowLeft size={15} className="cz-arrow-slide-left" />
            <span>{pickText(locale, 'Back', 'Kembali', 'رجوع')}</span>
          </button>
          <div>
            <h1 className="cz-cm-title">Colormixing Studio</h1>
            <p className="cz-cm-subtitle">
              {pickText(
                locale,
                'Squeeze real pigments & drag the palette knife across the slab',
                'Teteskan pigmen dan seret pisau palet di atas kanvas',
                'أضف الألوان الحقيقية واسحب سكين اللوحة لمزجها',
              )}
            </p>
          </div>
        </div>

        <div className="cz-cm-controls">
          <div
            className="cz-cm-mode-tabs"
            role="group"
            aria-label={pickText(locale, 'Game Mode', 'Mode Permainan', 'وضع اللعب')}
          >
            <button
              type="button"
              aria-pressed={mode === 'studio'}
              className={`cz-cm-tab ${mode === 'studio' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('studio')}
            >
              {pickText(locale, 'Free Studio', 'Studio Bebas', 'استوديو حر')}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'challenge'}
              className={`cz-cm-tab ${mode === 'challenge' ? 'is-active' : ''}`}
              onClick={() => handleSwitchMode('challenge')}
            >
              {pickText(locale, 'Color Challenge', 'Tantangan Warna', 'تحدي الألوان')}
            </button>
          </div>

          <button
            type="button"
            className="cz-cm-mute-btn"
            aria-label={
              saveState.muted
                ? pickText(locale, 'Unmute audio', 'Nyalakan suara', 'تشغيل الصوت')
                : pickText(locale, 'Mute audio', 'Bisukan suara', 'كتم الصوت')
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
        <aside
          className="cz-cm-panel cz-cm-tubes-panel"
          aria-label={pickText(locale, 'Pigment Tubes', 'Tube Cat', 'أنابيب الألوان')}
        >
          <div className="cz-cm-panel-head">
            <h3>{pickText(locale, 'Pigment Tubes', 'Tube Pigmen', 'أنابيب الألوان')}</h3>
            <span className="cz-cm-cap-hint">
              {pickText(locale, `Max ${MAX_DABS}`, `Maks ${MAX_DABS}`, `الحد ${MAX_DABS}`)}
            </span>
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
              <h4>{pickText(locale, 'Starter Prompts', 'Inspirasi Campuran', 'أفكار للمزج')}</h4>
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

        <section
          className="cz-cm-slab-col"
          aria-label={pickText(locale, 'Mixing Slab Workspace', 'Area Palet', 'مساحة لوحة المزج')}
        >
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
              <h3>{pickText(locale, 'Color Discovery', 'Penemuan Warna', 'اكتشاف اللون')}</h3>

              {!isStudioMixed || !revealedHex || !closestNamedColor ? (
                <div className="cz-discovery-pending">
                  <p>
                    {paintStats.hasPaint
                      ? pickText(
                          locale,
                          `Keep dragging the palette knife across the paint until smoothness reaches ${STUDIO_MIX_THRESHOLD}% (currently ${paintStats.uniformity}%).`,
                          `Terus seret pisau palet hingga kehalusan minimal ${STUDIO_MIX_THRESHOLD}% (${paintStats.uniformity}%).`,
                          `واصل تحريك السكين حتى يصل التجانس إلى ${STUDIO_MIX_THRESHOLD}% (${paintStats.uniformity}% حاليًا).`,
                        )
                      : pickText(
                          locale,
                          'Squeeze 2 or more pigments and drag the palette knife to reveal your custom color name & HEX!',
                          'Teteskan 2 pigmen atau lebih lalu seret pisau palet untuk menemukan nama & kode warnanya!',
                          'أضف لونين أو أكثر ثم اسحب السكين لاكتشاف اسم اللون ورمز HEX!',
                        )}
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
                          {pickText(locale, 'Copy', 'Salin', 'نسخ')}
                        </button>
                      </div>
                    </div>
                  </div>

                  {!tossedSinceWipe && recipeMix && recipeMix.ratios.length > 0 && (
                    <div
                      className="cz-ratio-pills"
                      aria-label={pickText(locale, 'Pigment ratios', 'Komposisi pigmen', 'نسب الصبغات')}
                    >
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
                    {pickText(locale, 'Save to Swatch Book', 'Simpan ke Buku Swatch', 'حفظ في دفتر الألوان')}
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
