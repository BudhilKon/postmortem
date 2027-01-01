/**
 * Center: an isometric 4 × 4 central chessboard (c3–f6) on a chamfered plinth,
 * with a quiet rest elevation mimicking central tension (d4/e5 raised, subtle
 * asymmetry). Moving the pointer across the board raises the hovered square and
 * its influence ring on continuous springs, shifts the bright edge stroke to
 * squares above half lift, and slides a 3 × 3 dot mark onto the active lid.
 *
 * Pattern: a continuous field on a real 4 × 4 chessboard slice. Ground-plane
 * hit test (never flickers), clamped falloff, rounded solids, one bright mark.
 */
const {
  Cam, clamp, facing, fit, prism, proj, rings, unproj, spring, stepS,
  flatDot, mk, place, pointer, put, register, disposer, solid,
} = HL;

const N = 4, CELL = 26, FOOT = 22.5, HMAX = 46, EXT = N * CELL, PB = 7;
const FILES = ["c", "d", "e", "f"];
const RANKS = ["6", "5", "4", "3"];

// Rest composition: asymmetric central pawn tension (d4 & e5 raised, c6 quiet).
const REST_H = [
  [5, 8, 12, 7],
  [9, 26, 17, 10],
  [11, 18, 22, 9],
  [6, 10, 8, 5],
];

const falloff = (u) =>
  u <= 0 ? 1 : u <= 0.45 ? 1 - (u / 0.45) * 0.62 : u <= 1 ? 0.38 - ((u - 0.45) / 0.55) * 0.25 : 0.13;

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  const C = Cam(45, 0.5, 1.84);
  fit(
    C,
    [
      [-8, -8, -PB],
      [EXT + 8, EXT + 8, -PB],
      [EXT + 8, -8, -PB],
      [-8, EXT + 8, -PB],
      [0, 0, HMAX * 0.72],
    ],
    200,
    168
  );
  const P = proj(C), front = facing(C);
  let R = value * CELL, over = null;

  const g = mk("g", {}, svg), tiles = [];
  const [pr, pi] = rings(-8, -8, EXT + 8, EXT + 8, 10, 2.2);
  put(solid(g), prism(P, front, pr, pi, -PB, 0));

  // Diagonal-by-diagonal from far corner (0,0) -> near corner (3,3) for honest paint order.
  for (let s = 0; s <= 2 * (N - 1); s++) {
    for (let i = 0; i < N; i++) {
      const j = s - i;
      if (j < 0 || j >= N) continue;
      const h0 = REST_H[j][i];
      const x0 = i * CELL + (CELL - FOOT) / 2;
      const y0 = j * CELL + (CELL - FOOT) / 2;
      const [ring, inner] = rings(x0, y0, x0 + FOOT, y0 + FOOT, 3.6, 1.2);
      const isDark = (i + j) % 2 === 1;
      tiles.push({
        i,
        j,
        isDark,
        h0,
        ring,
        inner,
        sp: spring(h0, { eps: 0.04 }),
        el: solid(g),
        drawn: NaN,
      });
    }
  }

  // Quiet corner pip inside dark squares on the lid so the 4x4 checkerboard reads without fills.
  const pips = tiles
    .filter((t) => t.isDark)
    .map((t) => {
      const dot = flatDot(g, C, 0.72, "dot off");
      return { tile: t, dot };
    });

  // Focal mark: 3x3 dots riding the active square (d5 at rest, or hovered square).
  const mark = mk("g", {}, g);
  const md = [];
  for (let k = 0; k < 9; k++) md.push(flatDot(mark, C, 0.65, k === 4 ? "dot" : "dot m"));

  const byKey = new Map();
  tiles.forEach((t) => byKey.set(t.i + "," + t.j, t));
  const peak = tiles.reduce((a, b) => (b.h0 > a.h0 ? b : a));
  let curMark = null, want = peak;

  function placePips() {
    for (const p of pips) {
      const t = p.tile;
      p.tile.el.g.after(p.dot);
      const h = Math.max(0.8, t.sp.x);
      place(p.dot, P((t.i + 0.5) * CELL, (t.j + 0.5) * CELL, h));
    }
  }

  function drawMark() {
    if (want !== curMark) {
      curMark = want;
      curMark.el.g.after(mark);
    }
    const cx = (curMark.i + 0.5) * CELL;
    const cy = (curMark.j + 0.5) * CELL;
    const h = Math.max(0.8, curMark.sp.x);
    md.forEach((el, k) => {
      place(el, P(cx + ((k % 3) - 1) * 4.2, cy + (Math.floor(k / 3) - 1) * 4.2, h));
    });
  }

  function drawTile(t) {
    const h = Math.max(0.8, t.sp.x);
    if (h === t.drawn) return;
    t.drawn = h;
    put(t.el, prism(P, front, t.ring, t.inner, 0, h));
    t.el.sil.classList.toggle("hi", t === want || h > HMAX * 0.62);
  }

  const B = register(stage, (dt) => {
    let moving = false;
    for (const t of tiles) {
      if (stepS(t.sp, dt)) moving = true;
      drawTile(t);
    }
    placePips();
    drawMark();
    return moving;
  });
  bag.add(B.unregister);

  function retarget() {
    for (const t of tiles) {
      if (!over) {
        t.sp.t = t.h0;
        continue;
      }
      const dx = (t.i + 0.5) * CELL - over[0];
      const dy = (t.j + 0.5) * CELL - over[1];
      t.sp.t = clamp(HMAX * falloff(Math.hypot(dx, dy) / R), 4, HMAX);
    }
    if (over) {
      const i = clamp(Math.floor(over[0] / CELL), 0, N - 1);
      const j = clamp(Math.floor(over[1] / CELL), 0, N - 1);
      want = byKey.get(i + "," + j);
      read.textContent = `${FILES[i]}${RANKS[j]}`;
    } else {
      want = peak;
      read.textContent = "rest";
    }
    B.wake();
  }

  bag.add(
    pointer(stage, {
      move: (p) => {
        over = unproj(C, p[0], p[1], 0);
        retarget();
      },
      leave: () => {
        over = null;
        retarget();
      },
    })
  );
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => {
      R = v * CELL;
      if (over) retarget();
    },
    destroy: bag.dispose,
  };
}

hairline({
  name: "center",
  means: "Sixteen central chessboard squares respond to the pointer as a tension field.",
  rules: [1, 3, 4, 5, 9],
  range: [1.1, 1.9, 3.0],
  tour: [[180, 145], [248, 178], [156, 200], null],
  mount,
});
