import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const MEDIADROP_TOKENS = {
  light: {
    background: '#F7F8FA',
    surface: '#FFFFFF',
    primary: '#176B56',
    primaryHover: '#125643',
    heading: '#17212B',
    body: '#475569',
    muted: '#64748B',
    border: '#E2E8F0',
    success: '#15803D',
    warning: '#B45309',
    error: '#B91C1C',
  },
  dark: {
    background: '#101513',
    surface: '#18201D',
    primary: '#5DC5A2',
    heading: '#F1F5F3',
    body: '#CBD5D1',
    muted: '#94A39C',
    border: '#2B3731',
  },
} as const;
