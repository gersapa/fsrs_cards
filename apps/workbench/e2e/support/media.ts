/** One-pixel PNG and WebP fixtures; no binary files are committed. */
import { deflateSync } from "node:zlib";

export const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/** A solid RGB PNG of any size, used to exercise portrait-image layouts. */
export function solidPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3, 0);
  for (let x = 0; x < width; x += 1) {
    row[1 + x * 3] = rgb[0];
    row[2 + x * 3] = rgb[1];
    row[3 + x * 3] = rgb[2];
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const TALL_PNG = solidPng(1170, 2532, [28, 36, 48]);

/** A solid SVG with an explicit intrinsic size, for the back-side fit tests. */
export function svgWithSize(
  width: number,
  height: number,
  fill = "#1e3a5f",
): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${fill}"/></svg>`,
    "utf8",
  );
}

export const WEBP_1X1 = Buffer.from(
  "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA",
  "base64",
);

export const JPEG_1X1 = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof" +
    "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAAB" +
    "AAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
  "base64",
);

export function pngWithMarker(marker: string): Buffer {
  return Buffer.concat([PNG_1X1, Buffer.from(marker, "utf8")]);
}

export function imagePayload(
  name: string,
  mimeType: string,
  buffer: Buffer,
): { name: string; mimeType: string; buffer: Buffer } {
  return { name, mimeType, buffer };
}

function box(kind: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(kind, 4, "ascii");
  return Buffer.concat([header, payload]);
}

function ftyp(major: string, ...compatible: string[]): Buffer {
  const minor = Buffer.alloc(4);
  return box(
    "ftyp",
    Buffer.concat([
      Buffer.from(major, "ascii"),
      minor,
      ...compatible.map((brand) => Buffer.from(brand, "ascii")),
    ]),
  );
}

function mvhd(timescale: number, duration: number): Buffer {
  const payload = Buffer.alloc(100);
  payload.writeUInt32BE(timescale, 12);
  payload.writeUInt32BE(duration, 16);
  return box("mvhd", payload);
}

function tkhd(width: number, height: number): Buffer {
  const payload = Buffer.alloc(84);
  payload.writeUInt32BE(width << 16, 76);
  payload.writeUInt32BE(height << 16, 80);
  return box("tkhd", payload);
}

function hdlr(handler: string): Buffer {
  const payload = Buffer.alloc(25);
  payload.write(handler, 8, "ascii");
  return box("hdlr", payload);
}

function avc1(width: number, height: number): Buffer {
  const payload = Buffer.alloc(44);
  payload.writeUInt16BE(1, 6);
  payload.writeUInt16BE(width, 24);
  payload.writeUInt16BE(height, 26);
  return box("avc1", payload);
}

function videoTrak(width: number, height: number): Buffer {
  const stsdPayload = Buffer.alloc(8);
  stsdPayload.writeUInt32BE(1, 4);
  const stsd = box("stsd", Buffer.concat([stsdPayload, avc1(width, height)]));
  const minf = box("minf", box("stbl", stsd));
  const mdia = box("mdia", Buffer.concat([hdlr("vide"), minf]));
  return box("trak", Buffer.concat([tkhd(width, height), mdia]));
}

/** A structurally valid MP4 with one video track; no real codec frames. */
export function mp4WithVideo(
  width = 320,
  height = 240,
  durationMs = 1000,
): Buffer {
  const moov = box(
    "moov",
    Buffer.concat([mvhd(1000, durationMs), videoTrak(width, height)]),
  );
  return Buffer.concat([ftyp("isom", "mp42"), moov, box("mdat", Buffer.alloc(16))]);
}

function wavChunk(kind: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(kind, 0, "ascii");
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([
    header,
    payload,
    payload.length % 2 === 1 ? Buffer.alloc(1) : Buffer.alloc(0),
  ]);
}

/** A short, playable 16-bit PCM WAV. */
export function wavPcm(
  dataBytes = 8820,
  sampleRate = 44100,
  channels = 1,
  bits = 16,
  marker = "",
): Buffer {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE((sampleRate * channels * bits) / 8, 8);
  fmt.writeUInt16LE((channels * bits) / 8, 12);
  fmt.writeUInt16LE(bits, 14);
  const chunks = [
    wavChunk("fmt ", fmt),
    wavChunk("data", Buffer.alloc(dataBytes)),
    ...(marker === ""
      ? []
      : [wavChunk("LIST", Buffer.from(marker, "utf8"))]),
  ];
  const payload = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(4 + payload.length, 4);
  header.write("WAVE", 8, "ascii");
  return Buffer.concat([header, payload]);
}