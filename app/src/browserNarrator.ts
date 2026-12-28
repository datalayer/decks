/*
 * Copyright (c) 2022-2026 Datalayer, Inc.
 *
 * Datalayer License
 */

/**
 * The voice of `datalayer decks server`: the browser's own speech, so *Play*
 * reads the notes aloud with nothing to sign in to. The browser's speech
 * gives no audio to record, so *Video* is offered and says so when pressed
 * (the user, 5 December 2026: every control of a deck shown when serving).
 */

import type { DeckNarrator, NarrationCallbacks } from '@datalayer/decks';

const NO_SPEECH = 'This browser has no speech synthesis to read the notes aloud.';
const NO_RECORDING =
  "Video needs a voice that gives its audio: the browser's speech only plays it. Open the deck on Datalayer to record it.";

export const browserNarrator = (): DeckNarrator => {
  const speech = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  // Each speak starts a new run: callbacks of an earlier one are dropped.
  let run = 0;
  return {
    ...(speech ? {} : { unavailable: NO_SPEECH }),
    speak: (sentences: string[], events: NarrationCallbacks) => {
      run += 1;
      const mine = run;
      if (!speech) {
        events.onRefused(NO_SPEECH);
        return;
      }
      speech.cancel();
      if (sentences.length === 0) {
        events.onEnd();
        return;
      }
      sentences.forEach((sentence, index) => {
        const utterance = new SpeechSynthesisUtterance(sentence);
        utterance.onstart = () => mine === run && events.onSentence(index);
        utterance.onerror = event => {
          if (mine === run && event.error !== 'canceled' && event.error !== 'interrupted') {
            events.onRefused(`The browser could not say the notes (${event.error}).`);
          }
        };
        if (index === sentences.length - 1) {
          utterance.onend = () => mine === run && events.onEnd();
        }
        speech.speak(utterance);
      });
    },
    stop: () => {
      run += 1;
      speech?.cancel();
    },
    synthesize: () => Promise.reject(new Error(NO_RECORDING)),
  };
};
