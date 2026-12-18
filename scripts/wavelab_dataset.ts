/**
 * Wave Lab surrogate dataset export (AI-SURROGATE-DESIGN-2026-12-18.md,
 * first experiment): fixed REEF bathymetry + TWO CROSSING SWELLS, physics
 * state sequences S_t -> S_{t+1} over a small sweep of swell heights and
 * base angles.
 *
 * Channels per state (float32, shape (T+1, NZ, NX) per channel):
 *   eta  surface elevation (m)
 *   u, v surface velocity (m/s), x = alongshore, z = cross-shore
 *   diss dissipation state in [0.45, 1] (1 = unbroken)
 * Foam and particles are NOT recorded (they do not feed back into eta in
 * the v1 physics, so eta/u/v/diss are also seed-independent; the seed is
 * recorded anyway).
 *
 * Output: one .npz per sequence (real ZIP + .npy members, numpy-loadable)
 * plus manifest.json under data/wavelab-surrogate/. LOCAL ONLY — this
 * directory must stay out of any push staging.
 *
 * Run: npx vite-node scripts/wavelab_dataset.ts
 */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WaveLabSim } from '../src/lab/wavelab/sim.ts';
import { GRID_A } from '../src/lab/wavelab/types.ts';
import type { WaveLabParams } from '../src/lab/wavelab/types.ts';

const STEPS = 300;
const HEIGHTS = [1.2, 2.0, 2.8];
const BASE_ANGLES = [-15, 0, 15];
const CROSS_DEG = 25;
const SEED = 7;

const outDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'wavelab-surrogate'
);

// ---------- minimal .npy writer ----------
function npyBytes(shape: number[], data: Float32Array): Buffer {
  const descr = `{'descr': '<f4', 'fortran_order': False, 'shape': (${shape.join(', ')},), }`;
  const preamble = 10;
  const pad = (64 - ((preamble + descr.length + 1) % 64)) % 64;
  const header = descr + ' '.repeat(pad) + '\n';
  const head = Buffer.alloc(preamble + header.length);
  head.write('\x93NUMPY', 0, 'latin1');
  head[6] = 1;
  head[7] = 0;
  head.writeUInt16LE(header.length, 8);
  head.write(header, preamble, 'latin1');
  return Buffer.concat([head, Buffer.from(data.buffer, data.byteOffset, data.byteLength)]);
}

// ---------- minimal ZIP writer (deflate) ----------
const crcTable = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

function zipBytes(entries: ZipEntry[]): Buffer {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const comp = deflateRawSync(e.data, { level: 6 });
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, comp);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20);
    cen.writeUInt32LE(e.data.length, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(0, 38);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += local.length + name.length + comp.length;
  }
  const centralStart = offset;
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

/** Read back one .npy member of an .npz buffer (verification only). */
function readNpyMember(npz: Buffer, member: string): { shape: number[]; data: Float32Array } {
  // Walk local headers sequentially.
  let off = 0;
  while (off + 30 <= npz.length && npz.readUInt32LE(off) === 0x04034b50) {
    const crc = npz.readUInt32LE(off + 14);
    const compSize = npz.readUInt32LE(off + 18);
    const rawSize = npz.readUInt32LE(off + 22);
    const nameLen = npz.readUInt16LE(off + 26);
    const extraLen = npz.readUInt16LE(off + 28);
    const name = npz.toString('utf8', off + 30, off + 30 + nameLen);
    const dataStart = off + 30 + nameLen + extraLen;
    if (name === member) {
      const raw = inflateRawSync(npz.subarray(dataStart, dataStart + compSize));
      if (raw.length !== rawSize || crc32(raw) !== crc) throw new Error('crc/size mismatch');
      if (raw.toString('latin1', 0, 6) !== '\x93NUMPY') throw new Error('bad npy magic');
      const headerLen = raw.readUInt16LE(8);
      const header = raw.toString('latin1', 10, 10 + headerLen);
      const m = /'shape': \(([\d, ]+)\)/.exec(header);
      if (!m) throw new Error('no shape in npy header');
      const shape = m[1].split(',').map((s) => parseInt(s.trim(), 10)).filter((v) => !Number.isNaN(v));
      const dataOff = 10 + headerLen;
      const data = new Float32Array(raw.buffer, raw.byteOffset + dataOff, raw.length - dataOff > 0 ? (raw.length - dataOff) / 4 : 0);
      return { shape, data: new Float32Array(data) };
    }
    off = dataStart + compSize;
  }
  throw new Error(`member ${member} not found`);
}

// ---------- generation ----------
function sequenceParams(H: number, baseAngle: number): WaveLabParams {
  return {
    preset: 'reef',
    depthM: 4,
    seed: SEED,
    swells: [
      { heightM: H, periodS: 10, directionDeg: baseAngle - CROSS_DEG, phaseDeg: 0, spreadDeg: 0 },
      {
        heightM: H * 0.55,
        periodS: 7.8,
        directionDeg: baseAngle + CROSS_DEG,
        phaseDeg: 40,
        spreadDeg: 0,
      },
    ],
  };
}

function main(): void {
  mkdirSync(outDir, { recursive: true });
  const { nx, nz } = GRID_A;
  const frames = STEPS + 1;
  const manifest: Record<string, unknown> = {
    experiment: 'wavelab-surrogate-v1: reef + two crossing swells, S_t -> S_{t+1}',
    grid: { nx, nz, cellM: GRID_A.cellM, lxM: nx * GRID_A.cellM, lzM: nz * GRID_A.cellM },
    dt: 1 / 30,
    stepsPerSequence: STEPS,
    framesPerSequence: frames,
    channels: ['eta', 'u', 'v', 'diss'],
    channelShapes: `(${frames}, ${nz}, ${nx}) float32 each; stack as (4, ${nz}, ${nx}) per frame`,
    preset: 'reef',
    depthM: 4,
    seed: SEED,
    sequences: [] as Record<string, unknown>[],
  };
  const statAcc = new Map<string, { sum: number; sumSq: number; n: number }>();
  const acc = (ch: string, arr: Float32Array): void => {
    let s = statAcc.get(ch);
    if (!s) {
      s = { sum: 0, sumSq: 0, n: 0 };
      statAcc.set(ch, s);
    }
    for (let i = 0; i < arr.length; i += 7) {
      s.sum += arr[i];
      s.sumSq += arr[i] * arr[i];
      s.n++;
    }
  };

  const tStart = Date.now();
  let totalBytes = 0;
  let firstChecksum: { file: string; sum: number } | null = null;

  for (const H of HEIGHTS) {
    for (const ang of BASE_ANGLES) {
      const params = sequenceParams(H, ang);
      const sim = new WaveLabSim(params, GRID_A);
      const n = nx * nz;
      const eta = new Float32Array(frames * n);
      const u = new Float32Array(frames * n);
      const v = new Float32Array(frames * n);
      const diss = new Float32Array(frames * n);
      const record = (f: number): void => {
        eta.set(sim.eta, f * n);
        u.set(sim.u, f * n);
        v.set(sim.v, f * n);
        diss.set(sim.diss, f * n);
      };
      record(0);
      for (let s = 1; s <= STEPS; s++) {
        sim.step();
        record(s);
      }
      acc('eta', eta);
      acc('u', u);
      acc('v', v);
      acc('diss', diss);
      const shape = [frames, nz, nx];
      const file = `seq_h${H.toFixed(1)}_a${ang}.npz`;
      const npz = zipBytes([
        { name: 'eta.npy', data: npyBytes(shape, eta) },
        { name: 'u.npy', data: npyBytes(shape, u) },
        { name: 'v.npy', data: npyBytes(shape, v) },
        { name: 'diss.npy', data: npyBytes(shape, diss) },
      ]);
      writeFileSync(join(outDir, file), npz);
      totalBytes += npz.length;
      if (!firstChecksum) {
        let sum = 0;
        for (let i = 0; i < eta.length; i += 13) sum += eta[i];
        firstChecksum = { file, sum };
      }
      (manifest.sequences as Record<string, unknown>[]).push({
        file,
        heightM: H,
        baseAngleDeg: ang,
        swells: params.swells,
        bytes: npz.length,
      });
      console.log(`wrote ${file} (${(npz.length / 1e6).toFixed(1)} MB)`);
    }
  }

  const stats: Record<string, { mean: number; std: number }> = {};
  for (const [ch, s] of statAcc) {
    const mean = s.sum / s.n;
    stats[ch] = { mean, std: Math.sqrt(Math.max(0, s.sumSq / s.n - mean * mean)) };
  }
  manifest.channelStats = stats;
  manifest.totalBytes = totalBytes;
  manifest.generationMs = Date.now() - tStart;
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  // Load-back verification of the first sequence.
  if (firstChecksum) {
    const buf = readFileSync(join(outDir, firstChecksum.file));
    const back = readNpyMember(buf, 'eta.npy');
    let sum = 0;
    for (let i = 0; i < back.data.length; i += 13) sum += back.data[i];
    const ok =
      back.shape.length === 3 &&
      back.shape[0] === frames &&
      back.shape[1] === nz &&
      back.shape[2] === nx &&
      Math.abs(sum - firstChecksum.sum) < 1e-3;
    console.log(
      `load-back: ${firstChecksum.file} eta shape=${back.shape.join('x')} checksum match=${ok}`
    );
    if (!ok) throw new Error('load-back verification FAILED');
  }
  console.log(
    `done: ${HEIGHTS.length * BASE_ANGLES.length} sequences, ${(totalBytes / 1e6).toFixed(1)} MB total, ` +
      `${((Date.now() - tStart) / 1000).toFixed(1)} s generation`
  );
}

main();
