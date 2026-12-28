/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The app's left sidebar (the list of decks, the spaces, the plugins) shown
 * or hidden from a button in the header, so a deck takes the whole width.
 * The choice is kept in this browser.
 */

import { useState } from 'react';
import { IconButton } from '@primer/react';
import { SidebarCollapseIcon, SidebarExpandIcon } from '@primer/octicons-react';

/** The local-storage key under which the choice is kept: `open` or `closed`. */
export const APP_SIDEBAR_KEY = 'dla-decks-sidebar';

/** Whether the sidebar is open: as this browser last chose, else open. */
export const readAppSidebar = (): boolean => {
  try {
    return window.localStorage.getItem(APP_SIDEBAR_KEY) !== 'closed';
  } catch {
    return true;
  }
};

/** Remember the sidebar open or closed. */
export const writeAppSidebar = (open: boolean): void => {
  try {
    window.localStorage.setItem(APP_SIDEBAR_KEY, open ? 'open' : 'closed');
  } catch {
    // Storage refused: the choice holds while the page is open.
  }
};

/** The sidebar's open state, kept in this browser. */
export const useAppSidebar = (): [boolean, (open: boolean) => void] => {
  const [open, setOpen] = useState(readAppSidebar);
  const choose = (next: boolean) => {
    writeAppSidebar(next);
    setOpen(next);
  };
  return [open, choose];
};

/** The header button that hides and shows the sidebar it controls (`controls`, its id). */
export function AppSidebarToggle({
  open,
  onToggle,
  controls,
}: {
  open: boolean;
  onToggle: (open: boolean) => void;
  controls: string;
}) {
  return (
    <IconButton
      size="small"
      variant="invisible"
      icon={open ? SidebarCollapseIcon : SidebarExpandIcon}
      aria-label={open ? 'Hide sidebar' : 'Show sidebar'}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      data-decks-sidebar-toggle={open ? 'open' : 'closed'}
      onClick={() => onToggle(!open)}
    />
  );
}
