// Общая проекция для make-geo.mjs и build.mjs: всё берётся из data/views.json.
import * as d3 from 'd3-geo';

export function makeProjection(p) {
  if (p.type !== 'conicConformal') throw new Error(`Неизвестная проекция: ${p.type}`);
  // масштаб и сдвиг заданы явно: так карту можно достраивать по краям, не меняя уже нарисованного
  if (p.scale) return d3.geoConicConformal().parallels(p.parallels).rotate(p.rotate).scale(p.scale).translate(p.translate);
  const [l0, l1] = p.frame.lon, [a0, a1] = p.frame.lat;
  const ext = { type: 'Feature', geometry: { type: 'MultiPoint', coordinates: [[l0, a1], [l1, a1], [l0, a0], [l1, a0]] } };
  return d3.geoConicConformal().parallels(p.parallels).rotate(p.rotate).fitExtent([[0, 0], [p.width, p.height]], ext);
}

// прямоугольник на экране, охватывающий участок карты [долготы] × [широты]
// corners: true — только по четырём углам (так была вписана первая карта, вид «Всё Средиземноморье»)
export function boxOf(proj, { lon: [l0, l1], lat: [a0, a1], corners }) {
  const c = [[l0, a0], [l1, a0], [l0, a1], [l1, a1]];
  const pts = (corners ? c : [...c, [(l0 + l1) / 2, a1], [(l0 + l1) / 2, a0]]).map(p => proj(p));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return [x0, y0, x1 - x0, y1 - y0].map(v => +v.toFixed(1));
}
