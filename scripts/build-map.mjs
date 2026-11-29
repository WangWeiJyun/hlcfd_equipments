// 產生戰力地圖的底圖資料 apps-script/MapData.html（只在更新底圖時手動執行，CI 不需要）。
// 產生的檔案只含公開地理資料：
// 1. 鄉鎮市界：內政部「鄉鎮市區界線（TWD97 經緯度）」，取自 npm 套件 taiwan-atlas 的 towns-10t.json（TopoJSON）。
// 2. 省道：交通部「國省道（含快速公路）」圖資，取自 yunching0513/taiwan-mobility-atlas 的 data/hualien.highways.geojson。
// 3. 消防單位位置：內政部消防署「全國消防單位位置」（TWD97 二度分帶座標），取自 tazz7420/house_price_prediction 的 firestation.geojson。
// 4. 河流與鐵路：OpenStreetMap（ODbL 1.0），來源與處理方式見 data/map/README.md。
// 用法：node scripts/build-map.mjs <towns-10t.json> <hualien.highways.geojson> <firestation.geojson>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [townsPath, roadsPath, stationsPath] = process.argv.slice(2);
if (!stationsPath) {
  console.error('用法：node scripts/build-map.mjs <towns-10t.json> <hualien.highways.geojson> <firestation.geojson>');
  process.exit(1);
}
const json = path => JSON.parse(readFileSync(path, 'utf8'));

// TopoJSON 解碼（量化座標＋差分弧線），只取花蓮縣的鄉鎮市。
function topoFeatures(topo, name) {
  const [sx, sy] = topo.transform.scale;
  const [tx, ty] = topo.transform.translate;
  const arcs = topo.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
  const line = indexes => indexes.flatMap((index, order) => {
    const points = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    return order ? points.slice(1) : points;
  });
  return topo.objects[name].geometries.map(geometry => ({
    properties: geometry.properties,
    polygons: geometry.type === 'Polygon' ? [geometry.arcs.map(line)] : geometry.arcs.map(polygon => polygon.map(line))
  }));
}

// TWD97 二度分帶（EPSG:3826）轉經緯度。
function tm2(x, y) {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, lon0 = 121 * Math.PI / 180;
  const e2 = 2 * f - f * f, ep2 = e2 / (1 - e2);
  const mu = (y / k0) / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const fp = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) +
    (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const c1 = ep2 * Math.cos(fp) ** 2, t1 = Math.tan(fp) ** 2;
  const n1 = a / Math.sqrt(1 - e2 * Math.sin(fp) ** 2), r1 = a * (1 - e2) / (1 - e2 * Math.sin(fp) ** 2) ** 1.5;
  const d = (x - 250000) / (n1 * k0);
  const lat = fp - (n1 * Math.tan(fp) / r1) * (d * d / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4 / 24 +
    (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6 / 720);
  const lng = lon0 + (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5 / 120) / Math.cos(fp);
  return [+(lat * 180 / Math.PI).toFixed(5), +(lng * 180 / Math.PI).toFixed(5)];
}

// Douglas–Peucker 簡化（以投影後的畫面座標計算）。
function simplify(points, tolerance) {
  if (points.length <= 2) return points;
  const [ax, ay] = points[0], [bx, by] = points[points.length - 1];
  let far = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i], dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
    const distance = Math.hypot(px - ax - t * dx, py - ay - t * dy);
    if (distance > far) { far = distance; index = i; }
  }
  if (far <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

const towns = topoFeatures(json(townsPath), 'towns').filter(town => town.properties.COUNTYNAME === '花蓮縣');
const all = towns.flatMap(town => town.polygons.flat(2));
const bounds = [Math.min(...all.map(p => p[0])), Math.min(...all.map(p => p[1])), Math.max(...all.map(p => p[0])), Math.max(...all.map(p => p[1]))];
// 等距圓柱投影：經度乘以中央緯度的餘弦，畫面高度固定 1000。
const pad = 0.02;
const lon0 = +(bounds[0] - pad).toFixed(4), lat0 = +(bounds[3] + pad).toFixed(4);
const k = +Math.cos(((bounds[1] + bounds[3]) / 2) * Math.PI / 180).toFixed(5);
const scale = +(1000 / (bounds[3] - bounds[1] + pad * 2)).toFixed(3);
const project = ([lng, lat]) => [+((lng - lon0) * k * scale).toFixed(1), +((lat0 - lat) * scale).toFixed(1)];
const width = Math.ceil((bounds[2] - bounds[0] + pad * 2) * k * scale);
const path = lines => lines.map(points => 'M' + points.map(([x, y]) => x + ' ' + y).join('L')).join('');

const townData = towns.map(town => {
  const rings = town.polygons.flatMap(polygon => polygon.map(ring => simplify(ring.map(project), 0.8))).filter(ring => ring.length > 3);
  const outer = town.polygons.map(polygon => polygon[0].map(project)).sort((a, b) => b.length - a.length)[0];
  const area = ring => ring.reduce((sum, [x, y], i) => { const [nx, ny] = ring[(i + 1) % ring.length]; return sum + x * ny - nx * y; }, 0) / 2;
  // 標籤位置：最大外環的面積重心。
  const a = area(outer);
  const cx = outer.reduce((sum, [x, y], i) => { const [nx, ny] = outer[(i + 1) % outer.length]; return sum + (x + nx) * (x * ny - nx * y); }, 0) / (6 * a);
  const cy = outer.reduce((sum, [x, y], i) => { const [nx, ny] = outer[(i + 1) % outer.length]; return sum + (y + ny) * (x * ny - nx * y); }, 0) / (6 * a);
  return { name: town.properties.TOWNNAME, d: rings.map(ring => path([ring]) + 'Z').join(''), x: Math.round(cx), y: Math.round(cy) };
}).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));

// 省道依路線編號串接相鄰路段後簡化；台9、台11、台8、台30 為主要路線，其餘以細線表示。
const major = new Set(['台9', '台11', '台8', '台30']);
const routes = new Map();
for (const feature of json(roadsPath).features) {
  const ref = feature.properties.num;
  const lines = feature.geometry.type === 'LineString' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  if (!routes.has(ref)) routes.set(ref, []);
  routes.get(ref).push(...lines.map(line => line.map(project)));
}
const key = ([x, y]) => Math.round(x * 2) + ',' + Math.round(y * 2);
const roadData = [...routes].map(([ref, segments]) => {
  const chains = [];
  const pool = segments.map(points => points.slice());
  while (pool.length) {
    let chain = pool.pop();
    for (let joined = true; joined;) {
      joined = false;
      for (let i = 0; i < pool.length; i++) {
        const next = pool[i];
        if (key(next[0]) === key(chain[chain.length - 1])) chain = chain.concat(next.slice(1));
        else if (key(next[next.length - 1]) === key(chain[0])) chain = next.concat(chain.slice(1));
        else if (key(next[next.length - 1]) === key(chain[chain.length - 1])) chain = chain.concat(next.slice().reverse().slice(1));
        else if (key(next[0]) === key(chain[0])) chain = next.slice().reverse().concat(chain.slice(1));
        else continue;
        pool.splice(i, 1);
        joined = true;
        break;
      }
    }
    chains.push(simplify(chain, 0.8));
  }
  const longest = chains.slice().sort((a, b) => b.length - a.length)[0];
  const [x, y] = longest[Math.floor(longest.length / 2)];
  return { ref, major: major.has(ref), d: path(chains), x: Math.round(x), y: Math.round(y) };
}).sort((a, b) => Number(b.major) - Number(a.major) || a.ref.localeCompare(b.ref, 'zh-Hant'));

// 消防單位：名稱去除機關前綴，「第一救災救護大隊」簡稱「第一大隊」；同一單位只保留一筆。
const stations = [];
for (const feature of json(stationsPath).features) {
  const full = feature.properties['消防隊名稱'];
  if (!full.includes('花蓮')) continue;
  const name = full.replace(/^花蓮縣(政府)?消防局/, '').replace(/救災救護大隊$/, '大隊') || '消防局';
  if (stations.some(station => station.name === name)) continue;
  const [lat, lng] = tm2(...feature.geometry.coordinates);
  stations.push({ name, lat, lng });
}

const overlays = { river: [], rail: [] };
const overlaySource = new URL('../data/map/hualien-water-rail.geojson', import.meta.url);
for (const { geometry, properties } of json(overlaySource).features) {
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  const paths = lines.map(line => simplify(line.map(project), 0.4))
    .filter(points => points.some(([x, y]) => x !== points[0][0] || y !== points[0][1]));
  if (paths.length) overlays[properties.layer].push({ name: properties.name, d: path(paths) });
}
const data = { width, height: 1000, lon0, lat0, k, scale, towns: townData, roads: roadData, stations };
const target = fileURLToPath(new URL('../apps-script/MapData.html', import.meta.url));
writeFileSync(target, '<script>\n// 由 scripts/build-map.mjs 產生，請勿手動修改。來源：內政部鄉鎮市區界線、交通部國省道圖資、內政部消防署消防單位位置（政府資料開放授權）。\n' +
  '// 河流及鐵路 © OpenStreetMap contributors（ODbL 1.0），見 data/map/README.md。\n' +
  'const FEM_MAP = { ...' + JSON.stringify(data) + ',\n  overlays: {\n' +
  Object.entries(overlays).map(([layer, entries]) => '    ' + layer + ': [\n      ' + entries.map(entry => JSON.stringify(entry)).join(',\n      ') + '\n    ]').join(',\n') +
  '\n  }\n};\n</script>\n');
console.log('已產生 apps-script/MapData.html：' + townData.length + ' 個鄉鎮市、' + roadData.length + ' 條省道、' + stations.length + ' 個消防單位，' +
  Math.round(readFileSync(target).length / 1024) + ' KB。');
