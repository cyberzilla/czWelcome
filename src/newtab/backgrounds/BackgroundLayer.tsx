import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { loadWallpaperBlob } from '../../core/mediaDb';
import { isSafeHttpUrl } from '../../core/storage';
import type { AppSettings } from '../../core/types';
import { getPresetById } from './presets';
import './BackgroundLayer.css';

export interface BackgroundLayerProps {
  background: AppSettings['background'];
  effectiveTheme: 'light' | 'dark';
}

export function BackgroundLayer({ background, effectiveTheme }: BackgroundLayerProps) {
  const preset = getPresetById(background.presetId);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);
  const [urlFailed, setUrlFailed] = useState(false);

  useEffect(() => {
    setUrlFailed(false);
  }, [background.customUrl, background.kind]);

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

  const trimmedUrl = background.customUrl.trim();
  const safeCustomUrl = isSafeHttpUrl(trimmedUrl) ? trimmedUrl : null;

  const activeImageSrc =
    background.kind === 'local'
      ? localObjectUrl
      : background.kind === 'url' && safeCustomUrl && !urlFailed
        ? safeCustomUrl
        : null;

  const layerStyle = {
    '--cz-bg-blur': `${background.blurPx}px`,
    '--cz-bg-dim': String(background.dimPercent / 100),
  } as CSSProperties;

  return (
    <div
      className="cz-bg-layer"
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
