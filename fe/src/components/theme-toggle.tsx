'use client';

import * as React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const THEME_ORDER = ['system', 'light', 'dark'] as const;
const emptySubscribe = () => () => {};

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const current =
    mounted && (theme === 'light' || theme === 'dark' || theme === 'system')
      ? theme
      : 'system';

  const nextTheme =
    THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length] ??
    'system';

  const label =
    current === 'dark'
      ? 'Dark theme'
      : current === 'light'
        ? 'Light theme'
        : 'System theme';

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={`Switch theme (current: ${label})`}
          onClick={() => setTheme(nextTheme)}
          className="h-8 gap-1.5 px-2.5 text-xs"
        >
          {current === 'dark' ? (
            <Moon className="size-3.5" />
          ) : current === 'light' ? (
            <Sun className="size-3.5" />
          ) : (
            <Monitor className="size-3.5" />
          )}
          <span className="hidden capitalize sm:inline">{current}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} (click for {nextTheme})
      </TooltipContent>
    </Tooltip>
  );
}
