import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { loadWallpaperBlob } from '../../core/mediaDb';
import { createStorageAdapter } from '../../core/storage';
import type { AppSettings, StorageAdapter } from '../../core/types';
import { getPresetById } from './presets';
import { resolveActivePhoto } from './unsplashService';
import type { PhotoCredit } from './unsplashService';
import './BackgroundLayer.css';

export interface BackgroundLayerProps {
  background: AppSettings['background'];
  effectiveTheme: 'light' | 'dark';
  storage?: StorageAdapter;
  motionPaused?: boolean;
  onCreditChange?: (credit: PhotoCredit | null) => void;
}

export function BackgroundLayer({
  background,
  effectiveTheme,
  storage,
  motionPaused = false,
  onCreditChange,
}: BackgroundLayerProps) {
  const preset = getPresetById(background.presetId);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState<string | null>(null);
  const [urlFailed, setUrlFailed] = useState(false);

  useEffect(() => {
    setUrlFailed(false);
  }, [background.customUrl, background.kind, background.unsplashCollection, background.unsplashIndex, background.unsplashQuery]);

  useEffect(() => {
    let active = true;
    if (background.kind !== 'unsplash' && background.kind !== 'url') {
      setRemoteUrl(null);
      onCreditChange?.(null);
      return;
    }

    const adapter = storage ?? createStorageAdapter();
    resolveActivePhoto(background, adapter).then((res) => {
      if (!active) return;
      setRemoteUrl(res.imageUrl);
      onCreditChange?.(res.credit);
    });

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

  const layerStyle = {
    '--cz-bg-blur': `${background.blurPx}px`,
    '--cz-bg-dim': String(background.dimPercent / 100),
  } as CSSProperties;

  const layerClass = [
    'cz-bg-layer',
    background.motionEnabled ? 'has-motion' : '',
    motionPaused ? 'is-motion-paused' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={layerClass}
      data-testid="cz-bg-layer"
      data-theme={effectiveTheme}
      style={layerStyle}
      aria-hidden="true"
    >
      <div className="cz-bg-media" style={{ backgroundImage: preset.cssGradient }}>
        {activeImageSrc ? (
          <img
            className="cz-bg-photo"
            src={activeImageSrc}
            alt=""
            role="presentation"
            width={1920}
            height={1080}
            fetchPriority="high"
            onError={() => setUrlFailed(true)}
          />
        ) : (
          <div
            className="cz-bg-overlay-wave"
            style={{ backgroundImage: preset.svgOverlayDataUri }}
          />
        )}
      </div>
      <div className="cz-bg-dim" />
    </div>
  );
}
