import type { ComponentType } from 'react';
import type { Locale, StorageAdapter } from '../core/types';

export interface GameProps {
  locale: Locale;
  onExit: () => void;
  storage?: StorageAdapter;
}

export interface EducationalGameManifest {
  id: string;
  title: Record<Locale, string>;
  subtitle: Record<Locale, string>;
  ageRange: string;
  category: 'art' | 'math' | 'logic' | 'language' | 'science';
  accentColor: string;
  loadComponent: () => Promise<{ default: ComponentType<GameProps> }>;
}
