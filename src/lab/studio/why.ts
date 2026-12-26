/**
 * "Why do waves break?" — a narrated, self-running explainer (why.html).
 *
 * Every shot is the real Wave Studio engine over a purpose-made seabed; the
 * labels read their numbers off the running model. A shot is a pure function
 * of its own clock (fixed ticks), so playback, scene jumps and frame-by-frame
 * recording (`why.html?clean`, window.why.seek) all show the same thing.
 */
import { BREAKS } from './bathy.ts';
import { Spray, StudioRenderer } from './render.ts';
import type { CameraState } from './render.ts';
import { SurfaceBuilder } from './surface.ts';
import { compileTerrain } from './terrain.ts';
import { NS, WaveModel, breakLimit, sliceZ } from './waves.ts';
import type { SwellParams, Wave } from './waves.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const TICK = 1 / 60;
const MID = NS >> 1;
const YELLOW = '#ffd166';
const RED = '#ff6b57';
const WHITE = '#f2f9ff';
const COLORS = ['#7ef0c5', '#ffd166', '#ff8a70'];

const renderer = new StudioRenderer($<HTMLCanvasElement>('cv'));
const ink = $<HTMLCanvasElement>('ink');
const g = ink.getContext('2d')!;
const surface = new SurfaceBuilder();
const spray = new Spray();
const poly: number[] = [];

// ---------------------------------------------------------------- seabeds

const seabed = (body: string): string => `
(define (ground x y rise) (translate :offset [x y 0] (plane :normal [(- rise) 1 0])))
(define seabed (material :color "yellow" ${body}))
(scene (scale :factor 0.1 (translate :offset [-150 0 -100] seabed)))`;
/** One even slope, 1 : 24, from 10 m of water to the sand. */
const EVEN = seabed('(ground 0 -10 0.0424)');
const DEEP = seabed('(union (plane :offset 12) (ground 236 0 (/ 1 8)))');
/** The even slope with a sand hump that small waves cross without breaking. */
const HUMP_X = 138;
const HUMP = seabed(`(union (ground 0 -10 0.0424)
  (translate :offset [${HUMP_X} -1.9 100] (intersect
    (plane :normal [-0.1 1 0.012]) (plane :normal [-0.1 1 -0.012])
    (plane :normal [0.08 1 0.012]) (plane :normal [0.08 1 -0.012]))))`);

// ---------------------------------------------------------------- shots

interface Shot {
  title: string;
  dur: number;
  bed: string;
  swell: SwellParams;
  /** Model time (s) at which the shot opens. */
  from: number;
  /** Model seconds per second of picture. */
  speed: (t: number) => number;
  cut: boolean;
  yScale?: number;
  xray?: (t: number) => boolean;
  cam: (t: number) => CameraState;
  step?: (dt: number) => void;
  draw?: (t: number) => void;
  lines: [number, string][];
  card?: string;
}

let model: WaveModel;
let shot: Shot;
let cam: CameraState;
/** Unit of the drawing: 1 = one pixel of a 1280 px wide picture. */
let u = 1;
/** The same for lettering, which stops shrinking on small screens. */
let v = 1;
/** Last known place of the wave a shot follows. */
let heroX = 0;

const swell = (o: Partial<SwellParams>): SwellParams => ({ heightM: 2, periodS: 12, directionDeg: 0, sets: false, ...o });
const wave = (id: number): Wave | undefined => model.waves.find((w) => w.id === id);
const depthAt = (x: number): number => -model.table.bed(MID, x);
const ease = (a: number, b: number, t: number): number => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Looking straight at the cut, `width` metres across the picture, centred on (x, y in picture space). */
function side(x: number, y: number, width: number, tilt = 0): CameraState {
  const fov = 30;
  const dist = width / 2 / (Math.tan((fov * Math.PI) / 360) * (16 / 9));
  const z = sliceZ(MID);
  return { eye: [x, y + dist * tilt, z + dist], target: [x, y, z], fov };
}
/** Top of the drawn wave whose crest is near x. */
function crestY(x: number): number {
  let y = 0;
  for (let i = 0; i < poly.length; i += 2) if (Math.abs(poly[i] - x) < 5) y = Math.max(y, poly[i + 1]);
  return y;
}
/** Height as a share of what this depth can hold (1 = breaks). */
function load(w: Wave): number {
  const x = w.xc[MID];
  const d = depthAt(x);
  const back = Math.max(2, 0.25 * w.Lloc[MID]);
  return w.H[MID] / (breakLimit(Math.max(0, (depthAt(x - back) - d) / back)) * d);
}

// Water parcels for the "nothing travels but the shape" shot.
interface Parcel {
  x: number;
  s: number;
  hot: boolean;
  trail: number[][];
}
let parcels: Parcel[] = [];
function seedParcels(): void {
  parcels = [];
  for (let x = 6; x <= 66; x += 6) for (const s of [0.93, 0.7, 0.45, 0.2]) parcels.push({ x, s, hot: x === 36, trail: [] });
}
/** Linear theory: each parcel circles once per wave, wider and taller near the top. */
function stepParcels(dt: number): void {
  const crests = model.waves.map((w) => w.xc[MID]).sort((p, q) => p - q);
  if (crests.length < 2) return;
  // One more crest still out at sea, so that every parcel sits between two.
  crests.unshift(2 * crests[0] - crests[1]);
  const depth = 12;
  for (const p of parcels) {
    const i = crests.findIndex((c) => c > p.x);
    if (i < 1) continue;
    const L = crests[i] - crests[i - 1];
    const kh = (2 * Math.PI * depth) / L;
    const a = 1.3;
    const x = p.x - ((a * Math.cosh(kh * p.s)) / Math.sinh(kh)) * Math.sin((2 * Math.PI * (p.x - crests[i - 1])) / L);
    p.trail.push([x, -depth * (1 - p.s) + ((a * Math.sinh(kh * p.s)) / Math.sinh(kh)) * Math.cos((2 * Math.PI * (p.x - crests[i - 1])) / L)]);
    if (p.trail.length > 6.6 / dt) p.trail.shift();
  }
}

/** Where each wave of the 1-2-3 m shot broke, on the drawn section. */
let flags: { id: number; x: number; d: number; H: number }[] = [];
function noteBreaks(): void {
  for (const w of model.waves)
    if (!Number.isNaN(w.onsetT[MID]) && !flags.some((f) => f.id === w.id)) flags.push({ id: w.id, x: w.onsetX[MID], d: w.onsetD[MID], H: w.onsetH[MID] });
}

const shoreX = 10 / 0.0424;
const m1 = (v: number): string => v.toFixed(1);

/** Close-up that rides along with one wave. */
const ride = (id: number, width: number, lead: number) => (): CameraState => {
  const w = wave(id);
  if (w && !w.dead[MID]) heroX = w.xc[MID];
  return side(heroX + lead, 0.7, width, 0.06);
};

function drawOvertake(id: number, t: number, from: number): void {
  const w = wave(id);
  if (!w || w.dead[MID]) return;
  const x = w.xc[MID];
  const top = crestY(x);
  const st = w.st[MID];
  const r = Math.min(1, load(w));
  // Drawn, not measured: crest water reaches the wave's own speed exactly at the limit.
  const lead = st >= 1 ? 1 + 0.35 * Math.min(1, st - 1) : 0.25 + 0.75 * r ** 3;
  const k = ease(from, from + 0.8, t);
  if (st < 2) {
    const a = at(x, top);
    const L = 190 * v;
    g.globalAlpha = k;
    arrow(a[0], a[1] - 74 * v, a[0] + L, a[1] - 74 * v, WHITE, 5);
    text('파도의 속도', a[0] - 12 * v, a[1] - 74 * v, 22, WHITE, 'right');
    arrow(a[0], a[1] - 36 * v, a[0] + L * lead, a[1] - 36 * v, st >= 1 ? RED : YELLOW, 5);
    text('꼭대기 물의 속도', a[0] - 12 * v, a[1] - 36 * v, 22, st >= 1 ? RED : YELLOW, 'right');
    g.globalAlpha = 1;
  }
  // Fill gauge: height against what the depth can hold.
  const [gx, gy, gw, gh] = [ink.width - 330 * v, (ink.width > ink.height * 1.2 ? 60 : 145) * v, 300 * v, 18 * v];
  g.globalAlpha = k;
  text('파고 ÷ 수심', gx, gy - 20 * v, 20, WHITE, 'left');
  g.fillStyle = 'rgba(3,20,36,.7)';
  g.fillRect(gx, gy, gw, gh);
  g.fillStyle = st >= 1 ? RED : YELLOW;
  g.fillRect(gx, gy, gw * (st >= 1 ? 1 : r), gh);
  text(st >= 1 ? '한계! 깨진다' : `한계의 ${Math.round(r * 100)}%`, gx + gw, gy - 20 * v, 20, st >= 1 ? RED : YELLOW, 'right');
  g.globalAlpha = 1;
}

const SHOTS: Shot[] = [
  {
    title: '',
    dur: 9,
    bed: BREAKS.reef,
    swell: swell({ heightM: 2 }),
    from: 27.6,
    speed: () => 0.35,
    cut: false,
    cam: (t) => ({ eye: [mix(156, 159, t / 9), 4.6, mix(134, 138, t / 9)], target: [130, 2.6, 106], fov: 42 }),
    lines: [],
    card: 'title',
  },
  {
    title: '움직이는 건 물이 아니다',
    dur: 19,
    bed: DEEP,
    swell: swell({ heightM: 2.6, periodS: 7 }),
    from: 22,
    speed: () => 0.8,
    cut: true,
    cam: () => side(36, -3.2, 62),
    step: stepParcels,
    draw: () => {
      for (const p of parcels) {
        g.strokeStyle = p.hot ? RED : 'rgba(255,255,255,.4)';
        g.lineWidth = (p.hot ? 3.5 : 2) * u;
        g.beginPath();
        p.trail.forEach((q, i) => {
          const a = at(q[0], q[1]);
          if (i) g.lineTo(a[0], a[1]);
          else g.moveTo(a[0], a[1]);
        });
        g.stroke();
        const q = p.trail[p.trail.length - 1];
        if (!q) continue;
        const a = at(q[0], q[1]);
        g.fillStyle = p.hot ? RED : WHITE;
        g.beginPath();
        g.arc(a[0], a[1], (p.hot ? 8 : 5) * u, 0, 7);
        g.fill();
      }
      for (const w of model.waves) {
        const x = w.xc[MID];
        if (x < 8 || x > 58) continue;
        const a = at(x, crestY(x));
        arrow(a[0], a[1] - 34 * v, a[0] + 120 * v, a[1] - 34 * v, YELLOW, 5);
        text('모양과 에너지는 앞으로', a[0] + 60 * v, a[1] - 62 * v, 22, YELLOW, 'center');
      }
      text('빨간 점: 물은 돌아서 제자리', at(36, 4.6)[0], 100 * v, 22, RED, 'center');
    },
    lines: [
      [0.4, '파도가 지나갈 때 물도 같이 앞으로 갈까요?'],
      [5, '빨간 점을 보세요. 물은 <b>빙 돌아 거의 제자리</b>로 옵니다.'],
      [11.5, '앞으로 가는 건 <b>모양과 에너지</b>예요. 물은 그 에너지를 넘겨줄 뿐입니다.'],
    ],
  },
  {
    title: '얕아지면 느려지고, 높아진다',
    dur: 23,
    bed: EVEN,
    swell: swell({ periodS: 9, heights: [1.5] }),
    from: 34,
    speed: () => 0.9,
    cut: true,
    yScale: 6,
    cam: () => side(118, -13, 236),
    draw: (t) => {
      stretched();
      const list = model.waves.filter((w) => w.xc[MID] > 6 && w.st[MID] < 1 && !w.dead[MID] && w.xc[MID] < 205).sort((a, b) => a.xc[MID] - b.xc[MID]);
      const heights = ease(12, 13, t);
      list.forEach((w, i) => {
        const x = w.xc[MID];
        const a = at(x, crestY(x));
        const L = w.c[MID] * 8 * v;
        arrow(a[0] - L / 2, a[1] - 24 * v, a[0] + L / 2, a[1] - 24 * v, WHITE, 5);
        text(`초속 ${m1(w.c[MID])} m`, a[0], a[1] - 50 * v, 21, WHITE, 'center');
        g.globalAlpha = heights;
        text(`높이 ${m1(w.H[MID])} m`, a[0], a[1] - 80 * v, 21, YELLOW, 'center');
        g.globalAlpha = ease(5.5, 6.5, t);
        const n = list[i + 1];
        if (n) {
          const [p, q] = [at(x, -1.2), at(n.xc[MID], -1.2)];
          span(p[0], q[0], p[1], `간격 ${Math.round(n.xc[MID] - x)} m`);
        }
        g.globalAlpha = 1;
      });
      for (const d of [8, 5, 2]) depthMark(shoreX - d / 0.0424, `수심 ${d} m`);
    },
    lines: [
      [0.4, '해변에 가까워지면 물이 얕아지고, 파도는 <b>느려집니다</b>.'],
      [5.8, '앞 파도가 먼저 느려지니 뒤 파도가 따라붙어 <b>간격이 좁아져요</b>.'],
      [12, '에너지는 거의 그대로인데 좁은 곳에 몰리니, 파도는 그만큼 <b>높아집니다</b>.'],
      [18.4, '막히는 도로에서 차가 빽빽해지는 것과 비슷하죠.'],
    ],
  },
  {
    title: '꼭대기가 파도를 앞지르면, 깨진다',
    dur: 21,
    bed: BREAKS.reef,
    swell: swell({ heightM: 2 }),
    from: 24.4,
    speed: (t) => (t < 8 ? 0.25 : t < 15.5 ? 0.2 : 0.3),
    cut: true,
    cam: ride(1, 24, 1.5),
    draw: (t) => drawOvertake(1, t, 1.2),
    lines: [
      [0.4, '파도가 높아질수록 <b>꼭대기의 물</b>은 더 빨라지고, 파도 자체는 점점 느려집니다.'],
      [6.2, '바닥이 얕아질수록 두 속도의 차이가 줄어들다가…'],
      [10.6, '꼭대기 물이 파도를 <b>앞지르는 순간</b>, 앞으로 쏟아집니다. 이게 깨지는 거예요.'],
    ],
  },
  {
    title: '큰 파도는 왜 더 멀리서 깨질까',
    dur: 34,
    bed: EVEN,
    swell: swell({ periodS: 10, heights: [0.62, 1.46, 2.42, 0.3] }),
    from: 13,
    speed: (t) => (t < 24 ? 1.3 : 0.6),
    cut: true,
    yScale: 6,
    cam: (t) => {
      const k = ease(4, 14, t);
      return side(mix(118, 160, k), mix(-13, -7, k), mix(236, 168, k));
    },
    step: noteBreaks,
    draw: (t) => {
      stretched();
      for (const f of flags) {
        if (f.id > 2) continue;
        const c = COLORS[f.id];
        const top = at(f.x, 0);
        const low = at(f.x, -f.d);
        g.strokeStyle = c;
        g.lineWidth = 4 * v;
        g.beginPath();
        g.moveTo(top[0], top[1]);
        g.lineTo(low[0], low[1]);
        g.stroke();
        text(`${m1(f.H)} m 파도`, low[0], low[1] + 26 * v, 21, c, 'center');
        text(`수심 ${m1(f.d)} m`, low[0], low[1] + 52 * v, 21, c, 'center');
      }
      for (const w of model.waves) {
        if (w.id > 2 || w.dead[MID] || w.st[MID] >= 1.8 || w.xc[MID] < 4) continue;
        const x = w.xc[MID];
        const a = at(x, crestY(x));
        text(w.st[MID] >= 1 ? '깨진다!' : ['작은 파도', '중간 파도', '큰 파도'][w.id], a[0], a[1] - 28 * v, 23, COLORS[w.id], 'center');
      }
      const k = ease(26, 27, t);
      if (k > 0) {
        g.globalAlpha = k;
        flags.filter((f) => f.id < 3).forEach((f) => {
          const y = at(0, 3.1 + 1.15 * f.id)[1];
          span(at(f.x, 0)[0], at(shoreX, 0)[0], y, `물가에서 ${Math.round(shoreX - f.x)} m`, COLORS[f.id]);
        });
        g.globalAlpha = 1;
      }
    },
    lines: [
      [0.4, '같은 해변에 <b>작은 파도, 중간 파도, 큰 파도</b>를 차례로 보내볼게요.'],
      [7, '파도는 대략 <b>파고가 수심의 0.8배</b>가 되면 한계예요.'],
      [14, '작은 파도는 여유가 있어서 <b>물가 가까이</b> 와서야 깨지고요.'],
      [20, '큰 파도는 아직 <b>깊은 곳</b>에서 벌써 그 한계에 걸립니다.'],
      [26, '그래서 파도가 클수록 <b>더 깊은 곳, 더 먼 곳</b>에서 깨집니다.'],
    ],
  },
  {
    title: '완만한 바닥: 흘러내린다',
    dur: 11,
    bed: EVEN,
    swell: swell({ heights: [1.45] }),
    from: 36.2,
    speed: () => 0.42,
    cut: true,
    cam: ride(1, 26, 2),
    lines: [
      [0.4, '<b>어떻게</b> 깨지는지는 바닥의 경사가 정합니다.'],
      [4.4, '완만하면 천천히 한계에 닿아, 꼭대기부터 거품이 <b>흘러내려요</b>.'],
    ],
  },
  {
    title: '급한 바닥: 튀어나간다',
    dur: 12,
    bed: BREAKS.slab,
    swell: swell({ heightM: 2 }),
    from: 27,
    speed: () => 0.26,
    cut: true,
    cam: ride(1, 26, 2),
    lines: [
      [0.4, '갑자기 얕아지는 리프에서는 아래만 급히 느려지고…'],
      [5, '꼭대기는 속도를 유지한 채 튀어나가 <b>배럴</b>이 됩니다.'],
    ],
  },
  {
    title: '라인업에서 읽는 법',
    dur: 35,
    bed: HUMP,
    swell: swell({ periodS: 11, heights: [0.95, 0.95, 0.95, 2.3, 2.3] }),
    from: 16,
    speed: (t) => (t < 9 ? 1 : t < 18 ? 2.4 : 0.65),
    cut: false,
    xray: (t) => t > 26.5,
    cam: (t) => {
      const k = ease(26.5, 29.5, t);
      return { eye: [mix(197, 205, k), mix(7, 34, k), mix(112, 122, k)], target: [mix(125, 140, k), 0, 100], fov: 40 };
    },
    draw: (t) => {
      const k = ease(4, 5, t);
      if (k <= 0) return;
      g.globalAlpha = k;
      g.strokeStyle = YELLOW;
      g.lineWidth = 3 * v;
      g.setLineDash([10 * v, 8 * v]);
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const b = (i / 48) * 2 * Math.PI;
        const a = at(HUMP_X - 4 + 19 * Math.cos(b), 0, sliceZ(MID) + 26 * Math.sin(b));
        if (i) g.lineTo(a[0], a[1]);
        else g.moveTo(a[0], a[1]);
      }
      g.stroke();
      g.setLineDash([]);
      const a = at(HUMP_X, 0);
      text(t > 27 ? '바닥이 솟은 곳' : t > 18.5 ? '바로 여기' : '늘 여기서 섰다가 풀린다', a[0], a[1] - 84 * v, 22, YELLOW, 'center');
      g.globalAlpha = 1;
    },
    lines: [
      [0.4, '그럼 바다에서는 어떻게 알아볼까요?'],
      [4.2, '작은 파도가 <b>같은 자리에서 섰다가</b> 안 깨지고 풀린다면, 거기가 얕다는 신호예요.'],
      [11.5, '작아서 한계에 조금 모자랐을 뿐이죠. 이제 셋이 들어옵니다.'],
      [18.5, '큰 파도는 바로 <b>그 자리에서</b> 깨집니다.'],
      [26.5, '물속을 보면, 정말 바닥이 솟아 있어요. <b>음영이 지형을 알려준 겁니다.</b>'],
    ],
  },
  {
    title: '',
    dur: 13,
    bed: BREAKS.point,
    swell: swell({ heightM: 1.8 }),
    from: 40,
    speed: () => 0.5,
    cut: false,
    cam: (t) => ({ eye: [mix(196, 188, t / 13), 13, mix(150, 156, t / 13)], target: [122, 0, 78], fov: 46 }),
    lines: [],
    card: 'end',
  },
];

// ---------------------------------------------------------------- drawing

/** Picture position (canvas px) of a point in the world; y in metres. */
function at(x: number, y: number, z = sliceZ(MID)): [number, number] {
  const { eye, target, fov } = cam;
  const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const fl = Math.hypot(f[0], f[1], f[2]);
  const [fx, fy, fz] = f.map((v) => v / fl);
  const rl = Math.hypot(fx, fz);
  const [rx, rz] = [-fz / rl, fx / rl];
  const [ux, uy, uz] = [-rz * fy, rz * fx - rx * fz, rx * fy];
  const d = [x - eye[0], y * renderer.yScale - eye[1], z - eye[2]];
  const depth = Math.max(0.1, d[0] * fx + d[1] * fy + d[2] * fz);
  const s = ink.height / 2 / Math.tan((fov * Math.PI) / 360) / depth;
  return [ink.width / 2 + (d[0] * rx + d[2] * rz) * s, ink.height / 2 - (d[0] * ux + d[1] * uy + d[2] * uz) * s];
}

function text(s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign): void {
  const px = 1.18 * size * v;
  g.font = `700 ${px}px ${getComputedStyle(document.body).fontFamily}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * 0.2;
  g.strokeStyle = 'rgba(2,18,34,.82)';
  // Keep the words inside the picture.
  const w = g.measureText(s).width;
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  const shift = Math.max(8 * u - left, 0) + Math.min(ink.width - 8 * u - (left + w), 0);
  g.strokeText(s, x + shift, y);
  g.fillStyle = color;
  g.fillText(s, x + shift, y);
}

function arrow(x0: number, y0: number, x1: number, y1: number, color: string, width: number): void {
  const l = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [dx, dy] = [(x1 - x0) / l, (y1 - y0) / l];
  const h = Math.min(l * 0.6, 16 * u);
  for (const [c, w] of [['rgba(2,18,34,.6)', width + 3], [color, width]] as const) {
    g.strokeStyle = g.fillStyle = c;
    g.lineWidth = w * u;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1 - dx * h, y1 - dy * h);
    g.stroke();
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x1 - dx * h - dy * h * 0.6, y1 - dy * h + dx * h * 0.6);
    g.lineTo(x1 - dx * h + dy * h * 0.6, y1 - dy * h - dx * h * 0.6);
    g.fill();
  }
}

/** Dimension line with end ticks. */
function span(x0: number, x1: number, y: number, label: string, color = WHITE): void {
  g.strokeStyle = color;
  g.lineWidth = 2.5 * u;
  g.beginPath();
  g.moveTo(x0 + 3 * u, y);
  g.lineTo(x1 - 3 * u, y);
  for (const x of [x0 + 3 * u, x1 - 3 * u]) {
    g.moveTo(x, y - 7 * u);
    g.lineTo(x, y + 7 * u);
  }
  g.stroke();
  text(label, (x0 + x1) / 2, y, 20, color, 'center');
}

function depthMark(x: number, label: string): void {
  const a = at(x, 0);
  const b = at(x, model.table.bed(MID, x));
  g.strokeStyle = 'rgba(255,255,255,.45)';
  g.lineWidth = 2 * u;
  g.setLineDash([5 * u, 6 * u]);
  g.beginPath();
  g.moveTo(a[0], a[1]);
  g.lineTo(b[0], b[1]);
  g.stroke();
  g.setLineDash([]);
  text(label, b[0], b[1] + 20 * v, 18, '#d7ecfa', 'center');
}

function stretched(): void {
  text(`세로 ${renderer.yScale}배 과장`, ink.width - 24 * u, 30 * v, 17, 'rgba(230,244,255,.85)', 'right');
}

// ---------------------------------------------------------------- playing a shot

let index = -1;
let ticks = 0;
let acc = 0;

function open(i: number): void {
  index = i;
  shot = SHOTS[i];
  ticks = 0;
  acc = 0;
  heroX = 60;
  flags = [];
  seedParcels();
  const bathy = compileTerrain(shot.bed);
  model = new WaveModel(bathy, shot.swell, 7);
  renderer.setBathymetry(bathy);
  renderer.contours = false;
  renderer.showBreak = false;
  renderer.yScale = shot.yScale ?? 1;
  surface.foam.v.fill(0);
  spray.count = 0;
  const lead = Math.min(shot.from, 9);
  while (model.t < shot.from - lead) model.step(1 / 60);
  // Run the last seconds with the surface so that foam and parcels are in place.
  let n = 0;
  while (model.t < shot.from) {
    model.step(1 / 60);
    if (++n % 3 === 0) advance(1 / 20);
  }
  cam = shot.cam(0);
}

/** Everything that follows from the model having moved on by dt. */
function advance(dt: number): void {
  surface.build(model, dt, spray);
  spray.step(dt);
  // No drops in front of or below the cut face.
  if (shot.cut) for (let i = 0; i < spray.count; i++) if (spray.p[i * 4 + 1] < 0 || spray.p[i * 4 + 2] > sliceZ(MID)) spray.p[i * 4 + 3] = 0;
  shot.step?.(dt);
  model.onsets.length = 0;
  model.splashes.length = 0;
}

const now = (): number => ticks * TICK;

/** Move the open shot to t seconds (forwards only). */
function runTo(t: number): void {
  let moved = 0;
  while (now() < t - 1e-6) {
    acc += shot.speed(now()) * TICK;
    ticks++;
    while (acc >= TICK) {
      model.step(TICK);
      acc -= TICK;
      moved += TICK;
      if (moved > 0.045) {
        advance(moved);
        moved = 0;
      }
    }
  }
  if (moved > 0) advance(moved);
}

function paint(): void {
  const t = now();
  const c = shot.cam(t);
  // The shots are framed for 16:9; on a squarer picture keep the same width in view.
  const [W, H] = [ink.clientWidth, ink.clientHeight];
  const k = Math.max(1, 16 / 9 / (W / H));
  cam = { ...c, fov: (Math.atan(Math.tan((c.fov * Math.PI) / 360) * k) * 360) / Math.PI };
  renderer.xray = renderer.depthColor = renderer.contours = shot.xray?.(t) ?? false;
  surface.slicePolyline(MID, poly);
  renderer.render(cam, surface.data, spray, model.t, { on: shot.cut, slice: MID, poly });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (ink.width !== Math.floor(W * dpr) || ink.height !== Math.floor(H * dpr)) {
    ink.width = Math.floor(W * dpr);
    ink.height = Math.floor(H * dpr);
  }
  u = ink.width / 1280;
  v = Math.max(u, (0.45 * ink.width) / W);
  g.clearRect(0, 0, ink.width, ink.height);
  shot.draw?.(t);

  const line = lineAt(t);
  setHtml($('caption'), line < 0 ? '' : `<span>${shot.lines[line][1]}</span>`);
  $('caption').style.visibility = line < 0 ? 'hidden' : 'visible';
  const n = SHOTS.slice(0, index + 1).filter((s) => s.title).length;
  setHtml($('chapter'), shot.title ? `<i>${n}</i>${shot.title}` : '');
  $('title').classList.toggle('on', shot.card === 'title' && t > 1.2 && !$('start').classList.contains('on'));
  $('end').classList.toggle('on', shot.card === 'end' && t > 0.8);
  const dark = Math.max(1 - t / 0.5, index < SHOTS.length - 1 ? 1 - (shot.dur - t) / 0.4 : 0, 0);
  $('fade').style.opacity = String(Math.min(1, dark));
  document.querySelectorAll<HTMLElement>('#track span').forEach((el, i) => el.style.setProperty('--p', String(i < index ? 1 : i > index ? 0 : t / shot.dur)));
}

function lineAt(t: number): number {
  let k = -1;
  shot.lines.forEach((l, i) => {
    if (t >= l[0]) k = i;
  });
  return k;
}

function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}

// ---------------------------------------------------------------- page

const clean = new URLSearchParams(location.search).has('clean');
document.body.classList.toggle('clean', clean);
let playing = false;
let voice = false;
let spoken = '';
let last = 0;

function setPlaying(on: boolean): void {
  playing = on;
  $('play').textContent = on ? '❚❚' : '▶';
  if (on) $('start').classList.remove('on');
  if (!on) hush();
}

function jump(i: number): void {
  hush();
  open(Math.max(0, Math.min(SHOTS.length - 1, i)));
  paint();
}

function toggle(): void {
  if (!playing && index === SHOTS.length - 1 && now() >= shot.dur) jump(0);
  setPlaying(!playing);
}

function hush(): void {
  spoken = '';
  window.speechSynthesis?.cancel();
}

/** Read the caption aloud. Returns true while the picture should wait for the voice. */
function narrate(): boolean {
  if (!voice) return false;
  const i = lineAt(now());
  const card = shot.card === 'title' && now() > 1.2 ? '파도는 왜 깨질까? 그리고 큰 파도는 왜 더 멀리서 깨질까?' : shot.card === 'end' && now() > 0.8 ? ($('end').textContent ?? '') : '';
  const key = `${index}:${i}:${card ? 1 : 0}`;
  if (key !== spoken && (i >= 0 || card)) {
    spoken = key;
    const say = new SpeechSynthesisUtterance(card || shot.lines[i][1].replace(/<[^>]+>/g, ''));
    say.lang = 'ko-KR';
    say.rate = 1.05;
    window.speechSynthesis.speak(say);
  }
  const next = i + 1 < shot.lines.length ? shot.lines[i + 1][0] : shot.dur - 0.4;
  return window.speechSynthesis.speaking && now() > next - 0.05;
}

function frame(ms: number): void {
  const dt = Math.min(0.1, (ms - last) / 1000);
  last = ms;
  if (playing && !narrate()) {
    runTo(Math.min(shot.dur, now() + dt));
    if (now() >= shot.dur - 1e-6) {
      if (index < SHOTS.length - 1) open(index + 1);
      else setPlaying(false);
    }
    paint();
  }
  requestAnimationFrame(frame);
}

SHOTS.forEach((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.title = s.title || (i ? '정리' : '시작');
  b.setAttribute('aria-label', b.title);
  b.style.flexGrow = String(s.dur);
  b.innerHTML = '<span></span>';
  b.addEventListener('click', () => {
    jump(i);
    setPlaying(true);
  });
  $('track').appendChild(b);
});
$('play').addEventListener('click', toggle);
$('stage').addEventListener('click', toggle);
$('voice').addEventListener('click', () => {
  voice = !voice;
  if (!voice) hush();
  $('voice').textContent = voice ? '음성 켬' : '음성 끔';
  $('voice').setAttribute('aria-pressed', String(voice));
});
if (!('speechSynthesis' in window)) $('voice').style.display = 'none';
$('full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()));
if (!document.documentElement.requestFullscreen) $('full').style.display = 'none';
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement && e.key === ' ') return;
  if (e.key === ' ') toggle();
  else if (e.key === 'ArrowRight') jump(index + 1);
  else if (e.key === 'ArrowLeft') jump(now() > 2 ? index : index - 1);
  else return;
  e.preventDefault();
});
window.addEventListener('resize', () => paint());

open(0);
if (clean) $('start').classList.remove('on');
paint();
requestAnimationFrame((t) => {
  last = t;
  frame(t);
});

// Frame-by-frame access for recording and tests.
(window as unknown as { why: unknown }).why = {
  shots: SHOTS.map((s) => s.dur),
  seek(i: number, t: number) {
    if (i !== index || t < now()) open(i);
    runTo(t);
    paint();
  },
  model: () => model,
};
