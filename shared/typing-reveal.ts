/** Realistic chat reveal timing: no instant placeholder text. The final
 *  reply is held back, a typing bubble shows for 1-3s (longer reply =
 *  longer typing), then the message appears once, already final. */
export const TYPING_BUBBLE_DELAY_MS = 700;
export const typingMsForLength = (length: number) =>
  Math.round(Math.min(3000, Math.max(1000, 900 + Math.max(0, length) * 8)));
/** Bubble only appears after a short delay, so fast replies don't flash it. */
export const typingBubbleVisible = (pendingSinceMs: number, nowMs: number) =>
  nowMs - pendingSinceMs >= TYPING_BUBBLE_DELAY_MS;
/** When a ready reply may be revealed: typing bubble gets its full 1-3s. */
export const revealAtMs = (pendingSinceMs: number, readyAtMs: number, replyLength: number) =>
  Math.max(readyAtMs, pendingSinceMs + TYPING_BUBBLE_DELAY_MS) + typingMsForLength(replyLength);
