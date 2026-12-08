// Сборка сайта map.jesusway.school:  npm run build
//  1. читает data/ и проверяет данные (ошибки — по-русски, с именем файла);
//  2. проецирует координаты [долгота, широта] в координаты карты;
//  3. вставляет данные в src/atlas.html и пишет готовый сайт в site/.
// Подложка (суша, реки, озёра) берётся готовой из geo/base.json — см. geo/make-geo.mjs.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { makeProjection, boxOf } from './projection.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const errors = [];
const err = (file, msg) => errors.push(`  ${file}: ${msg}`);

function readJson(file) {
  try { return JSON.parse(rd(file)); }
  catch (e) { err(file, `не читается как JSON — ${e.message}`); return null; }
}

// ---------- чтение
const views = readJson('data/views.json');
const places = readJson('data/places.json');
const order = readJson('data/books/index.json');
const epochs = readJson('data/epochs.json');
const routeFiles = fs.readdirSync(path.join(ROOT, 'data/routes')).filter(f => f.endsWith('.json') && f !== 'christ.json').sort();
const routeSets = routeFiles.map(f => [`data/routes/${f}`, readJson(`data/routes/${f}`)]);
const christ = readJson('data/routes/christ.json');
const terr = readJson('data/regions/palestine-30.json');
const base = readJson('geo/base.json');
const areaFiles = fs.readdirSync(path.join(ROOT, 'data/regions')).filter(f => f.endsWith('.json') && f !== 'palestine-30.json').sort();
const areaSets = areaFiles.map(f => [`data/regions/${f}`, readJson(`data/regions/${f}`)]);
const atlasSrc = rd('src/atlas.html');
if (errors.length) fail();

// ---------- проверка
const P = views.projection;
const [L0, L1] = P.frame.lon, [A0, A1] = P.frame.lat;
const isPt = v => Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && isFinite(n));
const inFrame = ([lo, la]) => lo >= L0 && lo <= L1 && la >= A0 && la <= A1;
const checkPt = (file, where, v) => {
  if (!isPt(v)) err(file, `${where}: координаты должны быть [долгота, широта], сейчас ${JSON.stringify(v)}`);
  else if (!inFrame(v)) err(file, `${where}: точка ${JSON.stringify(v)} за рамкой карты (долгота ${L0}…${L1}, широта ${A0}…${A1}); не перепутаны ли долгота и широта?`);
};
const unknownKeys = (file, where, obj, allowed) => {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(file, `${where}: неизвестное поле «${k}» (допустимы: ${allowed.join(', ')})`);
};
const str = v => typeof v === 'string' && v.trim() !== '';

const SIDE = { right: 'r', left: 'l', top: 't', bottom: 'b', 'top-right': 'tr', 'bottom-right': 'br', 'top-left': 'tl', 'bottom-left': 'bl' };
const TYPES = { region: 'r', feature: 'p', sea: 'sea' };
const F = 'data/places.json';
for (const [id, p] of Object.entries(places)) {
  const w = `место «${id}»`;
  if (!/^[a-z0-9_]+$/.test(id)) err(F, `${w}: в имени-ключе только латинские строчные буквы, цифры и «_»`);
  unknownKeys(F, w, p, ['name', 'lonlat', 'type', 'view', 'label', 'key', 'on_land', 'note', 'epochs', 'background']);
  if (p.background !== undefined && (p.background !== false || p.type !== 'region')) err(F, `${w}: background: false бывает только у type: region — подпись видна, лишь когда место выбрано`);
  if (p.epochs !== undefined && (!Array.isArray(p.epochs) || !p.epochs.every(e => epochs[e]))) err(F, `${w}: epochs — список эпох из data/epochs.json: ${Object.keys(epochs).join(', ')}`);
  if (!str(p.name)) err(F, `${w}: нет названия (name)`);
  checkPt(F, w, p.lonlat);
  if (p.type !== undefined && !TYPES[p.type]) err(F, `${w}: type может быть ${Object.keys(TYPES).join(', ')} или отсутствовать (город)`);
  if (p.view !== undefined && !['pal', 'med'].includes(p.view)) err(F, `${w}: view может быть pal или med`);
  const pb = views.boxes.pal;
  if (p.view === 'pal' && p.type !== 'sea' && isPt(p.lonlat) &&
      !(p.lonlat[0] >= pb.lon[0] - 1 && p.lonlat[0] <= pb.lon[1] + 1 && p.lonlat[1] >= pb.lat[0] - 1 && p.lonlat[1] <= pb.lat[1] + 1))
    err(F, `${w}: помечено view: pal, но точка ${JSON.stringify(p.lonlat)} далеко от Палестины; не перепутаны ли долгота и широта?`);
  if (p.type === 'sea' && !p.view) err(F, `${w}: у моря нужно view — pal (подпись на виде Палестины) или med (на виде Средиземноморья)`);
  if (p.type !== 'sea' && p.view === 'med') err(F, `${w}: view: med бывает только у морей; у мест вне Палестины view просто не пишется`);
  if (p.label !== undefined && !SIDE[p.label]) err(F, `${w}: label может быть ${Object.keys(SIDE).join(', ')}`);
  if (p.key !== undefined && ![1, 2].includes(p.key)) err(F, `${w}: key может быть 1 (главная подпись) или 2 (важная)`);
  if (p.on_land !== undefined && (p.on_land !== true || p.type !== 'feature')) err(F, `${w}: on_land: true бывает только у type: feature`);
  if (p.note !== undefined && !str(p.note)) err(F, `${w}: note должно быть текстом`);
}

// книги
const BF = 'data/books/index.json';
const bookFiles = fs.readdirSync(path.join(ROOT, 'data/books')).filter(f => f.endsWith('.json') && f !== 'index.json').map(f => f.slice(0, -5));
if (!Array.isArray(order)) err(BF, 'должен быть список имён книг по порядку: ["mt", "mk", …]');
else {
  const seen = new Set();
  for (const id of order) { if (seen.has(id)) err(BF, `книга «${id}» указана дважды`); seen.add(id); if (!bookFiles.includes(id)) err(BF, `нет файла data/books/${id}.json`); }
  for (const f of bookFiles) if (!seen.has(f)) err(BF, `файл data/books/${f}.json есть, но книги «${f}» нет в списке — добавьте её на нужное место`);
}
const books = (Array.isArray(order) ? order : []).filter(id => bookFiles.includes(id)).map(id => {
  const file = `data/books/${id}.json`, b = readJson(file);
  if (!b) return null;
  unknownKeys(file, 'книга', b, ['id', 'group', 'name', 'epoch', 'view', 'frame', 'routes', 'items']);
  if (b.frame !== undefined && !(views.boxes || {})[b.frame]) err(file, `frame «${b.frame}» — нет такого участка в data/views.json`);
  if (b.epoch !== undefined && !epochs[b.epoch]) err(file, `эпоха «${b.epoch}» не описана в data/epochs.json`);
  if (b.id !== id) err(file, `id внутри файла («${b.id}») должен совпадать с именем файла («${id}»)`);
  if (!str(b.group)) err(file, 'нет раздела (group), например «Евангелия»');
  if (!str(b.name)) err(file, 'нет названия книги (name)');
  if (!['pal', 'med'].includes(b.view)) err(file, 'view должно быть pal или med');
  if (b.routes !== undefined && b.routes !== true) err(file, 'routes может быть только true');
  if (!Array.isArray(b.items) || !b.items.length) err(file, 'нет списка мест (items)');
  (b.items || []).forEach((it, i) => {
    const w = `место №${i + 1}`;
    unknownKeys(file, w, it, ['place', 'ref', 'text', 'role']);
    if (!places[it.place]) err(file, `${w}: места «${it.place}» нет в data/places.json`);
    else if (places[it.place].type === 'sea') err(file, `${w}: «${it.place}» — подпись моря, её нельзя отмечать в книге`);
    if (!str(it.ref)) err(file, `${w}: нет ссылки на стих (ref)`);
    if (!str(it.text)) err(file, `${w}: нет пояснения (text)`);
    if (it.role !== undefined && !['to', 'fr'].includes(it.role)) err(file, `${w}: role может быть to (кому) или fr (откуда)`);
  });
  return b;
}).filter(Boolean);

// маршруты (routes/*.json, кроме christ.json): у каждого файла своя эпоха
const wps = {}, journeys = {};
for (const [PF, rs] of routeSets) {
  if (!rs) continue;
  unknownKeys(PF, 'файл', rs, ['epoch', 'journeys', 'waypoints']);
  if (!epochs[rs.epoch]) err(PF, `нужна эпоха (epoch) из data/epochs.json: ${Object.keys(epochs).join(', ')}`);
  for (const [id, v] of Object.entries(rs.waypoints || {})) {
    if (places[id]) err(PF, `точка-поворот «${id}» совпадает по имени с местом из places.json`);
    if (wps[id]) err(PF, `точка-поворот «${id}» уже есть в другом файле маршрутов`);
    checkPt(PF, `точка «${id}»`, v); wps[id] = v;
  }
  for (const [id, j] of Object.entries(rs.journeys || {})) {
    if (journeys[id]) err(PF, `маршрут «${id}» уже есть в другом файле`);
    journeys[id] = { ...j, ep: rs.epoch, file: PF };
  }
}
for (const [id, j] of Object.entries(journeys)) {
  const w = `маршрут «${id}»`, PF = j.file;
  unknownKeys(PF, w, j, ['name', 'stops', 'ep', 'file']);
  if (!str(j.name)) err(PF, `${w}: нет названия`);
  if (!Array.isArray(j.stops) || j.stops.length < 2) err(PF, `${w}: нужно хотя бы две остановки`);
  for (const s of j.stops || []) if (!wps[s] && (!places[s] || places[s].type)) err(PF, `${w}: остановки «${s}» нет ни среди городов places.json, ни в waypoints`);
  if (!new RegExp(`--${id}:`).test(atlasSrc)) err(PF, `${w}: для него нет цвета --${id} в src/atlas.html (это правка программы)`);
}

// пути Христа и области
const CF = 'data/routes/christ.json', TF = 'data/regions/palestine-30.json';
for (const k of ['cr_sam', 'cr_per']) if (!christ[k]) err(CF, `нет пути «${k}» — его ждёт программа`);
for (const [k, pts] of Object.entries(christ)) (Array.isArray(pts) ? pts : []).forEach((v, i) => checkPt(CF, `путь «${k}», точка ${i + 1}`, v));
for (const k of ['pilate', 'antipas', 'philip', 'decap']) if (!terr.areas?.[k]) err(TF, `нет области «${k}» — её ждёт программа`);
for (const [k, polys] of Object.entries(terr.areas || {})) polys.forEach((poly, i) => poly.forEach((v, n) => checkPt(TF, `область «${k}», контур ${i + 1}, точка ${n + 1}`, v)));
(terr.inner || []).forEach((line, i) => line.forEach((v, n) => checkPt(TF, `граница ${i + 1}, точка ${n + 1}`, v)));

// области эпох (regions/*.json, кроме palestine-30.json): колена и т. п.
for (const [AF, as] of areaSets) {
  if (!as) continue;
  unknownKeys(AF, 'файл', as, ['epoch', 'title', 'note', 'areas']);
  if (!epochs[as.epoch]) err(AF, `нужна эпоха (epoch) из data/epochs.json`);
  if (!str(as.title)) err(AF, 'нет заголовка (title)');
  for (const [k, a] of Object.entries(as.areas || {})) {
    unknownKeys(AF, `область «${k}»`, a, ['name', 'hue', 'polygons']);
    if (!str(a.name)) err(AF, `область «${k}»: нет названия`);
    if (typeof a.hue !== 'number') err(AF, `область «${k}»: hue — оттенок цвета, число 0–360`);
    (a.polygons || []).forEach((poly, i) => poly.forEach((v, n) => checkPt(AF, `область «${k}», контур ${i + 1}, точка ${n + 1}`, v)));
  }
}

// подложка
if (JSON.stringify(base.projection) !== JSON.stringify(P))
  err('geo/base.json', 'подложка собрана для другой проекции или рамки, чем в data/views.json — запустите npm run geo');

if (errors.length) fail();

// ---------- проекция и данные для программы
const proj = makeProjection(P);
const xy = v => { const [x, y] = proj(v); return [+x.toFixed(2), +y.toFixed(2)]; };
const XY = {};
for (const [id, p] of Object.entries(places)) XY[id] = xy(p.lonlat);
for (const [id, v] of Object.entries(wps)) XY[id] = xy(v);

const BOXES = {};
for (const [k, b] of Object.entries(views.boxes)) BOXES[k] = b === 'all' ? [0, 0, P.width, P.height] : boxOf(proj, b);

const pp = pts => pts.map(xy);
const TERR = {};
for (const [k, polys] of Object.entries(terr.areas)) TERR[k] = polys.map(poly => 'M' + pp(poly).map(p => p.join(',')).join('L') + 'Z').join('');
const INNER = (terr.inner || []).map(l => 'M' + pp(l).map(p => p.join(',')).join('L')).join('');
const CROUTES = {};
for (const [k, pts] of Object.entries(christ)) CROUTES[k] = pp(pts);

// краткая запись для программы (как в первой версии атласа)
const PL = {}, SEAS = [];
for (const [id, p] of Object.entries(places)) {
  if (p.type === 'sea') { SEAS.push([id, p.name, p.view]); continue; }
  const o = { n: p.name };
  if (p.type) o.t = TYPES[p.type];
  if (p.view) o.z = p.view;
  if (p.label) o.a = SIDE[p.label];
  if (p.key) o.k = p.key;
  if (p.on_land) o.land = 1;
  if (p.background === false) o.nb = 1;
  if (p.note) o.m = p.note;
  PL[id] = o;
}
const BOOKS = books.map(b => {
  const o = { id: b.id, g: b.group, n: b.name, e: b.epoch || 'nt', view: b.view };
  if (b.routes) o.routes = 1;
  if (b.frame) o.f = b.frame;
  o.items = b.items.map(it => it.role ? [it.place, it.ref, it.text, it.role] : [it.place, it.ref, it.text]);
  return o;
});
const J = {};
for (const [id, j] of Object.entries(journeys)) J[id] = { name: j.name, pts: j.stops, ep: j.ep };
// эпохи мест: явно (epochs) или по книгам, где место упомянуто; иначе Новый Завет.
// Физическая карта (горы, реки, моря) — во всех эпохах, если не сказано иначе.
const PE = {};
for (const b of books) for (const it of b.items) (PE[it.place] = PE[it.place] || new Set()).add(b.epoch || 'nt');
for (const j of Object.values(journeys)) for (const st of j.stops) if (places[st]) (PE[st] = PE[st] || new Set()).add(j.ep);
for (const [id, p] of Object.entries(places)) {
  if (p.epochs) PE[id] = new Set([...p.epochs, ...(PE[id] || [])]);   // явные эпохи + эпохи книг
  else if (p.type === 'feature' || p.type === 'sea') PE[id] = new Set(['*']);
  else if (!PE[id]) PE[id] = new Set(['nt']);
}
for (const id in PE) PE[id] = [...PE[id]];
const EPOCHS = epochs;

const MAP = { w: P.width, h: P.height };
const EAREAS = {};
for (const [, as] of areaSets) EAREAS[as.epoch] = { title: as.title, note: as.note || '',
  areas: Object.entries(as.areas).map(([k, a]) => [k, a.name, a.hue, a.polygons.map(poly => 'M' + pp(poly).map(p => p.join(',')).join('L') + 'Z').join('')]) };
const consts = { MAP, LAND: base.LAND, LAKES: base.LAKES, RIVERS: base.RIVERS, GRAT: base.GRAT, XY, BOXES, TERR, INNER, CROUTES, PL, PE, SEAS, BOOKS, J, EPOCHS, EAREAS };
const DATA = Object.entries(consts).map(([k, v]) => `const ${k}=${JSON.stringify(v)};`).join('\n');

if (atlasSrc.split('/*DATA*/').length !== 2) { err('src/atlas.html', 'метка /*DATA*/ должна встречаться ровно один раз'); fail(); }
const atlas = atlasSrc.replace('/*DATA*/', () => DATA);

// ---------- сайт
const SITE = path.join(ROOT, 'site');
fs.rmSync(SITE, { recursive: true, force: true });
const put = (f, s) => { const p = path.join(SITE, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const games = rd('src/legacy/paul-games.html');

put('index.html', atlas);
put('games/index.html', games);
put('download/bibleyskiy-atlas.html', atlas);
put('download/igry-puteshestviya-pavla.html', games);
put('download/index.html', rd('src/download.html'));
put('links/index.html', linksPage());

// Страница /links/: все действующие прямые ссылки по книгам — для лекций, слайдов и уроков.
function linksPage() {
  const URL = 'https://map.jesusway.school/';
  const e = s => String(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
  const a = h => `<a href="/#${h}"><code>${URL}#${h}</code></a>`;
  let body = '', group = '';
  for (const b of BOOKS) {
    if (b.g !== group) { body += `<h2>${e(b.g)}</h2>`; group = b.g; }
    body += `<h3>${e(b.n)}</h3><p>Вся книга: ${a(b.id)}</p><table>`;
    const seen = {};
    for (const [pid, ref, text] of b.items) {
      seen[pid] = (seen[pid] || 0) + 1;
      const h = b.id + '-' + pid + (seen[pid] > 1 ? '-' + seen[pid] : '');
      body += `<tr><td><b>${e(PL[pid].n)}</b><br><span>${e(ref)} — ${e(text)}</span></td><td>${a(h)}</td></tr>`;
    }
    body += '</table>';
  }
  const places = Object.keys(PL).filter(id => !PL[id].t || PL[id].t === 'r')
    .sort((x, y) => PL[x].n.localeCompare(PL[y].n, 'ru'))
    .map(id => `<tr><td><b>${e(PL[id].n)}</b></td><td>${a(id)}</td></tr>`).join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ссылки на карту — Библейский атлас</title><meta name="robots" content="noindex">
<style>body{margin:0;background:#F5EFE3;color:#15213B;font:16px/1.5 Georgia,serif}main{max-width:900px;margin:0 auto;padding:36px 20px}
h1{font-size:28px;margin:0 0 10px}h2{margin:34px 0 4px;font-size:22px;color:#8E1F30}h3{margin:20px 0 4px;font-size:18px}
table{border-collapse:collapse;width:100%}td{border-top:1px solid #D8CDB6;padding:6px 8px;vertical-align:top}td span{color:#575C69;font-size:14px}
code{font-size:13px}a{color:#8E1F30;text-decoration:none}a:hover{text-decoration:underline}</style></head><body><main>
<h1>Прямые ссылки на карту</h1>
<p>Ссылка открывает атлас сразу на нужной книге или месте. Её можно поставить в урок, лекцию или слайд. Ссылку на то, что сейчас на экране, даёт и кнопка «Ссылка» в самом атласе.</p>
<p>Формат: <code>#книга</code> — все места книги; <code>#книга-место</code> — место в книге; <code>#книга-место-2</code> — второе упоминание того же места; <code>#место</code> — место без книги.</p>
${body}<h2>Места без книги</h2><table>${places}</table></main></body></html>\n`;
}

const kb = f => Math.round(fs.statSync(path.join(SITE, f)).size / 1024) + ' КБ';
console.log(`Готово: мест ${Object.keys(PL).length}, морей ${SEAS.length}, книг ${BOOKS.length}, ` +
  `упоминаний ${BOOKS.reduce((s, b) => s + b.items.length, 0)}, маршрутов ${Object.keys(J).length}. Атлас — ${kb('index.html')}.`);

function fail() {
  console.error(`\nСборка остановлена: ошибок в данных — ${errors.length}\n` + errors.join('\n') + '\n');
  process.exit(1);
}
