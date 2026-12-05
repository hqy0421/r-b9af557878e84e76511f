import assert from "node:assert/strict";
import test from "node:test";
import { waterCycle } from "../fixtures/water-cycle.mjs";
import { validate } from "../src/model/document.mjs";
import { planTicks, polylineLength, locateAlong, tickReadout } from "../src/geometry/ticks.mjs";
import { buildScene } from "../src/geometry/scene.mjs";
import { inspectPage } from "../src/preflight/check.mjs";
import { exportSheet, svgPage } from "../src/output/svg.mjs";
import { objectFields } from "../src/editor/forms.mjs";
import { decodeDraft, encodeDraft } from "../src/storage/drafts.mjs";

const p = (x, y) => ({ x, y });
const lineObject = (overrides = {}) => ({
  id: "route", kind: "line", name: "长路线", width: 1.4, pattern: "solid",
  points: [p(20, 30), p(25, 30), p(25, 40)], ...overrides,
});
const documentWith = (...objects) => ({ ...waterCycle(), legend: [], rules: { gap: 3 }, objects });
const ticksOf = doc => buildScene(doc).groups.find(group => group.id === "route").ticks;

test("刻度按实际弧长跨折点续算，读数是距起点的真实走过距离", () => {
  const points = [p(20, 30), p(25, 30), p(25, 40)]; // 5 + 10 = 15 mm
  assert.equal(polylineLength(points), 15);
  const ticks = planTicks(points, 5);
  assert.deepEqual(ticks.map(t => [t.ordinal, t.distance]), [[1, 5], [2, 10]]);
  assert.deepEqual(ticks.map(t => [t.x, t.y]), [[25, 30], [25, 35]]);
  // d=5 正好落在折点：边界按到达段（水平走向）定向，刻度短痕垂直于它，
  // 因而在折点处是一道竖直短痕（与离开的竖段同向十字相交）。
  assert.ok(Math.abs(ticks[0].angle) < 1e-9);
  assert.ok(Math.abs(ticks[0].dx) < 1e-9 && Math.abs(Math.abs(ticks[0].dy) - 1.6) < 1e-9);
  // d=10 位于竖段中部，刻度短痕水平。
  assert.ok(Math.abs(ticks[1].angle - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(ticks[1].dy) < 1e-9 && Math.abs(Math.abs(ticks[1].dx) - 1.6) < 1e-9);
  assert.equal(tickReadout(ticks[1]), "第 2 道刻度 · 距起点 10.00 毫米");
  // 弧长取样在折点前后连续。
  assert.deepEqual([locateAlong(points, 4.9).x, locateAlong(points, 5.1).x], [24.9, 25]);
  assert.equal(locateAlong(points, 99).y, 40); // 越界夹到终点
});

test("靠近两端的候选刻度省掉，保留的刻度不挪位", () => {
  // 长 11 mm、间隔 10：唯一候选距末端 1 mm，属于靠近端，省掉。
  assert.deepEqual(planTicks([p(0, 0), p(11, 0)], 10), []);
  // 长 12 mm：候选距两端均为 10 与 2（恰在净距边界），保留在 10 mm 处。
  const boundary = planTicks([p(0, 0), p(12, 0)], 10);
  assert.deepEqual(boundary.map(t => t.distance), [10]);
  // 间隔 1 mm：距起点 1 mm 的第一道与距末端不足 2 mm 的尾道省略，
  // 其余全部严格落在 2..28 的整数毫米倍数上。
  const dense = planTicks([p(0, 0), p(30, 0)], 1);
  assert.deepEqual(dense.map(t => t.distance), Array.from({ length: 27 }, (_, i) => i + 2));
  assert.ok(dense.every(t => Math.abs(t.x - t.distance) < 1e-9));
});

test("改折点后刻度位置与读数随实际线长重算，旧刻度不重新分配", () => {
  const before = documentWith(lineObject({
    tickInterval: 5, points: [p(20, 30), p(30, 30), p(30, 40)],
  })); // 两段各 10 mm，全长 20 mm
  const beforeTicks = ticksOf(before);
  assert.deepEqual(beforeTicks.map(t => [t.distance, t.x, t.y]), [
    [5, 25, 30], [10, 30, 30], [15, 30, 35],
  ]); // d=20 落在终点，按端省规则不生成
  // 把折点右移 2 mm：第一段变成 12 mm，全长 22 mm。
  const after = documentWith(lineObject({
    tickInterval: 5, points: [p(20, 30), p(32, 30), p(32, 40)],
  }));
  const afterTicks = ticksOf(after);
  // 距离读数始终是 interval 的整数倍；位置沿新折线重算，没有按新总长均分挪位。
  assert.deepEqual(afterTicks.map(t => t.distance), [5, 10, 15, 20]);
  assert.deepEqual(afterTicks.map(t => [Math.round(t.x * 100) / 100, Math.round(t.y * 100) / 100]), [
    [25, 30], [30, 30], [32, 33], [32, 38],
  ]);
  // 同一道 d=15 的刻度从旧位置 (30,35) 移到新线的 (32,33)。
  const moved = afterTicks.find(t => t.distance === 15);
  assert.equal(moved.x, 32);
  assert.equal(moved.y, 33);
  // 线变长后，原来贴终点被省掉的 d=20 现在距末端 2 mm，按规则保留。
  assert.ok(afterTicks.some(t => t.distance === 20));
});

test("刻度作为真实凸痕进入净距校查，改折点后问题随之变化", () => {
  const route = lineObject({ id: "route", width: 1.4, tickInterval: 10, points: [p(20, 40), p(120, 40)] });
  const label = { id: "label", kind: "braille", name: "读数点", x: 80, y: 45.5, cells: [1] };
  // 没有刻度时，主线与该点净距约 4.05 mm，满足 3 mm 要求。
  const withoutTicks = documentWith(lineObject({ id: "route", width: 1.4, points: [p(20, 40), p(120, 40)] }), label);
  assert.deepEqual(inspectPage(withoutTicks, buildScene(withoutTicks)).filter(i => i.code === "gap"), []);
  // d=60 的刻度正在 (80,40)，垂直短痕下端到盲文点约 2.70 mm，触发净距问题。
  const withTicks = documentWith(route, label);
  const issues = inspectPage(withTicks, buildScene(withTicks));
  const gap = issues.find(i => i.code === "gap" && i.ids.includes("route") && i.ids.includes("label"));
  assert.ok(gap, "刻度应当参与图元间净距校查：" + issues.map(i => i.message).join("；"));
  assert.ok(gap.distance > 2.6 && gap.distance < 2.8, "实测净距应约 2.70 mm，实际 " + gap.distance);
  // 把折线改弯，刻度离开该盲文点，净距提示应消失或改变。
  const rerouted = documentWith(
    lineObject({ id: "route", width: 1.4, tickInterval: 10, points: [p(20, 40), p(20, 20), p(120, 20)] }), label);
  const rerouteIssues = inspectPage(rerouted, buildScene(rerouted));
  assert.ok(!rerouteIssues.some(i => i.code === "gap" && i.ids.includes("label")));
});

test("正式凸印 SVG 包含刻度凸痕且不带编辑层；画板 SVG 带读数靶点", () => {
  const doc = documentWith(lineObject({ tickInterval: 10, points: [p(20, 40), p(120, 40)] }));
  assert.deepEqual(inspectPage(doc, buildScene(doc)), []);
  const sheet = exportSheet(doc);
  // d=60 的刻度：中心 (80,40)，垂直短痕 (80,38.4)-(80,41.6)，宽 0.9。
  assert.match(sheet, /<line x1="80" y1="38\.4" x2="80" y2="41\.6" stroke-width="0\.9"\/>/u);
  assert.doesNotMatch(sheet, /data-tick-distance|tick-hit|tick-readout-label/u);
  const board = svgPage(doc.title, buildScene(doc), { editor: true, tickPick: { id: "route", distance: 60 } });
  assert.match(board, /data-tick-distance="60"/u);
  assert.match(board, /第 6 道刻度 · 距起点 60\.00 毫米/u);
  assert.match(board, /class="tick-picked"/u);
  assert.match(board, /60\.0 mm/u);
  // 未选中任何刻度时不渲染选中标记。
  const boardPlain = svgPage(doc.title, buildScene(doc), { editor: true });
  assert.doesNotMatch(boardPlain, /tick-picked|tick-readout-label/u);
});

test("折线表单提供间隔输入与每道刻度的读数按钮，并反映选中读数", () => {
  const object = lineObject({ tickInterval: 10, points: [p(20, 40), p(120, 40)] });
  const form = objectFields(object, 0, null);
  assert.match(form, /name="tickInterval"[^>]*value="10"/u);
  assert.match(form, /data-tick-distance="60"[^>]*aria-label="第 6 道刻度 · 距起点 60\.00 毫米"/u);
  assert.match(form, /共 9 道/u);
  const picked = objectFields(object, 0, { id: "route", distance: 60 });
  assert.match(picked, /id="tick-readout"[^>]*>第 6 道刻度 · 距起点 60\.00 毫米<\/p>/u);
  assert.match(picked, /data-tick-distance="60"[^>]*aria-pressed="true"/u);
  const off = objectFields(lineObject({ tickInterval: undefined }), 0, null);
  assert.match(off, /name="tickInterval"/u);
  assert.doesNotMatch(off, /tick-reading/u);
});

test("刻度间隔随工作稿校验与 JSON 转交保留，非法间隔被拒绝", () => {
  const doc = documentWith(lineObject({ tickInterval: 12 }));
  assert.equal(validate(doc).objects[0].tickInterval, 12);
  assert.deepEqual(decodeDraft(encodeDraft(doc)).objects[0], doc.objects[0]);
  assert.throws(() => validate(documentWith(lineObject({ tickInterval: 0 }))), /刻度间隔/u);
  assert.throws(() => validate(documentWith(lineObject({ tickInterval: 250 }))), /刻度间隔/u);
  assert.throws(() => validate(documentWith(lineObject({ tickInterval: 0.4 }))), /刻度间隔/u);
  // 过密刻度触发数量上限，而不是生成上万道。
  assert.throws(() => validate(documentWith(lineObject({
    tickInterval: 1, points: [p(0, 0), p(501, 0)],
  }))), /刻度数量/u);
  // 旧工作稿没有 tickInterval 字段仍可读取。
  const legacy = waterCycle();
  assert.doesNotThrow(() => validate(legacy));
  assert.equal(legacy.objects[2].tickInterval, undefined);
});
