/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The front page of `decks server`: what the application is, before the list.
 *
 * Laid out as the datalayer.design home page is — a hero card with the deck
 * artwork as its backdrop, washed out under the copy, then bands set against
 * one measure, each named by a monospace label over a short rule. The pieces
 * are local: the design package ships the artwork, not its page furniture.
 *
 * Only the shell draws this. The decks plugin's own view (`DecksView`) is
 * the list wherever it is mounted, the landing UI included, and stays bare.
 */

import type { ReactNode } from 'react';
import { Text } from '@primer/react';
import { Box, Card, useColorPalette } from '@datalayer/primer-addons';
import { SvgDeckArtifact } from '@datalayer/design';

/** The measure the page is set against. */
export const FRONT_PAGE_WIDTH = 1200;

const LABEL = {
  fontFamily: 'mono',
  fontSize: '11px',
  fontWeight: 'bold',
  letterSpacing: '0.16em',
  textTransform: 'uppercase',
  color: 'accent.fg',
} as const;

/** The small label that names a band, after a rule so it is not a stray line. */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <Box display="flex" alignItems="center" gap={2} mb={3}>
      <Box width={24} height="1px" bg="accent.fg" opacity={0.5} />
      <Text sx={LABEL}>{children}</Text>
    </Box>
  );
}

/** What Decks is, over its artwork. */
export function DecksHero() {
  const palette = useColorPalette();
  return (
    <Box maxWidth={FRONT_PAGE_WIDTH} mx="auto">
      <Card variant="subtle" border shadow="none" position="relative" overflow="hidden">
        {/* Decorative: the copy says what the drawing shows. */}
        <Box
          aria-hidden="true"
          position="absolute"
          top={0}
          bottom={0}
          right={0}
          left={[0, 0, '30%']}
          display="flex"
          alignItems="center"
          justifyContent="center"
          opacity={0.9}
        >
          <SvgDeckArtifact />
        </Box>
        {/* The wash under the words, the artwork left alone above them. */}
        <Box
          position="absolute"
          inset={0}
          background={`linear-gradient(to top, ${palette.bg} 6%, ${palette.bg}D9 34%, ${palette.bg}00 78%)`}
        />
        <Box
          position="relative"
          p={[4, 5]}
          minHeight={[340, 420, 460]}
          display="flex"
          flexDirection="column"
          justifyContent="flex-end"
        >
          <Text sx={{ ...LABEL, mb: 3 }}>Datalayer Decks</Text>
          <Text
            as="h1"
            sx={{
              fontSize: [5, 6, 7],
              lineHeight: 1.05,
              letterSpacing: '-0.03em',
              mt: 0,
              mb: 3,
              maxWidth: 880,
              color: 'fg.default',
            }}
          >
            Presentations,
            <br />
            kept as data
          </Text>
          <Text
            as="p"
            sx={{ fontSize: [2, 3], lineHeight: 1.55, maxWidth: 720, color: 'fg.muted', m: 0 }}
          >
            Every deck is a spec — slides, layouts, numbers and notes — so it can be versioned,
            generated, reviewed and presented like any other piece of data.
          </Text>
        </Box>
      </Card>
    </Box>
  );
}

/** A band of the page: the measure, the rhythm, an optional hairline above. */
export function Band({ children, divided }: { children: ReactNode; divided?: boolean }) {
  return (
    <Box
      maxWidth={FRONT_PAGE_WIDTH}
      mx="auto"
      py={[4, 5]}
      {...(divided && { borderTop: '1px solid', borderColor: 'border.subtle' })}
    >
      {children}
    </Box>
  );
}
