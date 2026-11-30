/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

import type { DeckFooterSpec, DeckTemplate } from '../types';
import { datalayerTemplate } from './datalayerTemplate';

/**
 * No footer: no logo, no holder, no address, no slide numbers.
 *
 * `enabled: false` is what the slide frame reads; the rest is blank so a deck
 * that turns the footer back on (`deck.footer.enabled`) names its own holder
 * rather than showing somebody else's.
 */
export const BLANK_FOOTER: DeckFooterSpec = {
  enabled: false,
  logo: false,
  href: '',
  holder: '',
  slideNumbers: false,
};

/**
 * A plain deck: the slides and nothing of Datalayer around them.
 *
 * The same Primer tokens as `datalayer` — so it still follows the theme and
 * colour mode in force — with no footer, no logo and the plain fade between
 * slides. For a deck that is somebody else's, or that should not carry a mark.
 */
export const blankTemplate: DeckTemplate = {
  name: 'blank',
  label: 'Blank',
  description: 'Plain slides in the theme in force: no footer, no logo, no slide numbers.',
  theme: datalayerTemplate.theme,
  footer: BLANK_FOOTER,
  config: { transition: 'fade' },
};

export default blankTemplate;
