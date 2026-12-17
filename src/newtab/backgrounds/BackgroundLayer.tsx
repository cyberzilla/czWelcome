import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { loadWallpaperBlob } from '../../core/mediaDb';
import { createStorageAdapter } from '../../core/storage';
import type { AppSettings, StorageAdapter } from '../../core/types';
import { getPresetById } from './presets';
import { resolveActivePhoto, warmKeylessPhotoPool } from './unsplashService';
import type { PhotoCredit } from './unsplashService';
import './BackgroundLayer.css';

export interface BackgroundLayerProps {
  background: AppSettings['background'];
  effectiveTheme: 'light' | 'dark';
  storage?: StorageAdapter;
  motionPaused?: boolean;
  onCreditChange?: (credit: PhotoCredit | null) => void;
  onErrorChange?: (error: string | null) => void;
  onLoadingChange?: (loading: boolean) => void;
  onPhotoUrlChange?: (url: string | null) => void;
}

export function BackgroundLayer({
  background,
  effectiveTheme,
  storage,
  motionPaused = false,
  onCreditChange,
  onErrorChange,
  onLoadingChange,
  onPhotoUrlChange,
}: BackgroundLayerProps) {
  const preset = getPresetById(background.presetId);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [urlFailed, setUrlFailed] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [displayedSrc, setDisplayedSrc] = useState<string | null>(null);

  const activeImgRef = useRef<HTMLImageElement | null>(null);
  const activeSrcRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const onCreditChangeRef = useRef(onCreditChange);
  onCreditChangeRef.current = onCreditChange;
  const onErrorChangeRef = useRef(onErrorChange);
  onErrorChangeRef.current = onErrorChange;
  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;
  const onPhotoUrlChangeRef = useRef(onPhotoUrlChange);
  onPhotoUrlChangeRef.current = onPhotoUrlChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setUrlFailed(false);
  }, [
    background.customUrl,
    background.kind,
    background.unsplashCollection,
    background.unsplashIndex,
    background.unsplashQuery,
  ]);

  useEffect(() => {
    let active = true;
    if (background.kind !== 'unsplash' && background.kind !== 'url') {
      setRemoteUrl(null);
      onCreditChangeRef.current?.(null);
      onErrorChangeRef.current?.(null);
      return;
    }

    const adapter = storage ?? createStorageAdapter();
    const run = () => {
      resolveActivePhoto(background, adapter).then((res) => {
        if (!active) return;
        setRemoteUrl(res.imageUrl);
        onCreditChangeRef.current?.(res.credit);
        onErrorChangeRef.current?.(res.error);
        if (background.kind === 'unsplash' && !background.unsplashAccessKey.trim()) {
          void warmKeylessPhotoPool(background, adapter).catch(() => {});
        }
      });
    };

    if (background.kind === 'unsplash' && background.unsplashQuery.trim()) {
      const timer = window.setTimeout(run, 350);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    run();

    return () => {
      active = false;
    };
  }, [
    background.kind,
    background.customUrl,
    background.unsplashCollection,
    background.unsplashAccessKey,
    background.unsplashQuery,
    background.unsplashIndex,
    background.rotation,
    storage,
  ]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (background.kind !== 'local') {
      setLocalObjectUrl(null);
      return;
    }

    loadWallpaperBlob().then((blob) => {
      if (!active || !blob) {
        if (active) setLocalObjectUrl(null);
        return;
      }
      const nextUrl = URL.createObjectURL(blob);
      if (!active) {
        URL.revokeObjectURL(nextUrl);
        return;
      }
      createdUrl = nextUrl;
      setLocalObjectUrl(createdUrl);
    });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [background.kind, background.localRevision]);

  const activeImageSrc =
    background.kind === 'local'
      ? localObjectUrl
      : (background.kind === 'url' || background.kind === 'unsplash') && remoteUrl && !urlFailed
        ? remoteUrl
        : null;

  activeSrcRef.current = activeImageSrc;
  const isActiveLoaded = Boolean(activeImageSrc && loadedSrc === activeImageSrc);

  useEffect(() => {
    onPhotoUrlChangeRef.current?.(activeImageSrc);
  }, [activeImageSrc]);

  const revealWhenReady = (targetSrc: string, imgEl: HTMLImageElement | null) => {
    const finish = () => {
      const schedule = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: () => void) => window.setTimeout(cb, 16);
      schedule(() => {
        if (!mountedRef.current || activeSrcRef.current !== targetSrc) return;
        setLoadedSrc(targetSrc);
      });
    };

    if (imgEl && typeof imgEl.decode === 'function') {
      imgEl.decode().then(finish, finish);
    } else {
      finish();
    }
  };

  useEffect(() => {
    if (background.kind === 'preset' || urlFailed) {
      setLoadedSrc(null);
      setDisplayedSrc(null);
      onLoadingChangeRef.current?.(false);
      return;
    }

    if (!activeImageSrc) {
      onLoadingChangeRef.current?.(false);
      return;
    }

    if (loadedSrc === activeImageSrc) {
      onLoadingChangeRef.current?.(false);
      return;
    }

    onLoadingChangeRef.current?.(true);

    const imgEl = activeImgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      revealWhenReady(activeImageSrc, imgEl);
    }
  }, [activeImageSrc, background.kind, loadedSrc, urlFailed]);

  useEffect(() => {
    if (!isActiveLoaded || !activeImageSrc) return;
    if (displayedSrc === activeImageSrc) return;
    const timer = window.setTimeout(() => {
      if (mountedRef.current && activeSrcRef.current === activeImageSrc) {
        setDisplayedSrc(activeImageSrc);
      }
    }, 760);
    return () => window.clearTimeout(timer);
  }, [activeImageSrc, displayedSrc, isActiveLoaded]);

  const safeUnderlayCssUrl =
    displayedSrc && activeImageSrc && displayedSrc !== activeImageSrc
      ? `url("${displayedSrc.replace(/["\\]/g, '\\$&')}")`
      : null;

  const layerStyle = {
    '--cz-bg-blur': `${background.blurPx}px`,
    '--cz-bg-filter': background.blurPx > 0 ? `blur(${background.blurPx}px)` : 'none',
    '--cz-bg-dim': String(background.dimPercent / 100),
  } as CSSProperties;

  const layerClass = [
    'cz-bg-layer',
    background.motionEnabled ? 'has-motion' : '',
    motionPaused ? 'is-motion-paused' : '',
    activeImageSrc && !isActiveLoaded ? 'is-photo-loading' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={layerClass}
      data-testid="cz-bg-layer"
      data-theme={effectiveTheme}
      data-backdrop-tone={background.kind === 'preset' ? preset.defaultTextTone : 'light'}
      style={layerStyle}
      aria-hidden="true"
    >
      <div className="cz-bg-media" style={{ backgroundImage: preset.cssGradient }}>
        {!displayedSrc && (
          <div
            className={`cz-bg-overlay-wave${isActiveLoaded ? ' is-hidden' : ''}`}
            style={{ backgroundImage: preset.svgOverlayDataUri }}
          />
        )}
        {safeUnderlayCssUrl && (
          <div
            className="cz-bg-photo-underlay"
            style={{ backgroundImage: safeUnderlayCssUrl }}
          />
        )}
        {activeImageSrc && (
          <img
            ref={activeImgRef}
            key={activeImageSrc}
            className={`cz-bg-photo${isActiveLoaded ? ' is-loaded' : ''}`}
            data-loaded={isActiveLoaded ? 'true' : 'false'}
            src={activeImageSrc}
            alt=""
            role="presentation"
            decoding="async"
            width={1920}
            height={1080}
            fetchPriority="high"
            onLoad={(e) => revealWhenReady(activeImageSrc, e.currentTarget)}
            onError={() => {
              setUrlFailed(true);
              setLoadedSrc(null);
              setDisplayedSrc(null);
              onLoadingChangeRef.current?.(false);
            }}
          />
        )}
      </div>
      <div className="cz-bg-dim" />
    </div>
  );
}
