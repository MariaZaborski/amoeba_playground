// Asking for the riso frames as the project changes. An answer belongs to the request it was asked for, so a draw
// never mixes one project's settings with another project's frames.
import type { RisoClient, RisoRequest } from '../../core/contract';
import type { RisoFrames } from './renderer';

/** The latest answer: the request it was asked for (as JSON), its frames, and whether the ask failed. */
export interface HeldFrames { key: string; frames: RisoFrames | null; failed: boolean }

/** Returns `ask(request)`. Only the answer to the latest ask reaches `onAnswer`; a refusal or a rejection gives no frames. */
export function followFrames(client: RisoClient, onAnswer: (held: HeldFrames) => void): (request: RisoRequest) => void {
  let asked = 0;
  return (request) => {
    const id = ++asked;
    const key = JSON.stringify(request);
    const answer = (frames: RisoFrames | null) => id === asked && onAnswer({ key, frames, failed: frames === null });
    client.risoFrames(request).then(
      (result) => answer(result.ok ? result : null),
      () => answer(null),
    );
  };
}

/** The held frames when they were made for the request `key`, otherwise null. */
export function framesFor(held: HeldFrames | null, key: string): RisoFrames | null {
  return held?.key === key ? held.frames : null;
}
