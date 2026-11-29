# 花蓮縣河流與鐵路圖資

`hualien-water-rail.geojson` 採 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 授權。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。`apps-script/MapData.html` 中的河流與鐵路資料由此圖資轉製，沿用相同授權。

來源為 [lvji-maps 的臺灣 PMTiles](https://github.com/Rayyu0404/lvji-maps/releases/tag/maps-taiwan-v1)，採用 2026-08-19 的 OpenStreetMap 資料快照。使用花蓮縣的 `8-214-111`、`9-428-221`、`9-429-220`、`10-856-441`、`10-857-440`、`10-857-441` 六個分片，取第 11 級圖磚的 `water.kind=river` 及 `roads.kind=rail` 線段。線段裁切至圖磚範圍及 [taiwan-atlas 鄉鎮市界](https://www.npmjs.com/package/taiwan-atlas) 中的花蓮縣範圍，再依類型與名稱合併、簡化並保留五位小數。這份快照適合縣域瀏覽。

更新畫面時執行 `node scripts/build-map.mjs <towns-10t.json> <hualien.highways.geojson> <firestation.geojson>`，工具會讀取本目錄的 GeoJSON 一併投影成底圖。前三個政府開放資料的來源見該工具檔首。
