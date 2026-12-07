// Подготовка подложки: суша, озёра, реки, градусная сетка — уже в координатах экрана.
// Запускать только при смене проекции или рамки в data/views.json:  npm run geo
// Результат — geo/base.json, он хранится в репозитории, при выкладке не пересобирается.
//
// Источники: world-atlas (Natural Earth, суша 1:10 млн) и Natural Earth v5.1.2 (озёра, реки).
// Natural Earth — общественное достояние.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import * as topo from 'topojson-client';
import * as d3 from 'd3-geo';
import { makeProjection } from '../build/projection.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const views = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/views.json')));
const P = views.projection, W = P.width, H = P.height;

const proj = makeProjection(P);
proj.clipExtent([[-5, -5], [W + 5, H + 5]]);
const geoPath = d3.geoPath(proj);

// --- суша
const t = JSON.parse(fs.readFileSync(require.resolve('world-atlas/land-10m.json')));
const land = topo.feature(t, t.objects.land);
const rings = geoPath.digits(1)(land).slice(1).split('M');
// d3 при обрезке по рамке добавляет кольцо-прямоугольник во всю рамку: выкидываем его.
// Узнаём по размеру, а не по точной строке, чтобы фильтр пережил смену рамки.
const isFrame = r => {
  const n = r.replace(/Z$/, '').split('L').map(p => p.split(',').map(Number));
  const xs = n.map(p => p[0]), ys = n.map(p => p[1]);
  return n.length <= 6 && Math.min(...xs) <= -4.9 && Math.min(...ys) <= -4.9 && Math.max(...xs) >= W + 4.9 && Math.max(...ys) >= H + 4.9;
};
const kept = rings.filter(r => !isFrame(r));
if (rings.length - kept.length > 1) throw new Error('Отброшено больше одного кольца-рамки — проверьте фильтр');
const LAND = 'M' + kept.join('M');

// --- озёра и реки Natural Earth (скачиваются один раз в geo/.cache/)
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/';
async function ne(name) {
  const file = path.join(ROOT, 'geo/.cache', name);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    console.log('скачиваю', name);
    const r = await fetch(NE + name);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(file));
}
const LAKE_NAMES = ['Sea of Galilee', 'Dead Sea', 'Lake Van', 'Lake Urmia', 'Great Bitter Lake'];
const RIVER_NAMES = ['Jordan', 'Nile', 'Rosetta Branch', 'Damietta Branch', 'Tevere', 'Byk Menderes', 'Euphrates', 'Firat', 'Tigris', 'Dicle', 'Shatt al Arab'];
const lakes = (await ne('ne_10m_lakes.geojson')).features.filter(f => LAKE_NAMES.includes(f.properties.name));
const rivers = (await ne('ne_10m_rivers_lake_centerlines.geojson')).features
  .filter(f => f.geometry && RIVER_NAMES.includes(f.properties.name));
const LAKES = geoPath.digits(2)({ type: 'FeatureCollection', features: lakes });
const RIVERS = geoPath.digits(2)({ type: 'FeatureCollection', features: rivers });
const GRAT = geoPath.digits(1)(d3.geoGraticule().step([5, 5])());

const out = { projection: P, LAND, LAKES, RIVERS, GRAT };
fs.writeFileSync(path.join(ROOT, 'geo/base.json'), JSON.stringify(out) + '\n');
console.log('geo/base.json:', Math.round(fs.statSync(path.join(ROOT, 'geo/base.json')).size / 1024), 'КБ;',
  'колец суши', kept.length, '; озёр', lakes.length, '; рек', rivers.length);
