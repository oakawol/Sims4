/** A short original dance loop, rendered once and played by the native audio engine. */
export function createClubLoop(context: AudioContext): AudioBuffer {
  const rate = 22050, beat = .5, duration = beat * 16;
  const buffer = context.createBuffer(1, rate * duration, rate), samples = buffer.getChannelData(0);
  const tau = Math.PI * 2, bass = [55, 55, 65.406, 49];
  let noise = 731;
  for (let i = 0; i < samples.length; i++) {
    const time = i / rate, pulse = time % beat, eighth = time % (beat / 2);
    const step = Math.floor(time / beat), note = bass[Math.floor(step / 4)];
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    const hiss = noise / 0x80000000 - 1;
    const kick = Math.sin(tau * (47 * pulse + 4.5 * (1 - Math.exp(-pulse * 38)))) * Math.exp(-pulse * 17) * .46;
    const snare = step % 2 ? hiss * Math.exp(-pulse * 32) * .14 : 0;
    const hat = hiss * Math.exp(-eighth * 115) * .055;
    const envelope = Math.min(1, pulse / .015) * Math.exp(-pulse * 7);
    const line = (Math.sin(tau * note * time) + Math.sin(tau * note * 2 * time) * .22) * envelope * .17;
    const chord = [2, 2.37841423, 2.99661415].reduce((sum, ratio) => sum + Math.sin(tau * note * ratio * time), 0);
    samples[i] = Math.tanh(kick + snare + hat + line + chord * envelope * .025);
  }
  // Keep the loop boundary free of a click without changing its beat length.
  for (let i = 0; i < 220; i++) {
    samples[i] *= i / 220;
    samples[samples.length - 1 - i] *= i / 220;
  }
  return buffer;
}
