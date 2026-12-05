import { escapeText } from "../output/svg.mjs";
import { formatCells, LIMITS, SHAPES, SHAPE_LABELS } from "../model/document.mjs";
import { planTicks, tickReadout, TICK_INTERVAL_LIMITS } from "../geometry/ticks.mjs";

export function option(value, label, selected) {
  return '<option value="' + escapeText(value) + '"' + (value === selected ? " selected" : "") + '>' + escapeText(label) + '</option>';
}

export function field(name, label, value, type = "text") {
  const settings = type === "number" ? ' step="any"' : ' maxlength="250"';
  return '<label>' + label + '<input required name="' + name + '" type="' + type + '"' + settings
    + ' value="' + escapeText(value) + '"></label>';
}

const number = (name, label, value) => field(name, label, value, "number");
const shapeField = (options, value) => '<label>形状<select name="shape">'
  + options.map(shape => option(shape, SHAPE_LABELS[shape], value)).join("") + '</select></label>';
const cellText = cells => field("cells", "盲文点号（用空格分单元，0 为空）", formatCells(cells));

function tickSection(object, tickPick) {
  const intervalValue = object.tickInterval ?? "";
  const intervalInput = '<label>刻度间隔（毫米，留空则不设刻度）<input name="tickInterval" type="number"'
    + ' step="any" min="' + TICK_INTERVAL_LIMITS.min + '" max="' + TICK_INTERVAL_LIMITS.max
    + '" inputmode="decimal" value="' + escapeText(intervalValue) + '"></label>';
  if (!object.tickInterval) {
    return '<fieldset class="tick-fieldset"><legend>沿线刻度</legend>' + intervalInput
      + '<p class="hint">填好间隔并应用后，刻度从起点按实际走过的距离落位，跨过折点连续计数；'
      + '靠近两端的刻度自动省掉，其余刻度不挪位。</p></fieldset>';
  }
  const ticks = planTicks(object.points, object.tickInterval);
  if (!ticks.length) {
    return '<fieldset class="tick-fieldset"><legend>沿线刻度</legend>' + intervalInput
      + '<p class="hint">按当前线长和间隔没有可保留的刻度，请减小间隔或延长凸线。</p></fieldset>';
  }
  const pickedDistance = tickPick && tickPick.id === object.id ? tickPick.distance : null;
  const isPicked = tick => pickedDistance !== null && Math.abs(tick.distance - pickedDistance) < 1e-6;
  const buttons = ticks.map(tick => '<button type="button" class="tick-reading" data-tick-distance="' + tick.distance + '"'
    + ' aria-pressed="' + isPicked(tick) + '" aria-label="' + escapeText(tickReadout(tick)) + '">'
    + tick.ordinal + ' · ' + tick.distance.toFixed(1) + ' mm</button>').join("");
  const pickedTick = ticks.find(isPicked);
  const readout = pickedTick
    ? '<p id="tick-readout" class="tick-readout" role="status">' + escapeText(tickReadout(pickedTick)) + '</p>'
    : '<p id="tick-readout" class="tick-readout hint">点画板上的刻度，或点下面的序号，读取它离起点的距离。</p>';
  return '<fieldset class="tick-fieldset"><legend>沿线刻度</legend>' + intervalInput
    + '<p class="hint">共 ' + ticks.length + ' 道 · 按实际弧长跨折点续算，靠近两端的已省掉。</p>'
    + '<div class="tick-readings" role="group" aria-label="沿线刻度读数">' + buttons + '</div>' + readout + '</fieldset>';
}

function cellEditor(cells, current) {
  const position = '<label>当前单元<select id="cell-position">' + cells.map((mask, i) =>
    option(i, "第 " + (i + 1) + " 格 · " + formatCells([mask]), current)).join("") + '</select></label>';
  const dots = [1, 4, 2, 5, 3, 6].map(n => '<button type="button" data-dot="' + n
    + '" aria-label="第 ' + n + ' 点" aria-pressed="' + Boolean(cells[current] & (1 << (n - 1))) + '">' + n + '</button>').join("");
  return '<fieldset><legend>六点输入</legend>' + position + '<div class="dots">' + dots
    + '</div><div class="cell-controls"><button type="button" data-cell-action="insert"'
    + (cells.length >= LIMITS.cells ? ' disabled' : '') + '>插入一格</button><button type="button" data-cell-action="remove"'
    + (cells.length === 1 ? ' disabled' : '') + '>删除此格</button></div></fieldset>';
}

export function objectFields(object, cell, tickPick = null) {
  if (!object) return '<p class="hint">选中图元后可以编辑。</p>';
  const label = field("name", "对象名称", object.name);
  const coords = '<div class="fields">' + number("x", "X（毫米）", object.x)
    + number("y", "Y（毫米）", object.y) + '</div>';
  let fields;
  if (object.kind === "braille") {
    fields = coords + cellEditor(object.cells, cell) + cellText(object.cells);
  } else if (object.kind === "line") {
    const controls = object.points.map((p, i) => '<fieldset><legend>折点 ' + (i + 1) + '</legend><div class="fields">'
      + number("x" + i, "X（毫米）", p.x) + number("y" + i, "Y（毫米）", p.y) + '</div>'
      + (object.points.length > 2 ? '<button type="button" data-remove-vertex="' + i + '">删除折点</button>' : '') + '</fieldset>').join("");
    fields = '<label>线型<select name="pattern">' + option("solid", "实线", object.pattern)
      + option("dashed", "虚线", object.pattern) + '</select></label>' + number("width", "线宽（毫米）", object.width)
      + tickSection(object, tickPick)
      + controls + (object.points.length < LIMITS.vertices ? '<button type="button" data-add-vertex>追加折点</button>' : '');
  } else {
    fields = coords + shapeField(SHAPES, object.shape) + number("size", "触符大小（毫米）", object.size);
  }
  return label + fields + '<div class="actions"><button type="submit">应用图元修改</button>'
    + '<button id="remove-object" type="button">删除图元</button></div>';
}

export function legendFields(doc, active) {
  const entry = doc.legend.find(row => row.shape === active);
  if (!entry) return '<p class="hint">当前没有图例条目。</p>';
  return shapeField(SHAPES.filter(shape => shape === active || !doc.legend.some(row => row.shape === shape)), active)
    + field("label", "提示文字", entry.label) + cellText(entry.cells)
    + '<div class="actions"><button type="submit">应用图例</button><button type="button" id="remove-legend">删除条目</button></div>';
}

export function paperFields(doc) {
  return field("title", "图名", doc.title) + '<div class="fields">'
    + number("width", "纸宽（毫米）", doc.paper.width) + number("height", "纸高（毫米）", doc.paper.height)
    + number("margin", "页边（毫米）", doc.paper.margin) + number("gap", "图元净距（毫米）", doc.rules.gap)
    + '</div><button type="submit">应用页面设置</button>';
}
