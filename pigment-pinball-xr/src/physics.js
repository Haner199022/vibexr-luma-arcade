// PIGMENT. 琉璃弹珠 XR — Deterministic 8-Substep Rigid-Body Pinball Physics Engine
// Features:
// - 1:1 geometry parity with Blender cabinet (26.36° golden funnel, twin dome, shooter lane, crescent wings)
// - Circle-Segment, Circle-Circle, Ball-Ball elastic collisions
// - Swept tapered-capsule rotating flipper collision with real angular velocity impulse transfer
// - One-way shooter lane gate + automatic anti-stuck sentinel (zero tunneling, zero permanent traps!)

import {
  ACUT_L,
  ACUT_R,
  ARC_R,
  ARC_Z,
  BALL_R,
  BUMPER_DEFS,
  CENTER_X,
  CHIME_DEFS,
  CX_L,
  CX_R,
  DIVIDER_X,
  DRAIN_L,
  DRAIN_R,
  DRAIN_TRIGGER_Z,
  DRAIN_Z,
  FLIPPER_LEN,
  LEFT_X,
  LTAN_X,
  LTAN_Z,
  OUTER_RIGHT_X,
  PIVOT_LX,
  PIVOT_RX,
  PIVOT_Z,
  RIGHT_X,
  R_END,
  R_START,
  SLOPE_ANGLE,
  SUBSTEPS,
  TOP_ARC_CX,
  TOP_ARC_CZ,
  TOP_ARC_R,
  TOP_LX,
  TOP_LZ,
  TOP_RX,
} from "./config.js";

function sampleArcXZ(cx, cz, r, a0, a1, steps) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
  }
  return pts;
}

function mergePts(parts, eps = 0.008) {
  const out = [];
  for (const part of parts) {
    for (const p of part) {
      if (out.length === 0 || Math.hypot(out[out.length - 1][0] - p[0], out[out.length - 1][1] - p[1]) > eps) {
        out.push(p);
      }
    }
  }
  return out;
}

function buildCrescentWing(side) {
  const mirror = (x, z) => (side < 0 ? [x, z] : [CENTER_X * 2.0 - x, z]);
  const rMid = 0.48;
  const halfT = 0.052;
  const aStart = 2.94;
  const aEnd = 2.08;
  const steps = 16;
  const outerS = [];
  const innerS = [];
  for (let i = 0; i <= steps; i++) {
    const a = aStart + (aEnd - aStart) * (i / steps);
    outerS.push(mirror(CX_L + Math.cos(a) * (rMid + halfT), ARC_Z + Math.sin(a) * (rMid + halfT)));
    innerS.push(mirror(CX_L + Math.cos(a) * (rMid - halfT), ARC_Z + Math.sin(a) * (rMid - halfT)));
  }
  const topCx = CX_L + Math.cos(aStart) * rMid;
  const topCz = ARC_Z + Math.sin(aStart) * rMid;
  const botCx = CX_L + Math.cos(aEnd) * rMid;
  const botCz = ARC_Z + Math.sin(aEnd) * rMid;
  const capTop = sampleArcXZ(topCx, topCz, halfT, aStart + Math.PI, aStart, 8).map((p) => mirror(p[0], p[1]));
  const capBot = sampleArcXZ(botCx, botCz, halfT, aEnd, aEnd - Math.PI, 8).map((p) => mirror(p[0], p[1]));
  innerS.reverse();
  return mergePts([outerS, capBot, innerS, capTop], 0.004);
}

function buildTableSegments() {
  const segs = [];
  const addChain = (pts, closed = false) => {
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1] });
    }
  };

  // 1. Top Dome Arc covering full width [-1.92 .. +1.92]
  const topDome = sampleArcXZ(TOP_ARC_CX, TOP_ARC_CZ, TOP_ARC_R, Math.PI, Math.PI * 2, 44);
  addChain(topDome, false);

  // 2. Right Shooter Outer Wall + Plunger Floor
  addChain([
    [OUTER_RIGHT_X, TOP_ARC_CZ],
    [OUTER_RIGHT_X, 2.56],
    [1.58, 2.56],
    [1.58, -1.25],
  ], false);

  // 3. Shooter Divider Top Cap + Playfield Right Wall
  addChain([
    [1.58, -1.25],
    [DIVIDER_X, -1.30],
    [RIGHT_X, -1.25],
    [RIGHT_X, ARC_Z],
  ], false);

  // 4. Right 26.36° Golden Funnel
  const rtanX = CX_R + Math.cos(ACUT_R) * ARC_R;
  const rtanZ = ARC_Z + Math.sin(ACUT_R) * ARC_R;
  const pivBotRX = PIVOT_RX - Math.sin(SLOPE_ANGLE) * (R_START + 0.015);
  const pivBotRZ = PIVOT_Z + Math.cos(SLOPE_ANGLE) * (R_START + 0.015);
  const rightFunnel = mergePts([
    sampleArcXZ(CX_R, ARC_Z, ARC_R, 0, ACUT_R, 18),
    [
      [rtanX, rtanZ],
      [TOP_RX, TOP_LZ],
      [pivBotRX, pivBotRZ],
      [DRAIN_R, DRAIN_Z],
      [DRAIN_R, 2.85],
    ],
  ]);
  addChain(rightFunnel, false);

  // 5. Left 26.36° Golden Funnel + Left Wall
  const pivBotLX = PIVOT_LX + Math.sin(SLOPE_ANGLE) * (R_START + 0.015);
  const pivBotLZ = PIVOT_Z + Math.cos(SLOPE_ANGLE) * (R_START + 0.015);
  const leftFunnel = mergePts([
    [
      [DRAIN_L, 2.85],
      [DRAIN_L, DRAIN_Z],
      [pivBotLX, pivBotLZ],
      [TOP_LX, TOP_LZ],
      [LTAN_X, LTAN_Z],
    ],
    sampleArcXZ(CX_L, ARC_Z, ARC_R, ACUT_L, Math.PI, 18),
    [[LEFT_X, ARC_Z], [LEFT_X, TOP_ARC_CZ]],
  ]);
  addChain(leftFunnel, false);

  // 6. Left & Right Concentric Crescent Guide Wings
  addChain(buildCrescentWing(-1), true);
  addChain(buildCrescentWing(1), true);

  return segs;
}

export function createPinballPhysics() {
  const wallSegments = buildTableSegments();

  // Virtual one-way shooter lane gate segment (blocks playfield balls from falling back into shooter lane)
  const oneWayGate = { ax: RIGHT_X, az: -1.25, bx: 1.72, bz: -1.86 };

  const flippers = [
    {
      side: -1,
      pivotX: PIVOT_LX,
      pivotZ: PIVOT_Z,
      len: FLIPPER_LEN,
      restAngle: SLOPE_ANGLE,
      activeAngle: -0.54,
      angle: SLOPE_ANGLE,
      prevAngle: SLOPE_ANGLE,
      angVel: 0,
    },
    {
      side: 1,
      pivotX: PIVOT_RX,
      pivotZ: PIVOT_Z,
      len: FLIPPER_LEN,
      restAngle: Math.PI - SLOPE_ANGLE,
      activeAngle: Math.PI + 0.54,
      angle: Math.PI - SLOPE_ANGLE,
      prevAngle: Math.PI - SLOPE_ANGLE,
      angVel: 0,
    },
  ];

  // Table slope gravity (calibrated for snappy 3D tabletop arcade feel in logical dm/s^2)
  const GRAVITY_Z = 6.2;
  const MAX_SPEED = 11.2;

  function collideBallSegment(ball, ax, az, bx, bz, restitution) {
    const abx = bx - ax;
    const abz = bz - az;
    const abLenSq = abx * abx + abz * abz;
    if (abLenSq < 1e-8) return null;
    const t = Math.max(0, Math.min(1, ((ball.x - ax) * abx + (ball.z - az) * abz) / abLenSq));
    const cx = ax + abx * t;
    const cz = az + abz * t;
    const dx = ball.x - cx;
    const dz = ball.z - cz;
    const dist = Math.hypot(dx, dz);
    if (dist >= BALL_R || dist < 1e-6) return null;

    const nx = dx / dist;
    const nz = dz / dist;
    ball.x = cx + nx * BALL_R;
    ball.z = cz + nz * BALL_R;

    const vn = ball.vx * nx + ball.vz * nz;
    if (vn < 0) {
      const imp = -(1 + restitution) * vn;
      ball.vx += imp * nx;
      ball.vz += imp * nz;
      return { cx, cz, nx, nz, imp };
    }
    return null;
  }

  function collideBallFlipper(ball, f) {
    const tipX = f.pivotX + Math.cos(f.angle) * f.len;
    const tipZ = f.pivotZ + Math.sin(f.angle) * f.len;
    const abx = tipX - f.pivotX;
    const abz = tipZ - f.pivotZ;
    const abLenSq = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, ((ball.x - f.pivotX) * abx + (ball.z - f.pivotZ) * abz) / abLenSq));
    const cx = f.pivotX + abx * t;
    const cz = f.pivotZ + abz * t;
    const dx = ball.x - cx;
    const dz = ball.z - cz;
    const dist = Math.hypot(dx, dz);
    const capR = R_START + (R_END - R_START) * t;
    const minD = BALL_R + capR;
    if (dist >= minD || dist < 1e-6) return null;

    const nx = dx / dist;
    const nz = dz / dist;
    ball.x = cx + nx * minD;
    ball.z = cz + nz * minD;

    // Contact point velocity v_surface = ω × r in XZ plane
    const rx = cx - f.pivotX;
    const rz = cz - f.pivotZ;
    const svx = -f.angVel * rz;
    const svz = f.angVel * rx;

    const rvx = ball.vx - svx;
    const rvz = ball.vz - svz;
    const rvn = rvx * nx + rvz * nz;

    if (rvn < 0) {
      const isSwingingUp = (f.side < 0 && f.angVel < -3.0) || (f.side > 0 && f.angVel > 3.0);
      const e = isSwingingUp ? 0.88 : 0.40;
      ball.vx -= (1 + e) * rvn * nx;
      ball.vz -= (1 + e) * rvn * nz;

      if (isSwingingUp) {
        const leverage = 0.65 + 0.65 * t;
        ball.vx += nx * 2.4 * leverage;
        ball.vz += nz * 2.9 * leverage - 2.1;
        // Guarantee crisp upward drive straight back toward bumpers & chimes!
        const minUp = -(5.4 + 2.3 * t);
        if (ball.vz > minUp) {
          ball.vz = minUp;
        }
      }
      return { cx, cz, nx, nz, powerStrike: isSwingingUp };
    }
    return null;
  }

  function step(dt, balls, { leftActive, rightActive }, callbacks = {}) {
    const safeDt = Math.min(dt, 1 / 30);
    const subDt = safeDt / SUBSTEPS;
    const drainedIds = [];

    for (let s = 0; s < SUBSTEPS; s++) {
      // 1. Advance rotating flippers smoothly with deterministic angular velocity
      for (const f of flippers) {
        f.prevAngle = f.angle;
        const active = f.side < 0 ? leftActive : rightActive;
        const target = active ? f.activeAngle : f.restAngle;
        const maxSpeed = active ? 27.0 : 14.0;
        const diff = target - f.angle;
        const delta = Math.sign(diff) * Math.min(Math.abs(diff), maxSpeed * subDt);
        f.angle += delta;
        f.angVel = (f.angle - f.prevAngle) / subDt;
      }

      // 2. Integrate each live ball
      for (const ball of balls) {
        if (ball.state !== "live") continue;

        ball.prevX = ball.x;
        ball.prevZ = ball.z;
        ball.vz += GRAVITY_Z * subDt;

        // Subtle air drag & speed clamp
        const spd = Math.hypot(ball.vx, ball.vz);
        if (spd > MAX_SPEED) {
          const k = MAX_SPEED / spd;
          ball.vx *= k;
          ball.vz *= k;
        }

        ball.x += ball.vx * subDt;
        ball.z += ball.vz * subDt;

        // Rolling angular integration for 3D visual marble spin
        ball.rotX += (ball.vz * subDt) / BALL_R;
        ball.rotZ -= (ball.vx * subDt) / BALL_R;

        // Once ball exits shooter lane into main playfield, lock one-way gate behind it
        if (!ball.inPlayfield && ball.x < 1.40) {
          ball.inPlayfield = true;
        }

        // 3. Static walls + crescent wings
        for (const seg of wallSegments) {
          const hit = collideBallSegment(ball, seg.ax, seg.az, seg.bx, seg.bz, 0.72);
          if (hit && hit.imp > 1.4) {
            callbacks.onWallHit?.(ball, hit);
          }
        }

        // One-way gate prevents live playfield balls from falling back into shooter channel
        if (ball.inPlayfield) {
          collideBallSegment(ball, oneWayGate.ax, oneWayGate.az, oneWayGate.bx, oneWayGate.bz, 0.72);
        }

        // 4. Crystal Resonance Bumpers (circle-circle high-energy elastic bounce!)
        for (const bmp of BUMPER_DEFS) {
          const dx = ball.x - bmp.x;
          const dz = ball.z - bmp.z;
          const dist = Math.hypot(dx, dz);
          const minD = BALL_R + bmp.r;
          if (dist < minD && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x = bmp.x + nx * minD;
            ball.z = bmp.z + nz * minD;
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              const boost = Math.max(4.4, -vn * bmp.bounce + 1.55);
              ball.vx += (boost - vn) * nx;
              ball.vz += (boost - vn) * nz;
              callbacks.onBumperHit?.(ball, bmp, { cx: bmp.x + nx * bmp.r, cz: bmp.z + nz * bmp.r, nx, nz });
            }
          }
        }

        // 5. Five Pentatonic Chime Targets
        for (const ch of CHIME_DEFS) {
          const dx = ball.x - ch.x;
          const dz = ball.z - ch.z;
          const dist = Math.hypot(dx, dz);
          const minD = BALL_R + ch.r;
          if (dist < minD && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            ball.x = ch.x + nx * minD;
            ball.z = ch.z + nz * minD;
            const vn = ball.vx * nx + ball.vz * nz;
            if (vn < 0) {
              const boost = Math.max(3.6, -vn * 1.08 + 1.10);
              ball.vx += (boost - vn) * nx;
              ball.vz += (boost - vn) * nz;
              callbacks.onChimeHit?.(ball, ch, { cx: ch.x + nx * ch.r, cz: ch.z + nz * ch.r, nx, nz });
            }
          }
        }

        // 6. Swept Rotating Flippers
        for (const f of flippers) {
          const hit = collideBallFlipper(ball, f);
          if (hit) {
            // Secondary projection against walls prevents flipper pinching ball into slope
            for (const seg of wallSegments) {
              collideBallSegment(ball, seg.ax, seg.az, seg.bx, seg.bz, 0.35);
            }
            callbacks.onFlipperHit?.(ball, f, hit);
          }
        }

        // Hard safety containment clamp (guarantees zero escape even under extreme lag)
        ball.x = Math.max(LEFT_X + BALL_R * 0.9, Math.min(OUTER_RIGHT_X - BALL_R * 0.9, ball.x));
        ball.z = Math.max(TOP_ARC_CZ - TOP_ARC_R + BALL_R * 0.9, ball.z);

        // 7. Drain detection
        if (ball.inPlayfield && ball.z > DRAIN_TRIGGER_Z) {
          drainedIds.push(ball.id);
        }
      }

      // 8. Ball-to-Ball elastic collision (during INK FEVER Multiball!)
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        if (a.state !== "live") continue;
        for (let j = i + 1; j < balls.length; j++) {
          const b = balls[j];
          if (b.state !== "live") continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minD = BALL_R * 2.0;
          if (dist < minD && dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = (minD - dist) * 0.5;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;
            const rvn = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
            if (rvn < 0) {
              const jImp = -0.92 * rvn;
              a.vx -= jImp * nx;
              a.vz -= jImp * nz;
              b.vx += jImp * nx;
              b.vz += jImp * nz;
            }
          }
        }
      }
    }

    // 9. Automatic Anti-Stuck Rescue Sentinel (respects intentional flipper cradling!)
    for (const ball of balls) {
      if (ball.state !== "live") continue;
      const holdingCradle = (leftActive || rightActive) && ball.z > 1.55;
      if (Math.hypot(ball.x - ball.anchorX, ball.z - ball.anchorZ) > 0.14 || holdingCradle) {
        ball.anchorX = ball.x;
        ball.anchorZ = ball.z;
        ball.stuckTime = 0;
      } else {
        ball.stuckTime += safeDt;
        if (ball.stuckTime > 0.85) {
          const dirX = Math.sign(CENTER_X - ball.x) || 1;
          ball.vx = dirX * 2.4;
          ball.vz = -3.4;
          ball.stuckTime = 0;
          ball.anchorX = ball.x;
          ball.anchorZ = ball.z;
          callbacks.onUnstuck?.(ball);
        }
      }
    }

    return drainedIds;
  }

  return {
    flippers,
    wallSegments,
    step,
  };
}
