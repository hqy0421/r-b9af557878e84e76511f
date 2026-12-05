// 沿线刻度的几何核心：所有位置都按“从起点实际走过的毫米数”计算，
// 跨折点时在相邻线段间连续累计，不按每段重新起算。

export const TICK_INTERVAL_LIMITS = Object.freeze({ min: 1, max: 100 });
export const TICK_MARK = Object.freeze({
  // 刻度是一道垂直于路线的短凸痕（毫米）。
  length: 3.2,
  width: 0.9,
  // 候选刻度中心距路线任一端点小于该净距时省掉，
  // 其余刻度仍严格落在 interval 的整数倍弧长上，绝不挪位。
  endClearance: 2,
  maxCount: 500,
});

const EPSILON = 1e-9;

export function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

// 返回弧长 distance 处的点位与所在线段方向角（弧度）。
// distance 会被夹到 [0, total]，保证编辑后的任意折点都能安全取样。
export function locateAlong(points, distance) {
  const total = polylineLength(points);
  let remaining = Math.min(Math.max(distance, 0), total);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < EPSILON) continue;
    if (remaining <= length || i === points.length - 1) {
      const t = length === 0 ? 0 : Math.min(1, remaining / length);
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
        segment: i - 1,
      };
    }
    remaining -= length;
  }
  const last = points.at(-1);
  return { x: last.x, y: last.y, angle: 0, segment: points.length - 2 };
}

function normalizeInterval(interval) {
  const value = Number(interval);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

// 生成应显示的刻度计划。
// 每道候选刻度位于距起点 k*interval 的实际弧长位置（k 从 1 开始）；
// 靠近两端（不足 TICK_MARK.endClearance 毫米）的候选省略，
// 保留下来的刻度距离读数始终等于 k*interval。
export function planTicks(points, interval, options = {}) {
  const step = normalizeInterval(interval);
  if (!step || !Array.isArray(points) || points.length < 2) return [];
  const endClearance = options.endClearance ?? TICK_MARK.endClearance;
  const maxCount = options.maxCount ?? TICK_MARK.maxCount;
  const total = polylineLength(points);
  if (total <= 0) return [];
  const ticks = [];
  for (let ordinal = 1; ordinal * step <= total + EPSILON; ordinal += 1) {
    const distance = Math.round(ordinal * step * 1e6) / 1e6;
    if (distance < endClearance - EPSILON || total - distance < endClearance - EPSILON) continue;
    const spot = locateAlong(points, distance);
    ticks.push({
      ordinal,
      distance,
      x: spot.x,
      y: spot.y,
      angle: spot.angle,
      // 刻度短痕垂直于当前所在线段的走向。
      dx: Math.cos(spot.angle + Math.PI / 2) * TICK_MARK.length / 2,
      dy: Math.sin(spot.angle + Math.PI / 2) * TICK_MARK.length / 2,
      width: TICK_MARK.width,
    });
    if (ticks.length >= maxCount) break;
  }
  return ticks;
}

// 把一道刻度展开成与场景 ink 同构的胶囊笔画（供校查与凸印稿共用）。
export function tickInk(tick) {
  const radius = tick.width / 2;
  return [{
    a: { x: tick.x - tick.dx, y: tick.y - tick.dy },
    b: { x: tick.x + tick.dx, y: tick.y + tick.dy },
    radius,
    tick: true,
    ordinal: tick.ordinal,
    distance: tick.distance,
  }];
}

export function tickReadout(tick) {
  return "第 " + tick.ordinal + " 道刻度 · 距起点 " + tick.distance.toFixed(2) + " 毫米";
}
