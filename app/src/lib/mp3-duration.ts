/**
 * D-164: the length of an MP3 (a slide's narration) in seconds, from its frame headers.
 * Pure, no ffmpeg: the YouTube keeper uses it to place chapters in a lesson's description.
 * Handles ID3v2 tags, MPEG 1/2/2.5 Layer III, CBR and VBR. Returns 0 when nothing is found.
 */
const BITRATES: Record<"v1" | "v2", number[]> = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

export function mp3Seconds(bytes: Uint8Array): number {
  let i = 0;
  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f);
    i = 10 + size + (bytes[5]! & 0x10 ? 10 : 0);
  }
  let seconds = 0;
  while (i + 4 <= bytes.length) {
    const b1 = bytes[i + 1]!, b2 = bytes[i + 2]!;
    if (bytes[i] !== 0xff || (b1 & 0xe0) !== 0xe0) { i++; continue; }
    const version = (b1 >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5, 1 = reserved
    const layer = (b1 >> 1) & 3; // 1 = Layer III
    const bitrate = BITRATES[version === 3 ? "v1" : "v2"][(b2 >> 4) & 15];
    const rate = RATES[version]?.[(b2 >> 2) & 3];
    if (version === 1 || layer !== 1 || !bitrate || !rate) { i++; continue; }
    const samples = version === 3 ? 1152 : 576;
    const length = Math.floor((samples / 8) * bitrate * 1000 / rate) + ((b2 >> 1) & 1);
    if (length < 4) { i++; continue; }
    seconds += samples / rate;
    i += length;
  }
  return seconds;
}
