/* ===== DOM refs ===== */
const uploadZone   = document.getElementById('uploadZone');
const fileInput    = document.getElementById('fileInput');
const cameraInput  = document.getElementById('cameraInput');
const pickBtn      = document.getElementById('pickBtn');
const cameraBtn    = document.getElementById('cameraBtn');
const cameraModal  = document.getElementById('cameraModal');
const cameraVideo  = document.getElementById('cameraVideo');
const shutterBtn   = document.getElementById('shutterBtn');
const closeCameraBtn = document.getElementById('closeCameraBtn');
const flipCameraBtn  = document.getElementById('flipCameraBtn');
const canvas   = document.getElementById('canvas');
const ctx      = canvas.getContext('2d', { willReadFrequently: true });
const preview  = document.getElementById('preview');
const resultArea   = document.getElementById('resultArea');
const filmStrip    = document.getElementById('filmStrip');
const saveSessionBtn = document.getElementById('saveSessionBtn');
const dlBtn        = document.getElementById('dlBtn');
const resetBtn     = document.getElementById('resetBtn');
const toast        = document.getElementById('toast');
const albumWrap    = document.getElementById('albumWrap');
const emptySessionMsg = document.getElementById('emptySessionMsg');
const umiList      = document.getElementById('umiList');
const emptyFavMsg  = document.getElementById('emptyFavMsg');
const memoryModal  = document.getElementById('memoryModal');
const memorySwatch = document.getElementById('memorySwatch');
const memoryName   = document.getElementById('memoryName');
const memoryHex    = document.getElementById('memoryHex');
const memoryFigure = document.getElementById('memoryFigure');
const memoryPhoto  = document.getElementById('memoryPhoto');
const memoryDate   = document.getElementById('memoryDate');
const memoryClose  = document.getElementById('memoryClose');
const editModal    = document.getElementById('editModal');
const editSwatch   = document.getElementById('editSwatch');
const editInput    = document.getElementById('editInput');
const editSave     = document.getElementById('editSave');
const editCancel   = document.getElementById('editCancel');

/* ===== Config ===== */
const MAX_IMAGE_DIM = 1200; // downscale target for phone photos

/* ===== State ===== */
let currentColors = [];
let favorites = safeParse('iro_favorites');

function safeParse(key) {
  try { return JSON.parse(localStorage.getItem(key) || '[]'); }
  catch { return []; }
}

/* ===== IndexedDB (sessions with photo Blobs) ===== */
const DB_NAME = 'iromonogatari', STORE = 'sessions';

let _db = null;
function openDB() {
  if (_db) return Promise.resolve(_db);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = e => { _db = e.target.result; resolve(_db); };
    req.onerror = e => reject(e.target.error);
  });
}

// A saved thumb may be a data URL string (new) or a legacy Blob (old records)
function sessionThumbSrc(s) {
  if (typeof s.thumb === 'string') return s.thumb;
  try { return URL.createObjectURL(s.thumb); } catch { return ''; }
}

async function dbPut(rec) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(rec);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

async function dbGetAll() {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => res(req.result || []);
    req.onerror = () => rej(req.error);
  });
}

async function dbDelete(id) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

function canvasToBlob(cv, type, q) {
  return new Promise(res => cv.toBlob(res, type, q));
}

/* ===== Toast ===== */
function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2200);
}

/* ===== Tab Navigation ===== */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.screen;
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById('screen-' + target).classList.add('active');
    btn.classList.add('active');
    if (target === 'gallery') renderGallery();
    if (target === 'palette') renderFavorites();
  });
});

/* ===== Upload / Camera ===== */
uploadZone.addEventListener('click', e => {
  if (e.target.closest('button')) return;
  fileInput.click();
});
pickBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { if (e.target.files[0]) processImage(e.target.files[0]); });
cameraInput.addEventListener('change', e => { if (e.target.files[0]) processImage(e.target.files[0]); });

uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('drag-over'));
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) processImage(e.dataTransfer.files[0]);
});

let cameraStream = null, facingMode = 'environment';

cameraBtn.addEventListener('click', openCamera);
flipCameraBtn.addEventListener('click', () => { facingMode = facingMode === 'environment' ? 'user' : 'environment'; openCamera(); });
closeCameraBtn.addEventListener('click', closeCamera);

async function openCamera() {
  stopStream();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { cameraInput.click(); return; }
  // 制約をだんだん緩めて再試行（環境によっては詳細指定で失敗するため）
  const tries = [
    { video: { facingMode, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
    { video: { facingMode }, audio: false },
    { video: true, audio: false }
  ];
  let lastErr;
  for (const constraints of tries) {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia(constraints);
      cameraVideo.srcObject = cameraStream;
      cameraModal.classList.add('open');
      return;
    } catch (e) { lastErr = e; }
  }
  // すべて失敗 → 端末のカメラ/写真を開く。理由も伝える
  closeCamera();
  const name = lastErr && lastErr.name;
  const msg = (name === 'NotAllowedError' || name === 'SecurityError')
    ? 'カメラの許可がないため、端末のカメラ/写真を開きます'
    : 'カメラを起動できないため、端末のカメラ/写真を開きます';
  showToast(msg);
  cameraInput.click();
}

function stopStream() {
  if (cameraStream) { cameraStream.getTracks().forEach(t => t.stop()); cameraStream = null; }
  cameraVideo.srcObject = null;
}

function closeCamera() { stopStream(); cameraModal.classList.remove('open'); }

shutterBtn.addEventListener('click', () => {
  if (!cameraVideo.videoWidth) return;
  const cap = document.createElement('canvas');
  cap.width = cameraVideo.videoWidth; cap.height = cameraVideo.videoHeight;
  cap.getContext('2d').drawImage(cameraVideo, 0, 0);
  closeCamera();
  loadImage(cap.toDataURL('image/jpeg', 0.9));
});

resetBtn.addEventListener('click', () => {
  resultArea.style.display = 'none';
  uploadZone.style.display = 'block';
  fileInput.value = ''; cameraInput.value = '';
});

/* ===== Image processing ===== */
function processImage(file) { loadImage(URL.createObjectURL(file)); }

function loadImage(url) {
  const img = new Image();
  img.onload = () => {
    // Downscale large phone photos before analysis/display (memory + speed)
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(iw, ih));
    canvas.width = Math.max(1, Math.round(iw * scale));
    canvas.height = Math.max(1, Math.round(ih * scale));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);

    // Use the downscaled bitmap for the preview too (lighter to keep in memory)
    preview.src = canvas.toDataURL('image/jpeg', 0.85);

    const pixels = getPixelData();
    const colors = extractDistinctiveColors(pixels, 8);
    currentColors = resolveColors(colors);   // 辞書に近ければ手作り名、遠ければ生成名
    uploadZone.style.display = 'none';
    resultArea.style.display = 'block';
    renderFilmStrip();
  };
  img.onerror = () => showToast('画像を読み込めませんでした');
  img.src = url;
}

function getPixelData() {
  const w = canvas.width, h = canvas.height;
  const step = Math.max(1, Math.floor(Math.min(w, h) / 60));
  const data = ctx.getImageData(0, 0, w, h).data;
  const pixels = [];
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
      if (a < 128) continue;
      const [h2, s, l] = rgbToHsl(r, g, b);
      if (s > 0.08 || (s <= 0.08 && l > 0.15 && l < 0.92)) pixels.push({r, g, b, h: h2, s, l});
    }
  }
  return pixels;
}

// 本当の鮮やかさ（明度を考慮した chroma）。近黒・近白は鮮やかと見なさない
function vividness(c) {
  const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
  const chroma = (mx - mn) / 255;
  const vis = (c.l > 0.12 && c.l < 0.92) ? 1 : 0;   // 見える明るさの帯だけ
  return chroma * vis;
}

// 支配色（面積）＋ 際立つアクセント（小さくても目を引く）の両取りで選ぶ
function extractDistinctiveColors(pixels, count) {
  if (!pixels.length) return [];

  // --- アクセント候補：本当に色づいた画素だけを別クラスタリング ---
  const accentPx = pixels.filter(p => vividness(p) > 0.14);
  let accents = [];
  if (accentPx.length) {
    accents = kMeans(accentPx, Math.min(accentPx.length, 12), 14).filter(c => c.size > 0);
    accents.forEach(c => { c.sal = vividness(c) * Math.pow(c.size, 0.35); });  // 鮮やかさ主体・量は弱めに効かせる
    accents.sort((a, b) => b.sal - a.sal);
  }

  // --- 支配色：全画素を面積で ---
  const K = Math.min(pixels.length, count * 3);
  const clusters = kMeans(pixels, K, 18).filter(c => c.size > 0);
  const maxSize = Math.max(...clusters.map(c => c.size));
  // 画面の平均明度（面積加重）。これとの差＝明暗コントラストで“際立つ色”を上げる
  let tN = 0, lSum = 0; clusters.forEach(c => { tN += c.size; lSum += c.l * c.size; });
  const meanL = tN ? lSum / tN : 0.5;
  clusters.forEach(c => { c.weight = (c.size / maxSize) * (1 + 1.6 * vividness(c) + 1.0 * Math.abs(c.l - meanL)); });
  clusters.sort((a, b) => b.weight - a.weight);

  const selected = [];
  let darkCount = 0;
  const tryAdd = (c, capDark) => {
    if (!c || selected.length >= count) return false;
    if (selected.some(s => colorDistance(s, c) < 30)) return false;
    const dull = vividness(c) < 0.08 && c.l < 0.25;   // 近黒・暗い無彩色
    if (capDark && dull && darkCount >= 2) return false;
    selected.push(c);
    if (dull) darkCount++;
    return true;
  };

  tryAdd(clusters[0], false);                       // ① 最大面積（たいてい背景の黒）は必ず入れる
  let acc = 0; const accHues = [];                   // ② アクセント枠は最大5つ。色相を分散させてネオン等の“ポップ”を拾う
  for (const a of accents) {
    if (acc >= 5) break;
    if (accHues.some(h => hueDiff(h, a.h) < 28)) continue;   // 同系のアクセントは1つに絞る
    if (tryAdd(a, true)) { accHues.push(a.h); acc++; }
  }
  for (const c of clusters) { if (selected.length >= count) break; tryAdd(c, true); }  // ③ 残りは支配色で（黒は上限2）
  for (const c of clusters) {                        // ④ それでも足りなければ重複しない範囲で埋める
    if (selected.length >= count) break;
    if (!selected.includes(c) && !selected.some(s => colorDistance(s, c) < 18)) selected.push(c);
  }
  return selected.slice(0, count);
}

function kMeans(pixels, k, iters) {
  if (pixels.length < k) k = pixels.length;
  let centroids = Array.from({length: k}, (_, i) => ({...pixels[Math.floor(i * pixels.length / k)]}));
  for (let iter = 0; iter < iters; iter++) {
    const clusters = Array.from({length: k}, () => []);
    for (const p of pixels) {
      let minD = Infinity, minI = 0;
      centroids.forEach((c, i) => { const d = colorDistance(p, c); if (d < minD) { minD = d; minI = i; } });
      clusters[minI].push(p);
    }
    centroids = clusters.map((cl, i) => {
      if (!cl.length) return centroids[i];
      const r = Math.round(cl.reduce((s, p) => s + p.r, 0) / cl.length);
      const g = Math.round(cl.reduce((s, p) => s + p.g, 0) / cl.length);
      const b = Math.round(cl.reduce((s, p) => s + p.b, 0) / cl.length);
      const [h, s, l] = rgbToHsl(r, g, b);
      return {r, g, b, h, s, l, size: cl.length};
    });
  }
  return centroids;
}

/* ===== Color utils ===== */
function colorDistance(a, b) { const dr = a.r-b.r, dg = a.g-b.g, db = a.b-b.b; return Math.sqrt(dr*dr+dg*dg+db*db); }
function rgbToHex(r, g, b) { return '#' + [r,g,b].map(v => v.toString(16).padStart(2,'0')).join('').toUpperCase(); }
function hexToRgb(hex) { const n = parseInt(hex.slice(1),16); return [(n>>16)&255,(n>>8)&255,n&255]; }
// HTML特殊文字をエスケープ（色名などユーザー入力を innerHTML に差し込む前に必ず通す）
function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }

function rgbToHsl(r, g, b) {
  r/=255; g/=255; b/=255;
  const max=Math.max(r,g,b), min=Math.min(r,g,b);
  let h=0, s=0, l=(max+min)/2;
  if (max!==min) {
    const d=max-min;
    s = l>0.5 ? d/(2-max-min) : d/(max+min);
    switch(max) {
      case r: h=((g-b)/d+(g<b?6:0))/6; break;
      case g: h=((b-r)/d+2)/6; break;
      case b: h=((r-g)/d+4)/6; break;
    }
  }
  return [h*360, s, l];
}

function hslToHex(h, s, l) {
  h/=360;
  const hue2rgb = (p,q,t) => { if(t<0)t+=1; if(t>1)t-=1; if(t<1/6)return p+(q-p)*6*t; if(t<1/2)return q; if(t<2/3)return p+(q-p)*(2/3-t)*6; return p; };
  let r,g,b;
  if(s===0){r=g=b=l;}else{const q=l<0.5?l*(1+s):l+s-l*s,p=2*l-q;r=hue2rgb(p,q,h+1/3);g=hue2rgb(p,q,h);b=hue2rgb(p,q,h-1/3);}
  return rgbToHex(Math.round(r*255),Math.round(g*255),Math.round(b*255));
}

function shadeColor(hex, factor) {
  const [r,g,b] = hexToRgb(hex);
  return rgbToHex(Math.min(255,Math.max(0,Math.round(r*factor))),Math.min(255,Math.max(0,Math.round(g*factor))),Math.min(255,Math.max(0,Math.round(b*factor))));
}

function textColorFor(r, g, b) { return (0.299*r+0.587*g+0.114*b)>150 ? '#2C2820' : '#FFFFFF'; }

/* A tasteful, readable label color drawn from the swatch's own hue */
function relLum(r, g, b) {
  const f = v => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
  return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b);
}
function contrastRatio(hexA, hexB) {
  const [r1,g1,b1] = hexToRgb(hexA), [r2,g2,b2] = hexToRgb(hexB);
  const L1 = relLum(r1,g1,b1), L2 = relLum(r2,g2,b2);
  return (Math.max(L1,L2)+0.05) / (Math.min(L1,L2)+0.05);
}
function labelColor(bgHex) {
  const [r,g,b] = hexToRgb(bgHex);
  const [h,s,l] = rgbToHsl(r,g,b);
  const cands = [];
  if (l >= 0.5) {
    cands.push(hslToHex(h, Math.min(1, s+0.2), Math.max(0.10, l-0.5)));
    cands.push(hslToHex(h, Math.min(1, s+0.15), Math.max(0.06, l-0.64)));
  } else {
    cands.push(hslToHex(h, Math.max(0.15, s*0.7), Math.min(0.92, l+0.55)));
    cands.push(hslToHex(h, Math.max(0.1, s*0.5), Math.min(0.96, l+0.72)));
  }
  cands.push('#2C2820', '#F7F4EE');
  for (const c of cands) { if (contrastRatio(bgHex, c) >= 3.8) { return c; } }
  return contrastRatio(bgHex,'#2C2820') >= contrastRatio(bgHex,'#F7F4EE') ? '#2C2820' : '#F7F4EE';
}

/* ===== 色から名前を合成（短く・鋭く・決定論） ===== */
function hueDiff(a, b) { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }

const NOUNS = {
  red:    ['もみじ','ケチャップ','りんご飴','口内炎','消防車','赤ペン','トマト','西日','ポスト','鳥居','金魚','唐辛子','ランドセル','はちまき','血','のろし','椿','紅','夕立','夕陽'],
  orange: ['夕焼け','みかん','柿','にんじん','焚き火','かぼちゃ','レンガ','きつね','干し柿','コーン','オムライス','日焼け','紅葉','琥珀','夕暮れ','落ち葉','栗','杏'],
  yellow: ['ひまわり','レモン','卵黄','満月','バナナ','信号','稲穂','チーズ','電球','からし','星','イチョウ','たくあん','カナリア','蜜','花粉','月','黄砂'],
  lime:   ['若葉','メロン','ピスタチオ','抹茶','カエル','インコ','レタス','新芽','青りんご','カマキリ','枝豆','蛍光ペン','マスカット','新緑','若草','苔'],
  green:  ['森','芝生','苔','ほうれん草','青信号','ジャングル','きゅうり','ミント','抹茶アイス','ピーマン','若草','ジェノベーゼ','竹','蔦','草原','常緑','笹'],
  teal:   ['ソーダ','プール','浅瀬','ラムネ','ミントガム','白鳥の湖','人魚','ターコイズ','クリームソーダ','昆布だし','水槽','藻','干潟'],
  cyan:   ['夏空','浅い海','氷','サイダー','ブルーハワイ','飛行機雲','蛇口','かき氷','天然水','水しぶき','真水','泡'],
  blue:   ['空','海','制服','デニム','青インク','水たまり','梅雨','地球','深海','ラムネ瓶','青い鳥','青空','波','藍','潮','夕凪','青','蒼'],
  indigo: ['夜空','藍染','万年筆','深夜','群青','ブレザー','夜の海','終電','銀河','宵','紺','藍','星屑'],
  purple: ['紫陽花','ぶどう','なす','ラベンダー','魔女','夜明け前','青あざ','すみれ','ゆかり','パンジー','紫キャベツ','イチジク','藤','宵','菖蒲'],
  pink:   ['桜','いちご','綿あめ','チーク','フラミンゴ','ガム','恋','ハム','撫子','さくらえび','ラブレター','頬','牡丹','梅','薔薇','桃'],
  brown:  ['チョコ','コーヒー','木の幹','革','どんぐり','焼き芋','段ボール','ナッツ','土','ごぼう','レザー','栗','枯葉','泥','煉瓦','錆','木目'],
  beige:  ['肌','カフェオレ','砂浜','食パン','綿','きなこ','素焼き','月の砂','素肌','砂','生成り','麻','陶器','小麦'],
  gray:   ['コンクリート','曇り空','鉛筆','アスファルト','灰','ねずみ','鉄塔','すりガラス','冬の雲','スウェット','墓石','鉛','霧','石','銀鼠','雨雲','煙'],
  white:  ['雪','牛乳','豆腐','画用紙','シーツ','入道雲','塩','うさぎ','障子','消しゴム','マシュマロ','白衣','霜','白鷺','白磁','貝殻','泡'],
  black:  ['墨','真夜中','カラス','炭','タイヤ','黒板','影','のり','オセロ','濡れ羽','トンネル','漆黒','闇','夜','烏','黒曜石'],
};

// 暗い・くすんだ色用の“雰囲気語”（鮮やか前提のブランド語を避ける）
const DARK_NOUNS = {
  red:    ['血','錆','暗紅','残り火','鉄','古傷','煉瓦','ざくろ','干し唐辛子','古い薔薇'],
  orange: ['焦げ','枯葉','泥','革','古木','錆','燻製','干し柿','番茶'],
  yellow: ['黄土','真鍮','古金','枯れ草','カレー粉','くすんだ金','土','味噌'],
  lime:   ['国防色','枯れ草','苔','カーキ','古い葉','よもぎ','抹茶'],
  green:  ['深緑','常磐','苔','森の影','松葉','青海苔','茂み','古い葉'],
  teal:   ['緑青','淀み','深い淵','古い銅','藻','鈍色の水','常盤'],
  cyan:   ['深い淵','夜明け前の海','古い氷','鈍色の水','くすんだ水'],
  blue:   ['夜空','群青','藍','深海','紺','宵','深夜','星のない空','潮'],
  indigo: ['闇夜','藍','群青','宵闇','深夜','墨','紺青','星屑'],
  purple: ['宵闇','葡萄酒','古い痣','藤の影','紫紺','菖蒲','茄子紺','暗紫'],
  pink:   ['小豆','くすんだ薔薇','古い口紅','枯れた花','退紅','干し梅','梅のあと'],
  brown:  ['チョコ','焦げ','土','革','泥','古木','錆','コーヒー','煉瓦','枯葉'],
  beige:  ['古い紙','砂','麻','土壁','色あせた壁','段ボール','干し草'],
  gray:   ['鉄','鉛','墨','影','石','煙','曇り','錆','コンクリート'],
  white:  ['霜','鈍色','薄氷','曇り','くすんだ白','古い紙'],
  black:  ['墨','真夜中','炭','影','闇','濡れ羽','トンネル','漆黒','夜','烏'],
};

const MOD = {
  verydark:  ['夜の','濃い','深い','底の','影の','真っ'],
  dark:      ['夕の','古い','渋い','鈍い','陰の','くすんだ'],
  muted:     ['淡い','褪せた','鈍い','霞の','枯れた','古びた'],
  vivid:     ['原色の','ネオンの','本気の','鮮烈の','全開の','ぎらつく'],
  light:     ['朝の','淡い','春の','薄い','ほの','初'],
  verylight: ['光の','透けた','うすい','ほのか','夢の','真白な'],
};

const TAILS = ['の底','の芯','の跡','の端','の芽','の音','の影','の粒','のあと','の夜','の朝','の隅','のふち','の先','の際','の奥'];

function hueFamily(h, s, l) {
  if (l < 0.13) return 'black';
  if (l > 0.90 && s < 0.22) return 'white';
  if (s < 0.14) return 'gray';
  const warm = (h < 50 || h >= 345);
  if (warm && s < 0.55 && l < 0.45) return 'brown';
  if (h < 55 && s < 0.45 && l >= 0.45) return 'beige';
  if (h < 15 || h >= 345) return 'red';
  if (h < 40)  return 'orange';
  if (h < 65)  return 'yellow';
  if (h < 90)  return 'lime';
  if (h < 155) return 'green';
  if (h < 185) return 'teal';
  if (h < 205) return 'cyan';
  if (h < 250) return 'blue';
  if (h < 275) return 'indigo';
  if (h < 310) return 'purple';
  return 'pink';
}

function toneBucket(s, l) {
  if (l < 0.18) return 'verydark';
  if (l < 0.33) return 'dark';
  if (l > 0.85) return 'verylight';
  if (l > 0.65) return 'light';
  if (s < 0.25) return 'muted';
  if (s > 0.72) return 'vivid';
  return 'light';
}

function mixHash(seed, salt) {
  let x = (seed ^ Math.imul(salt, 2654435761)) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 3266489917) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
function pickFrom(bank, seed, salt) { return bank[mixHash(seed, salt) % bank.length]; }

// 色の数値から {name, tag} を生成。tag は接頭/接尾（バッチ内で繰り返さない用）
function genColorName(col, variant) {
  const r = col.r, g = col.g, b = col.b;
  const hsl = rgbToHsl(r, g, b), h = hsl[0], s = hsl[1], l = hsl[2];
  const seed = (((r << 16) | (g << 8) | b) >>> 0) ^ Math.imul(variant || 0, 40503);
  const fam = hueFamily(h, s, l), tb = toneBucket(s, l);
  // 暗い・くすんだ色はブランド語を避け、雰囲気語の方から選ぶ
  const dark = (tb === 'verydark' || tb === 'dark' || tb === 'muted');
  const pool = (dark && DARK_NOUNS[fam]) ? DARK_NOUNS[fam] : (NOUNS[fam] || NOUNS.gray);
  const noun = pickFrom(pool, seed, 1);
  if ([...noun].length >= 5) return { name: noun, tag: null };   // 長い語はそのまま（折返し防止）
  const t = mixHash(seed, 7) % 20;
  if (t < 5)  return { name: noun, tag: null };                  // 素の名詞（少なめ＝衝突抑制）
  if (t < 13) { const m = pickFrom(MOD[tb], seed, 2); return { name: m + noun, tag: m }; }
  const tl = pickFrom(TAILS, seed, 3); return { name: noun + tl, tag: tl };
}

function generateColorName(col, variant) { return genColorName(col, variant).name; }

// 1枚の出力内：名前も接頭/接尾も繰り返さないように割り当て
function nameColorsUnique(colors) {
  const used = new Set(), usedTag = new Set();
  return colors.map(col => {
    let fallback = null;
    for (let v = 0; v < 24; v++) {
      const g = genColorName(col, v);
      if (used.has(g.name)) continue;
      if (g.tag && usedTag.has(g.tag)) { if (!fallback) fallback = g; continue; }
      used.add(g.name); if (g.tag) usedTag.add(g.tag); return g.name;
    }
    const g = fallback || genColorName(col, 0);
    let nm = g.name, k = 2;
    while (used.has(nm)) { nm = g.name + '・' + (k++); }
    used.add(nm); if (g.tag) usedTag.add(g.tag); return nm;
  });
}


/* ===== 色辞典（500色：これに近い色は手作りの名前＆色を採用） ===== */
const COLOR_DICT = [{"n":"魔女見習い","r":149,"g":19,"b":174},{"n":"ブルーベリー","r":167,"g":5,"b":199},{"n":"無花果のジャム","r":170,"g":9,"b":62},{"n":"これ、火通ってます？？","r":170,"g":9,"b":89},{"n":"紫キャベツ","r":170,"g":9,"b":116},{"n":"ファンタグレープ","r":170,"g":9,"b":143},{"n":"ほうきに乗りたい","r":170,"g":9,"b":170},{"n":"秋の落とし物","r":174,"g":19,"b":71},{"n":"悪女の思惑","r":174,"g":19,"b":97},{"n":"あんこ","r":174,"g":19,"b":123},{"n":"マツコさん","r":174,"g":19,"b":149},{"n":"騙されないぞ、、、！","r":174,"g":19,"b":174},{"n":"青じそ","r":178,"g":0,"b":119},{"n":"安らぎのラベンダー","r":198,"g":54,"b":226},{"n":"古いお刺身","r":199,"g":5,"b":70},{"n":"鮮度の落ちた古いお刺身","r":199,"g":5,"b":102},{"n":"４回目の正直","r":199,"g":5,"b":134},{"n":"エスパーみたい","r":199,"g":5,"b":167},{"n":"種から育てた朝顔","r":199,"g":5,"b":199},{"n":"魔女のアイシャドウ","r":200,"g":19,"b":236},{"n":"ママのおさがり","r":207,"g":23,"b":84},{"n":"恋文の余白","r":207,"g":23,"b":115},{"n":"もういいから","r":207,"g":23,"b":145},{"n":"ネオンの約束","r":207,"g":23,"b":176},{"n":"魔法少女参上！","r":207,"g":23,"b":207},{"n":"心臓を掴まれた！","r":214,"g":0,"b":71},{"n":"薔薇の鼓動","r":214,"g":0,"b":107},{"n":"ささくれ","r":214,"g":0,"b":143},{"n":"可愛いけど何？","r":214,"g":0,"b":178},{"n":"まだ酸っぱいベリー","r":214,"g":0,"b":214},{"n":"血小板","r":224,"g":6,"b":78},{"n":"口内炎","r":224,"g":6,"b":115},{"n":"もう大人だもん","r":224,"g":6,"b":151},{"n":"あの子の浴衣の花の色","r":224,"g":6,"b":187},{"n":"告白の練習","r":224,"g":6,"b":224},{"n":"みりん漬け","r":226,"g":54,"b":112},{"n":"なんでもない","r":226,"g":54,"b":140},{"n":"でこぴん強くね？","r":226,"g":54,"b":169},{"n":"お母さんありがとう","r":226,"g":54,"b":198},{"n":"盛ってなんぼでしょ？","r":226,"g":54,"b":226},{"n":"ルージュの伝言","r":236,"g":19,"b":91},{"n":"血の巡り","r":236,"g":19,"b":128},{"n":"ちゃおの主人公","r":236,"g":19,"b":164},{"n":"私が、魔法少女！？","r":236,"g":19,"b":200},{"n":"プリティーでキュアキュア","r":236,"g":19,"b":236},{"n":"微熱の頬","r":242,"g":90,"b":140},{"n":"恥ずかしがる耳","r":242,"g":90,"b":166},{"n":"純愛","r":242,"g":90,"b":191},{"n":"ラブレター","r":242,"g":90,"b":216},{"n":"別に好きじゃないし","r":242,"g":90,"b":242},{"n":"ドットのスカート","r":244,"g":37,"b":106},{"n":"ストロベリーキャンディ","r":244,"g":37,"b":140},{"n":"なんであの子なの","r":244,"g":37,"b":175},{"n":"ドキドキよ、止まれ！","r":244,"g":37,"b":209},{"n":"ふわふわコットンキャンディ","r":244,"g":37,"b":244},{"n":"トマトクリーム","r":245,"g":61,"b":122},{"n":"不健康ベーコン","r":245,"g":61,"b":153},{"n":"どんぶらこどんぶらこ","r":245,"g":61,"b":184},{"n":"コスモス","r":245,"g":61,"b":214},{"n":"６年生になっても好き","r":245,"g":61,"b":245},{"n":"いちごみるく","r":251,"g":116,"b":206},{"n":"あの子の大きなリボン","r":255,"g":0,"b":85},{"n":"さくらえび","r":255,"g":0,"b":128},{"n":"チューリップ咲いた","r":255,"g":0,"b":170},{"n":"うさぎの小さなリップ","r":255,"g":0,"b":212},{"n":"リカちゃんのパンプス","r":255,"g":0,"b":255},{"n":"鼓動と火照り","r":255,"g":41,"b":112},{"n":"桜と思ったら梅だった","r":255,"g":41,"b":148},{"n":"出会いと別れ","r":255,"g":41,"b":184},{"n":"はじめて買ったチーク","r":255,"g":41,"b":219},{"n":"キラキラのサンダル","r":255,"g":41,"b":255},{"n":"返信まだかな","r":255,"g":92,"b":201},{"n":"古びた財宝","r":170,"g":143,"b":9},{"n":"古ぼけた写真","r":170,"g":170,"b":9},{"n":"銅メダル","r":174,"g":123,"b":19},{"n":"開拓者","r":174,"g":149,"b":19},{"n":"キウイフルーツの中身","r":174,"g":174,"b":19},{"n":"キウイフルーツの皮","r":178,"g":149,"b":0},{"n":"大地","r":199,"g":167,"b":5},{"n":"カントリー","r":199,"g":199,"b":5},{"n":"トレンチアート","r":207,"g":176,"b":23},{"n":"花の最後","r":207,"g":207,"b":23},{"n":"さあ、冒険だ","r":214,"g":143,"b":0},{"n":"宝島","r":214,"g":178,"b":0},{"n":"麦わら帽子","r":214,"g":214,"b":0},{"n":"ひまわりの午後","r":224,"g":187,"b":6},{"n":"からし","r":224,"g":224,"b":6},{"n":"灼熱の砂漠","r":226,"g":169,"b":54},{"n":"黄色い車","r":226,"g":198,"b":54},{"n":"歓楽街","r":226,"g":226,"b":54},{"n":"オオスズメバチ","r":236,"g":164,"b":19},{"n":"南国の風","r":236,"g":200,"b":19},{"n":"菊の花","r":236,"g":236,"b":19},{"n":"ただいま","r":242,"g":216,"b":90},{"n":"部屋のひかり","r":242,"g":242,"b":90},{"n":"甘い蜜","r":244,"g":175,"b":37},{"n":"危険！","r":244,"g":209,"b":37},{"n":"カナリア","r":244,"g":244,"b":37},{"n":"カリオカっ子","r":245,"g":184,"b":61},{"n":"ブラジリダージ","r":245,"g":214,"b":61},{"n":"オムライス","r":245,"g":245,"b":61},{"n":"木漏れ日","r":251,"g":229,"b":116},{"n":"チートス","r":255,"g":170,"b":0},{"n":"太陽","r":255,"g":184,"b":41},{"n":"チェダーチーズ","r":255,"g":212,"b":0},{"n":"黄色組","r":255,"g":219,"b":41},{"n":"十五夜","r":255,"g":228,"b":92},{"n":"フラッシュ！","r":255,"g":255,"b":0},{"n":"天使の出現","r":255,"g":255,"b":41},{"n":"抹茶ケーキ","r":97,"g":174,"b":19},{"n":"京抹茶","r":116,"g":170,"b":9},{"n":"噎せるソフトクリーム","r":123,"g":174,"b":19},{"n":"春の訪れ","r":128,"g":236,"b":19},{"n":"雪解け","r":128,"g":255,"b":0},{"n":"貼りたての畳","r":134,"g":199,"b":5},{"n":"璃寛茶","r":143,"g":170,"b":9},{"n":"青りんご","r":143,"g":214,"b":0},{"n":"苔むした石","r":145,"g":207,"b":23},{"n":"苦いピーマン","r":149,"g":174,"b":19},{"n":"熟れたメロン","r":151,"g":224,"b":6},{"n":"アボカドサラダ","r":164,"g":236,"b":19},{"n":"木管","r":167,"g":199,"b":5},{"n":"リラックスアロマ","r":169,"g":226,"b":54},{"n":"春風","r":170,"g":255,"b":0},{"n":"草笛","r":175,"g":244,"b":37},{"n":"おじいちゃんのにおい","r":176,"g":207,"b":23},{"n":"渋めのお茶","r":178,"g":214,"b":0},{"n":"カマキリ","r":184,"g":245,"b":61},{"n":"縁側の風鈴","r":184,"g":251,"b":116},{"n":"ヒーリングミュージック","r":184,"g":255,"b":41},{"n":"使い古した畳","r":187,"g":224,"b":6},{"n":"オリーブの葉","r":191,"g":242,"b":90},{"n":"イチョウ並木","r":198,"g":226,"b":54},{"n":"夏の終わり","r":200,"g":236,"b":19},{"n":"オリーブオイル","r":209,"g":244,"b":37},{"n":"新緑の木漏れ日","r":212,"g":255,"b":0},{"n":"小学生の昼休み","r":214,"g":245,"b":61},{"n":"ノスタルジア","r":216,"g":242,"b":90},{"n":"ガラス越しの君","r":219,"g":255,"b":41},{"n":"青いクレヨン","r":36,"g":0,"b":214},{"n":"終電で帰る","r":36,"g":9,"b":170},{"n":"誰もいない深夜の映画館","r":45,"g":19,"b":174},{"n":"深海魚がいる海底","r":54,"g":23,"b":207},{"n":"夜0時","r":62,"g":9,"b":170},{"n":"初めてのホラー映画","r":70,"g":5,"b":199},{"n":"スマホが凍結","r":71,"g":0,"b":214},{"n":"花火が上がる前の空","r":71,"g":19,"b":174},{"n":"徹夜明けの朝の空気","r":78,"g":6,"b":224},{"n":"バイバイしたあとの空","r":83,"g":54,"b":226},{"n":"一人で見る海","r":84,"g":23,"b":207},{"n":"ぶどうジュース","r":85,"g":0,"b":255},{"n":"絶対に終わらない課題への絶望感","r":89,"g":9,"b":170},{"n":"深夜のドライブ","r":91,"g":19,"b":236},{"n":"真冬の湖","r":92,"g":61,"b":245},{"n":"魔女の魔法","r":97,"g":19,"b":174},{"n":"ブルーベリーヨーグルト","r":102,"g":5,"b":199},{"n":"夢の中の空","r":106,"g":37,"b":244},{"n":"強く美しく","r":107,"g":0,"b":214},{"n":"毒キノコ？","r":112,"g":41,"b":255},{"n":"徹夜明け","r":112,"g":54,"b":226},{"n":"悩み事があって眠れない夜","r":115,"g":6,"b":224},{"n":"魔法使いの帽子","r":115,"g":23,"b":207},{"n":"ハロウィンの夜","r":116,"g":9,"b":170},{"n":"ゆかりご飯","r":119,"g":0,"b":178},{"n":"パンに塗りすぎたブルーベリージャム","r":122,"g":61,"b":245},{"n":"階段から落ちてできた痣","r":123,"g":19,"b":174},{"n":"才色兼備","r":127,"g":0,"b":255},{"n":"凛と咲く君","r":127,"g":19,"b":236},{"n":"沖縄の紅芋タルト","r":134,"g":5,"b":199},{"n":"揺れる黒髪と制服","r":140,"g":37,"b":244},{"n":"寒いプールの唇","r":140,"g":54,"b":226},{"n":"ライラック","r":140,"g":90,"b":242},{"n":"実は秋色の一つ","r":143,"g":0,"b":214},{"n":"イチジク","r":143,"g":9,"b":170},{"n":"沈む思考と身体","r":145,"g":23,"b":207},{"n":"バレてないよね？","r":148,"g":41,"b":255},{"n":"墓場まで持ってく","r":151,"g":6,"b":224},{"n":"復讐で解決！","r":153,"g":61,"b":245},{"n":"意味のない後悔","r":164,"g":19,"b":236},{"n":"紫陽花","r":166,"g":90,"b":242},{"n":"おんぷちゃん","r":169,"g":54,"b":226},{"n":"もう抜け出せない","r":170,"g":0,"b":255},{"n":"殺し屋の花園","r":175,"g":37,"b":244},{"n":"コスモス畑","r":176,"g":23,"b":207},{"n":"遅効性ポイズン","r":178,"g":0,"b":214},{"n":"身体に悪いガム","r":184,"g":41,"b":255},{"n":"スナックのママ","r":184,"g":61,"b":245},{"n":"フィットチーネグミ","r":187,"g":6,"b":224},{"n":"弓道着のあの子","r":191,"g":90,"b":242},{"n":"黄昏時","r":201,"g":92,"b":255},{"n":"メタモン","r":206,"g":116,"b":251},{"n":"プリキュアの変身","r":209,"g":37,"b":244},{"n":"どくどくタイプ","r":212,"g":0,"b":255},{"n":"危ない可愛さ","r":214,"g":61,"b":245},{"n":"ガブリチュウ","r":216,"g":90,"b":242},{"n":"トキシック・ラブ","r":219,"g":41,"b":255},{"n":"星空","r":0,"g":0,"b":178},{"n":"不安","r":0,"g":0,"b":214},{"n":"入力3","r":0,"g":0,"b":255},{"n":"サムライブルー","r":0,"g":36,"b":214},{"n":"真っ青","r":0,"g":43,"b":255},{"n":"夏至","r":0,"g":71,"b":214},{"n":"青いバケツ","r":0,"g":85,"b":255},{"n":"夜明けごろ","r":0,"g":107,"b":214},{"n":"Stil Water","r":0,"g":119,"b":178},{"n":"楽園","r":0,"g":127,"b":255},{"n":"吹雪のなかで","r":0,"g":143,"b":214},{"n":"バカンス","r":0,"g":170,"b":255},{"n":"夜の長さ","r":5,"g":5,"b":199},{"n":"独立の空","r":5,"g":37,"b":199},{"n":"漂流","r":5,"g":70,"b":199},{"n":"速く走れる気がした","r":5,"g":102,"b":199},{"n":"忘れ去りたい","r":5,"g":134,"b":199},{"n":"勇気の印","r":6,"g":6,"b":224},{"n":"鳴門の渦潮","r":6,"g":42,"b":224},{"n":"地球","r":6,"g":78,"b":224},{"n":"愛車","r":6,"g":115,"b":224},{"n":"不安な朝","r":6,"g":151,"b":224},{"n":"悪夢の始まり","r":9,"g":9,"b":170},{"n":"デニムジャケット","r":9,"g":36,"b":170},{"n":"ドラえもん","r":9,"g":62,"b":170},{"n":"侍","r":9,"g":89,"b":170},{"n":"雨の予感","r":9,"g":116,"b":170},{"n":"銀河","r":19,"g":19,"b":174},{"n":"スーパーマン","r":19,"g":19,"b":236},{"n":"夜明け前","r":19,"g":45,"b":174},{"n":"ハマブルー","r":19,"g":55,"b":236},{"n":"つきまとう不安","r":19,"g":71,"b":174},{"n":"青い鳥","r":19,"g":91,"b":236},{"n":"虚ろ","r":19,"g":97,"b":174},{"n":"ブルーな気持ち","r":19,"g":123,"b":174},{"n":"港の公園","r":19,"g":127,"b":236},{"n":"新しい靴で","r":19,"g":164,"b":236},{"n":"東京の夜","r":23,"g":23,"b":207},{"n":"荒波に向かう船","r":23,"g":54,"b":207},{"n":"ウッディのデニム","r":23,"g":84,"b":207},{"n":"90年代東京","r":23,"g":115,"b":207},{"n":"アメリカ西部","r":23,"g":145,"b":207},{"n":"先の見えない海","r":37,"g":5,"b":199},{"n":"ジャンプの主人公","r":37,"g":37,"b":244},{"n":"インディアンカラー","r":37,"g":71,"b":244},{"n":"若さ","r":37,"g":106,"b":244},{"n":"氷山","r":37,"g":140,"b":244},{"n":"クリームソーダ","r":37,"g":175,"b":244},{"n":"誰かの青いカーディガン","r":41,"g":41,"b":255},{"n":"STAR SPEEDER 3000","r":41,"g":76,"b":255},{"n":"日本晴","r":41,"g":112,"b":255},{"n":"朝の訪れ","r":41,"g":148,"b":255},{"n":"学校のプール","r":41,"g":184,"b":255},{"n":"ブルーブルーライト","r":42,"g":0,"b":255},{"n":"ミステリー","r":42,"g":6,"b":224},{"n":"魅惑","r":54,"g":54,"b":226},{"n":"まだ遊べる","r":54,"g":83,"b":226},{"n":"風鈴と空","r":54,"g":112,"b":226},{"n":"コパカバーナ","r":54,"g":140,"b":226},{"n":"黄金の髪と","r":54,"g":169,"b":226},{"n":"艶美","r":55,"g":19,"b":236},{"n":"吸い込まれるように","r":61,"g":61,"b":245},{"n":"理想の夏","r":61,"g":92,"b":245},{"n":"滑走","r":61,"g":122,"b":245},{"n":"青春","r":61,"g":153,"b":245},{"n":"アルプス山脈","r":61,"g":184,"b":245},{"n":"不協和音","r":71,"g":37,"b":244},{"n":"悪夢","r":76,"g":41,"b":255},{"n":"夢の中","r":90,"g":90,"b":242},{"n":"青ざめ","r":90,"g":115,"b":242},{"n":"氷河期","r":90,"g":140,"b":242},{"n":"涼しげな風","r":90,"g":166,"b":242},{"n":"実験","r":90,"g":191,"b":242},{"n":"マジックスター","r":92,"g":92,"b":255},{"n":"天国","r":92,"g":201,"b":255},{"n":"毒","r":115,"g":90,"b":242},{"n":"白昼夢","r":116,"g":116,"b":251},{"n":"不穏な空","r":116,"g":206,"b":251},{"n":"パインツリー","r":0,"g":178,"b":119},{"n":"早朝の船出","r":0,"g":178,"b":214},{"n":"25mプールの底","r":0,"g":212,"b":255},{"n":"森林浴","r":0,"g":214,"b":143},{"n":"回復ポーション","r":0,"g":214,"b":178},{"n":"人魚のうろこ","r":0,"g":214,"b":214},{"n":"クリームメロンソーダ","r":0,"g":255,"b":170},{"n":"ターコイズな憂鬱","r":0,"g":255,"b":212},{"n":"Windows Aero","r":0,"g":255,"b":255},{"n":"白鳥の湖","r":5,"g":167,"b":199},{"n":"妖精の羽","r":5,"g":199,"b":134},{"n":"ライム","r":5,"g":199,"b":167},{"n":"常夏の海","r":5,"g":199,"b":199},{"n":"猫型ロボット","r":6,"g":187,"b":224},{"n":"幸運の四葉","r":6,"g":224,"b":151},{"n":"ミントガム","r":6,"g":224,"b":187},{"n":"ピカピカの水槽","r":6,"g":224,"b":224},{"n":"満月のよる","r":9,"g":143,"b":170},{"n":"すだち君","r":9,"g":170,"b":116},{"n":"道に迷った？？","r":9,"g":170,"b":143},{"n":"遠い入り江","r":9,"g":170,"b":170},{"n":"サントリー天然水","r":13,"g":242,"b":242},{"n":"小さなくじら","r":19,"g":149,"b":174},{"n":"昆布だし","r":19,"g":174,"b":123},{"n":"わかめご飯","r":19,"g":174,"b":149},{"n":"クリーンエネルギー","r":19,"g":174,"b":174},{"n":"ブルーラズベリー味","r":19,"g":200,"b":236},{"n":"木漏れ日","r":19,"g":236,"b":164},{"n":"メロンアイス","r":19,"g":236,"b":200},{"n":"イルカの親子","r":19,"g":236,"b":236},{"n":"あの夏の青","r":23,"g":176,"b":207},{"n":"自由研究","r":23,"g":207,"b":145},{"n":"おんぶバッタ","r":23,"g":207,"b":176},{"n":"雨の日だってご機嫌","r":23,"g":207,"b":207},{"n":"メダカの学校","r":37,"g":209,"b":244},{"n":"カエルの合唱","r":37,"g":244,"b":175},{"n":"ガラスのビー玉","r":37,"g":244,"b":209},{"n":"朝の水平線","r":37,"g":244,"b":244},{"n":"マンガみたいな涙","r":41,"g":219,"b":255},{"n":"おきらくハッピー","r":41,"g":255,"b":184},{"n":"キャデラック","r":41,"g":255,"b":219},{"n":"ゲームセンター","r":41,"g":255,"b":255},{"n":"大気圏","r":54,"g":198,"b":226},{"n":"雨上がりの新緑","r":54,"g":226,"b":169},{"n":"ラムネのガラス瓶","r":54,"g":226,"b":198},{"n":"かき氷のブルーハワイ","r":54,"g":226,"b":226},{"n":"飛び込み台のしぶき","r":61,"g":214,"b":245},{"n":"５月の散歩道","r":61,"g":245,"b":184},{"n":"白猫の瞳","r":61,"g":245,"b":214},{"n":"未来が見える水晶","r":61,"g":245,"b":245},{"n":"最高の一日スタート","r":90,"g":216,"b":242},{"n":"カマキリ王国","r":90,"g":242,"b":191},{"n":"ビーズのブレスレット","r":90,"g":242,"b":216},{"n":"スターの瞼","r":90,"g":242,"b":242},{"n":"シティーポップ","r":92,"g":255,"b":201},{"n":"シュガーグリーン","r":116,"g":251,"b":206},{"n":"ワインレッドのベルベット","r":170,"g":9,"b":9},{"n":"ゴキブリ発見","r":170,"g":9,"b":36},{"n":"笑っちゃいけない空気","r":170,"g":36,"b":9},{"n":"ボスキャラ登場","r":174,"g":19,"b":19},{"n":"運転中に警察発見","r":174,"g":19,"b":45},{"n":"白雪姫が食べる毒りんご","r":174,"g":45,"b":19},{"n":"年賀状を出す瞬間","r":178,"g":0,"b":0},{"n":"ポテトのケチャップ","r":199,"g":5,"b":5},{"n":"ホットドッグのケチャップ","r":199,"g":5,"b":37},{"n":"買いたてのリップ","r":199,"g":37,"b":5},{"n":"必勝！","r":207,"g":23,"b":23},{"n":"赤いランドセル","r":207,"g":23,"b":54},{"n":"日本国旗の日の丸","r":207,"g":54,"b":23},{"n":"母の日のプレゼント","r":214,"g":0,"b":0},{"n":"バンジージャンプ直前の心","r":214,"g":0,"b":36},{"n":"信号点滅","r":214,"g":36,"b":0},{"n":"赤組のはちまき","r":224,"g":6,"b":6},{"n":"年末カウントダウン3,2,1","r":224,"g":6,"b":42},{"n":"スイミー","r":224,"g":42,"b":6},{"n":"必修1限前日の夜の心","r":226,"g":54,"b":54},{"n":"桃狩りでとった桃","r":226,"g":54,"b":83},{"n":"花火ドカーン","r":226,"g":83,"b":54},{"n":"夏祭りのりんご飴","r":236,"g":19,"b":19},{"n":"100点のはなまる","r":236,"g":19,"b":55},{"n":"花粉症の人の目","r":236,"g":55,"b":19},{"n":"バッテリー1%","r":242,"g":13,"b":13},{"n":"旅行に行く前の空港","r":242,"g":90,"b":90},{"n":"絵具でつくったピンク","r":242,"g":90,"b":115},{"n":"涼しい部屋の毛布","r":242,"g":115,"b":90},{"n":"麻辣湯辛さ8","r":244,"g":37,"b":37},{"n":"アセロラジュース","r":244,"g":37,"b":71},{"n":"思ったより熱かった唐揚げ","r":244,"g":71,"b":37},{"n":"テスト手応え0","r":245,"g":61,"b":61},{"n":"なにかが始まる予感","r":245,"g":61,"b":92},{"n":"白シャツにこぼしたオレンジジュース","r":245,"g":92,"b":61},{"n":"日焼けした肌","r":251,"g":116,"b":116},{"n":"もみじ","r":255,"g":0,"b":0},{"n":"気温35℃超え","r":255,"g":0,"b":43},{"n":"運動会優勝","r":255,"g":41,"b":41},{"n":"ドラゴンフルーツ","r":255,"g":41,"b":76},{"n":"眠すぎる1限","r":255,"g":42,"b":0},{"n":"夏に漕ぐ自転車","r":255,"g":76,"b":41},{"n":"フラミンゴ","r":255,"g":92,"b":92},{"n":"田舎道","r":0,"g":178,"b":0},{"n":"田植え","r":0,"g":214,"b":0},{"n":"青嵐","r":0,"g":214,"b":36},{"n":"帰省したおばあちゃんの家","r":0,"g":214,"b":71},{"n":"マジックスライム","r":0,"g":214,"b":107},{"n":"新たな命","r":0,"g":255,"b":0},{"n":"夏がはじける","r":0,"g":255,"b":43},{"n":"青葉の向こう側","r":0,"g":255,"b":85},{"n":"妖精との出会い","r":0,"g":255,"b":128},{"n":"人類滅亡後の地球","r":5,"g":199,"b":5},{"n":"駆け出した春","r":5,"g":199,"b":37},{"n":"風にそよぐ梢","r":5,"g":199,"b":70},{"n":"古いターコイズ","r":5,"g":199,"b":102},{"n":"光合成","r":6,"g":224,"b":6},{"n":"夏真っ盛り","r":6,"g":224,"b":42},{"n":"ラムネ越しの夏","r":6,"g":224,"b":78},{"n":"海風に揺れる木々","r":6,"g":224,"b":115},{"n":"月の若葉","r":9,"g":170,"b":9},{"n":"秘密の森","r":9,"g":170,"b":36},{"n":"ジェノベーゼ","r":9,"g":170,"b":62},{"n":"夜風に揺れる葉","r":9,"g":170,"b":89},{"n":"竹藪","r":19,"g":174,"b":19},{"n":"秘密基地の入り口","r":19,"g":174,"b":45},{"n":"絵本の中の森","r":19,"g":174,"b":71},{"n":"雨上がりの葉","r":19,"g":174,"b":97},{"n":"駆け出したくなる公園","r":19,"g":236,"b":19},{"n":"世界を知る前","r":19,"g":236,"b":55},{"n":"青葉を駆ける風","r":19,"g":236,"b":91},{"n":"水面に映る空","r":19,"g":236,"b":128},{"n":"蝉時雨","r":23,"g":207,"b":23},{"n":"葉っぱ界のエース","r":23,"g":207,"b":54},{"n":"エルフの住む森","r":23,"g":207,"b":84},{"n":"世界樹","r":23,"g":207,"b":115},{"n":"樹海","r":36,"g":170,"b":9},{"n":"夏の思い出","r":36,"g":214,"b":0},{"n":"ほうれん草","r":37,"g":199,"b":5},{"n":"連絡待ち","r":37,"g":244,"b":37},{"n":"シャインマスカット","r":37,"g":244,"b":71},{"n":"ネオン","r":37,"g":244,"b":106},{"n":"青春の音がする","r":37,"g":244,"b":140},{"n":"初夏","r":41,"g":255,"b":41},{"n":"エナジー注入","r":41,"g":255,"b":76},{"n":"メロンソーダ","r":41,"g":255,"b":112},{"n":"妖精たちのダンス","r":41,"g":255,"b":148},{"n":"青柳","r":42,"g":224,"b":6},{"n":"ハーレクイン","r":43,"g":255,"b":0},{"n":"トトロに会える森","r":45,"g":174,"b":19},{"n":"抹茶アイス","r":54,"g":207,"b":23},{"n":"青汁マシマシ","r":54,"g":226,"b":54},{"n":"エメラルドの息吹","r":54,"g":226,"b":83},{"n":"翡翠のさざ波","r":54,"g":226,"b":112},{"n":"やませ","r":54,"g":226,"b":140},{"n":"芽吹きの緑","r":55,"g":236,"b":19},{"n":"妖精の光","r":61,"g":245,"b":61},{"n":"四葉のクローバー","r":61,"g":245,"b":92},{"n":"ミント","r":61,"g":245,"b":122},{"n":"青信号","r":61,"g":245,"b":153},{"n":"深夜二時の公園","r":62,"g":170,"b":9},{"n":"ブロッコリーの森","r":70,"g":199,"b":5},{"n":"緑のトンネル","r":71,"g":174,"b":19},{"n":"焦がれる夏","r":71,"g":214,"b":0},{"n":"アマガエル","r":71,"g":244,"b":37},{"n":"レモンバーム","r":76,"g":255,"b":41},{"n":"緑の彗星","r":78,"g":224,"b":6},{"n":"若草のじゅうたん","r":83,"g":226,"b":54},{"n":"古代樹の記憶","r":84,"g":207,"b":23},{"n":"ビカビカ蛍光ペン","r":85,"g":255,"b":0},{"n":"夏が終わる前に","r":89,"g":170,"b":9},{"n":"深い森の呼吸","r":89,"g":178,"b":0},{"n":"泉のほとり","r":90,"g":242,"b":90},{"n":"森の前奏","r":90,"g":242,"b":115},{"n":"妖精の忘れ物","r":90,"g":242,"b":140},{"n":"オーロラ","r":90,"g":242,"b":166},{"n":"精霊の目覚め","r":91,"g":236,"b":19},{"n":"メロンパンの夢","r":92,"g":245,"b":61},{"n":"緑色の歓声","r":92,"g":255,"b":92},{"n":"木陰のベンチにて","r":102,"g":199,"b":5},{"n":"新品のテニスボール","r":106,"g":244,"b":37},{"n":"苔の王国","r":107,"g":214,"b":0},{"n":"妖精の舞踏会","r":112,"g":226,"b":54},{"n":"星降る植物園","r":112,"g":255,"b":41},{"n":"ずんだ餅","r":115,"g":207,"b":23},{"n":"緑の魔力","r":115,"g":224,"b":6},{"n":"微睡","r":115,"g":242,"b":90},{"n":"翡翠のペンダント","r":116,"g":251,"b":116},{"n":"雪解け","r":122,"g":245,"b":61},{"n":"オリーブ","r":140,"g":226,"b":54},{"n":"四つ葉のクローバー","r":140,"g":242,"b":90},{"n":"ライム","r":140,"g":244,"b":37},{"n":"マスカット","r":148,"g":255,"b":41},{"n":"レタス","r":153,"g":245,"b":61},{"n":"ピスタチオ","r":166,"g":242,"b":90},{"n":"穏やかな朝","r":173,"g":255,"b":92},{"n":"バレンタイン","r":170,"g":62,"b":9},{"n":"リスのおなか","r":170,"g":89,"b":9},{"n":"落葉ひらひら","r":170,"g":116,"b":9},{"n":"レザーの財布","r":174,"g":71,"b":19},{"n":"どんぐり","r":174,"g":97,"b":19},{"n":"くるくるヘア","r":178,"g":89,"b":0},{"n":"ころころ木の実","r":199,"g":70,"b":5},{"n":"焼き立てパン","r":199,"g":102,"b":5},{"n":"ごんぎつね","r":199,"g":134,"b":5},{"n":"レッサーパンダ","r":207,"g":84,"b":23},{"n":"朝のトースト","r":207,"g":115,"b":23},{"n":"つぶつぶ栗あん","r":207,"g":145,"b":23},{"n":"歯周病","r":214,"g":71,"b":0},{"n":"柿が熟れる頃","r":214,"g":107,"b":0},{"n":"熟成いくら丼","r":224,"g":78,"b":6},{"n":"干し柿","r":224,"g":115,"b":6},{"n":"ねりからし","r":224,"g":151,"b":6},{"n":"蟹クリームパスタ","r":226,"g":112,"b":54},{"n":"ハロウィンが来た！！","r":226,"g":140,"b":54},{"n":"秋が来た","r":236,"g":91,"b":19},{"n":"琵琶","r":236,"g":127,"b":19},{"n":"日焼け","r":242,"g":140,"b":90},{"n":"すっぴん","r":242,"g":166,"b":90},{"n":"オレンジシャーベット","r":242,"g":191,"b":90},{"n":"フロンティアの夕暮れ","r":244,"g":106,"b":37},{"n":"つぶつぶ酸味","r":244,"g":140,"b":37},{"n":"スモークサーモン","r":245,"g":122,"b":61},{"n":"みかんの温もり","r":245,"g":153,"b":61},{"n":"素肌","r":251,"g":184,"b":116},{"n":"ブラッドオレンジ","r":255,"g":85,"b":0},{"n":"天真爛漫","r":255,"g":112,"b":41},{"n":"おうちにかえりたい","r":255,"g":128,"b":0},{"n":"サンセット","r":255,"g":148,"b":41},{"n":"海中の星","r":255,"g":173,"b":92}];
let DICT_SNAP_MAX = 135;   // この距離以内なら辞書の名前を採用（超えたら生成名）。大きいほど辞書寄り
function colorDist2(r1,g1,b1,r2,g2,b2){ const rm=(r1+r2)/2,dr=r1-r2,dg=g1-g2,db=b1-b2; return Math.sqrt((2+rm/256)*dr*dr+4*dg*dg+(2+(255-rm)/256)*db*db); }
function nearestUnusedDict(r,g,b,used,maxD){ let bi=-1,bd=Infinity; for(let i=0;i<COLOR_DICT.length;i++){ if(used.has(i))continue; const c=COLOR_DICT[i]; const d=colorDist2(r,g,b,c.r,c.g,c.b); if(d<bd){bd=d;bi=i;} } return (bi>=0&&bd<=maxD)?{idx:bi,dist:bd}:null; }
// 抽出色を解決：辞書に近ければ辞書の色＋名前、遠ければ実際の色＋生成名。1枚で重複しないよう割当
// 色は写真のまま保持。名前は「辞書に近ければ手作り名、遠ければ生成名」。1枚で重複させない
function resolveColors(cols){
  const usedNames=new Set(), usedDict=new Set(), out=[];
  for(const c of cols){
    let name=null;
    const cand=nearestUnusedDict(c.r,c.g,c.b,usedDict,DICT_SNAP_MAX);
    if(cand){ const dn=COLOR_DICT[cand.idx].n; if(!usedNames.has(dn)){ usedDict.add(cand.idx); name=dn; } }
    if(!name){ // 生成（出力内で未使用の案を探す）
      for(let v=0;v<24;v++){ const gg=genColorName(c,v); if(!usedNames.has(gg.name)){ name=gg.name; break; } }
      if(!name) name=genColorName(c,0).name;
      if(usedNames.has(name)){ let k=2,nn=name; while(usedNames.has(nn)) { nn=name+"・"+(k++); } name=nn; }
    }
    usedNames.add(name);
    out.push({ r:c.r, g:c.g, b:c.b, hex: rgbToHex(c.r,c.g,c.b), name });  // 写真の色をそのまま採用
  }
  return out;
}

/* ===== Render: Film strip ===== */
function renderFilmStrip() {
  filmStrip.innerHTML = '';
  currentColors.forEach((color, i) => {
    const band = document.createElement('div');
    band.className = 'film-band';
    band.style.animationDelay = (i*0.06)+'s';
    const isSaved = favorites.some(c => c.hex===color.hex);
    band.innerHTML = `
      <div class="film-color" style="background:${escapeHtml(color.hex)}">
        <button class="save-btn-small${isSaved?' saved':''}" title="お気に入り">${isSaved?'✓':'+'}</button>
        <button class="rename-reveal" type="button">名前を変える</button>
      </div>
      <div class="film-label">
        <div class="film-name">${escapeHtml(color.name)}</div>
        <div class="film-hex">${escapeHtml(color.hex)}</div>
      </div>`;

    const swatch = band.querySelector('.film-color');
    // Tap the swatch to reveal the rename button (two-step, phone-friendly)
    swatch.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      const was = swatch.classList.contains('revealed');
      resetTransientUI();
      if (!was) swatch.classList.add('revealed');
    });

    band.querySelector('.save-btn-small').addEventListener('click', e => {
      e.stopPropagation();
      toggleFavorite(color.hex, color.name, e.currentTarget);
    });

    band.querySelector('.rename-reveal').addEventListener('click', e => {
      e.stopPropagation();
      swatch.classList.remove('revealed');
      openRenameModal(color.hex, color.name, newName => {
        currentColors[i].name = newName;
        renderFilmStrip();
        showToast('名前を変えました');
      });
    });

    filmStrip.appendChild(band);
  });
}

/* ===== Rename Modal (generic: works for any color source) ===== */
let renameOnSave = null;

function openRenameModal(hex, name, onSave) {
  renameOnSave = onSave;
  editSwatch.style.background = hex;
  editInput.value = name;
  editModal.classList.add('open');
  setTimeout(() => { editInput.focus(); editInput.select(); }, 50);
}

function closeRenameModal() {
  editModal.classList.remove('open');
  renameOnSave = null;
}

function commitRename() {
  const name = editInput.value.trim();
  if (name && renameOnSave) renameOnSave(name);
  closeRenameModal();
}

editSave.addEventListener('click', commitRename);
editCancel.addEventListener('click', closeRenameModal);
editInput.addEventListener('keydown', e => { if (e.key === 'Enter') commitRename(); });
editModal.addEventListener('click', e => { if (e.target === editModal) closeRenameModal(); });

/* ===== Session Save (IndexedDB) ===== */
saveSessionBtn.addEventListener('click', async () => {
  if (!currentColors.length) return;
  try {
    // Store the downscaled photo as a data URL string (survives reloads in the
    // p5 editor sandbox; Blobs + object URLs there break on reload → "？")
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    await dbPut({
      id: Date.now(),
      ts: new Date().toLocaleDateString('ja-JP'),
      thumb: dataUrl,
      colors: currentColors.map(c => ({ hex: c.hex, name: c.name }))
    });
    showToast('セッションを色棚に保存しました');
  } catch {
    showToast('保存に失敗しました');
  }
});

/* ===== Download as image (phone-ratio card: photo + generous palette) ===== */
/* ===== Preview fit: full image by default, optional crop to a format ===== */
const fitToggle = document.getElementById('fitToggle');
const FIT_CSS = { full: ['', ''], sq: ['1 / 1', 'cover'], '43': ['4 / 3', 'cover'], '169': ['16 / 9', 'cover'] };
const FIT_NUM = { full: null, sq: 1, '43': 4/3, '169': 16/9 };
let previewAR = null;   // null = full (uncropped); otherwise width/height

if (fitToggle) {
  fitToggle.querySelectorAll('.fit-btn').forEach(b => {
    b.addEventListener('click', () => {
      fitToggle.querySelectorAll('.fit-btn').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      const k = b.dataset.fit;
      preview.style.aspectRatio = FIT_CSS[k][0];
      preview.style.objectFit = FIT_CSS[k][1];
      previewAR = FIT_NUM[k];
    });
  });
}

// Draw an image/canvas cropped to cover the destination box (centered)
function drawCover(ctx, img, dx, dy, dw, dh) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.max(dw / iw, dh / ih);
  const cw = dw / s, ch = dh / s;
  ctx.drawImage(img, (iw - cw) / 2, (ih - ch) / 2, cw, ch, dx, dy, dw, dh);
}

dlBtn.addEventListener('click', () => {
  if (!currentColors.length) return;

  const sw = preview.naturalWidth || 1000, sh = preview.naturalHeight || 1333;
  const n = currentColors.length;

  // Output width; respect the chosen format, else the photo's own aspect
  const W = Math.min(1400, Math.max(1000, sw));
  const photoAR = previewAR || (sw / sh);
  const photoH = Math.round(W / photoAR);

  // Palette panel — sized from width so the colors are always large & balanced
  const swatchW = W / n;
  const titleH  = Math.round(W * 0.085);           // title strip above the colors
  const bandH   = Math.round(swatchW * 2.5);        // tall color columns
  const botPad  = Math.round(W * 0.05);
  const paletteTop = photoH;
  const bandTop = paletteTop + titleH;
  const H = photoH + titleH + bandH + botPad;

  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const oc = out.getContext('2d');

  // Background (palette panel)
  oc.fillStyle = '#F7F4EE';
  oc.fillRect(0, 0, W, H);

  // Photo (full, or cover-cropped to the chosen format)
  drawCover(oc, preview, 0, 0, W, photoH);

  // Title
  oc.textAlign = 'center';
  oc.textBaseline = 'alphabetic';
  oc.fillStyle = '#2C2820';
  oc.font = `${Math.round(titleH * 0.42)}px 'Hiragino Mincho ProN', 'Noto Serif JP', serif`;
  oc.fillText('いろものがたり', W / 2, paletteTop + titleH * 0.5);
  oc.fillStyle = '#8C7B5E';
  oc.font = `${Math.round(titleH * 0.2)}px 'Hiragino Mincho ProN', serif`;
  oc.fillText('色に、物語を。', W / 2, paletteTop + titleH * 0.8);

  // Color columns with vertical Japanese names + hex
  currentColors.forEach((color, i) => {
    const x = i * swatchW;
    const cx = x + swatchW / 2;
    oc.fillStyle = color.hex;
    oc.fillRect(x, bandTop, swatchW, bandH);

    const txt = textColorFor(color.r, color.g, color.b);
    const chars = [...color.name];
    const hexZone = swatchW * 0.62;                 // reserved space at the bottom for hex
    const availH = bandH - hexZone;
    const nameFont = Math.min(swatchW * 0.44, availH / Math.max(chars.length, 1));
    const step = nameFont * 1.12;
    let y = bandTop + nameFont * 1.1;

    oc.fillStyle = txt;
    oc.font = `${Math.round(nameFont)}px 'Hiragino Mincho ProN', 'Noto Serif JP', serif`;
    chars.forEach(ch => { oc.fillText(ch, cx, y); y += step; });

    // Hex near the bottom of the column
    oc.font = `${Math.round(swatchW * 0.15)}px monospace`;
    oc.fillStyle = txt === '#FFFFFF' ? 'rgba(255,255,255,0.75)' : 'rgba(44,40,32,0.6)';
    oc.fillText(color.hex, cx, bandTop + bandH - swatchW * 0.22);
  });

  const link = document.createElement('a');
  link.download = 'iromonogatari-' + Date.now() + '.png';
  link.href = out.toDataURL('image/png');
  link.click();
});

/* ===== Favorites (localStorage) ===== */
function persistFavorites() {
  try { localStorage.setItem('iro_favorites', JSON.stringify(favorites)); return true; }
  catch { return false; }
}

// Small thumbnail of the current photo, so a saved color remembers where it came from
function makeThumb(sourceCanvas, max) {
  const sw = sourceCanvas.width, sh = sourceCanvas.height;
  if (!sw || !sh) return '';
  const scale = Math.min(1, max / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  c.getContext('2d').drawImage(sourceCanvas, 0, 0, c.width, c.height);
  try { return c.toDataURL('image/jpeg', 0.6); } catch { return ''; }
}

function toggleFavorite(hex, name, btn) {
  const idx = favorites.findIndex(c => c.hex === hex);
  if (idx >= 0) {
    favorites.splice(idx, 1);
    btn.textContent = '+'; btn.classList.remove('saved');
    persistFavorites();
    renderFavorites();
    showToast('お気に入りから外しました');
    return;
  }
  const fav = { hex, name, thumb: makeThumb(canvas, 420), ts: new Date().toLocaleDateString('ja-JP') };
  favorites.push(fav);
  if (!persistFavorites()) {
    favorites.pop();
    showToast('保存容量がいっぱいです');
    return;
  }
  btn.textContent = '✓'; btn.classList.add('saved');
  renderFavorites();
  showToast(`「${name}」をお気に入りに追加しました`);
}

/* ===== Transient UI (reveal buttons & delete confirms) ===== */
function disarmDelete(btn) {
  btn.classList.remove('confirm');
  btn.textContent = '×';
  if (btn._confirmTimer) { clearTimeout(btn._confirmTimer); btn._confirmTimer = null; }
}

// Revert any open "名前を変える" reveals and "消す？" confirms to their resting state
function resetTransientUI() {
  document.querySelectorAll('.film-color.revealed, .umi-swatch.revealed')
    .forEach(el => el.classList.remove('revealed'));
  document.querySelectorAll('.session-del.confirm, .umi-del.confirm')
    .forEach(btn => disarmDelete(btn));
}

// Tapping anywhere that isn't the active control reverts it
document.addEventListener('click', e => {
  if (e.target.closest('.film-color.revealed') ||
      e.target.closest('.umi-swatch.revealed') ||
      e.target.closest('.session-del.confirm') ||
      e.target.closest('.umi-del.confirm')) return;
  resetTransientUI();
});

/* Two-step delete (prevents accidental one-tap deletion) */
function armConfirmDelete(btn, onConfirm) {
  btn.addEventListener('click', e => {
    e.stopPropagation();
    if (!btn.classList.contains('confirm')) {
      resetTransientUI();
      btn.classList.add('confirm');
      btn.textContent = '消す？';
      btn._confirmTimer = setTimeout(() => disarmDelete(btn), 2600);
      return;
    }
    onConfirm();
  });
}

/* ===== Album Tab (sessions grouped by date) ===== */
let sessionUrls = [];      // object URLs shown in the album (revoked on re-render)
let restoreUrl = null;     // object URL used by the restored preview

async function renderGallery() {
  if (!albumWrap) return;

  sessionUrls.forEach(u => URL.revokeObjectURL(u));
  sessionUrls = [];
  albumWrap.querySelectorAll('.album-day').forEach(e => e.remove());

  let sessions = [];
  try { sessions = await dbGetAll(); } catch {}
  sessions.sort((a, b) => b.id - a.id);

  if (!sessions.length) {
    emptySessionMsg.style.display = 'block';
    return;
  }
  emptySessionMsg.style.display = 'none';

  // Group sessions by their saved date
  const order = [], byDay = {};
  sessions.forEach(s => {
    if (!byDay[s.ts]) { byDay[s.ts] = []; order.push(s.ts); }
    byDay[s.ts].push(s);
  });

  order.forEach((day, di) => {
    const dayEl = document.createElement('div');
    dayEl.className = 'album-day';
    dayEl.style.animationDelay = (di * 0.05) + 's';
    const grid = document.createElement('div');
    grid.className = 'sessions-grid';

    byDay[day].forEach(s => {
      const card = document.createElement('div');
      card.className = 'session-card';
      const src = sessionThumbSrc(s);
      if (src.startsWith('blob:')) sessionUrls.push(src);
      const strip = s.colors.map(c => `<div class="session-strip-band" style="background:${escapeHtml(c.hex)}"></div>`).join('');
      card.innerHTML = `
        <img class="session-thumb" src="${escapeHtml(src)}" alt="">
        <div class="session-strip">${strip}</div>
        <button class="session-del" title="削除">×</button>`;
      card.addEventListener('click', () => restoreSession(s));
      armConfirmDelete(card.querySelector('.session-del'), async () => {
        await dbDelete(s.id);
        renderGallery();
        showToast('セッションを削除しました');
      });
      grid.appendChild(card);
    });

    dayEl.innerHTML = `<div class="day-label">${escapeHtml(day)}</div>`;
    dayEl.appendChild(grid);
    albumWrap.appendChild(dayEl);
  });
}

/* ===== いろのうみ: collected colors (with photo memory + sorting) ===== */
let sortMode = 'saved';   // 'saved' | 'hue'

function sortedFavorites() {
  const arr = favorites.map((f, i) => ({ f, i }));
  if (sortMode === 'hue') {
    arr.sort((A, B) => {
      const a = hueKey(A.f.hex), b = hueKey(B.f.hex);
      if (a.gray !== b.gray) return a.gray ? 1 : -1;      // vivid colors first, grays last
      if (a.gray && b.gray) return a.l - b.l;             // grays by lightness
      if (Math.round(a.h) !== Math.round(b.h)) return a.h - b.h;
      return a.l - b.l;
    });
  } else {
    arr.sort((A, B) => B.i - A.i);                        // save order, newest first
  }
  return arr.map(x => x.f);
}

function hueKey(hex) {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  return { gray: s < 0.12, h, s, l };
}

function renderFavorites() {
  if (!umiList) return;
  umiList.querySelectorAll('.umi-card').forEach(e => e.remove());
  if (!favorites.length) {
    emptyFavMsg.style.display = 'block';
    return;
  }
  emptyFavMsg.style.display = 'none';

  sortedFavorites().forEach((fav, idx) => {
    const { hex, name } = fav;
    const card = document.createElement('div');
    card.className = 'umi-card';
    card.style.animationDelay = (idx * 0.04) + 's';
    const photoHtml = fav.thumb
      ? `<img class="umi-photo" src="${escapeHtml(fav.thumb)}" alt="この色に出会った風景">`
      : `<div class="umi-photo-empty">写真<br>なし</div>`;
    card.innerHTML = `
      <div class="umi-swatch" style="background:${escapeHtml(hex)}">
        <button class="rename-reveal" type="button">名前を変える</button>
      </div>
      <div class="umi-info">
        <div class="umi-name">${escapeHtml(name)}</div>
        <div class="umi-hex">${escapeHtml(hex)}</div>
        ${fav.ts ? `<div class="umi-date">${escapeHtml(fav.ts)}</div>` : ''}
      </div>
      ${photoHtml}
      <button class="umi-del" title="削除">×</button>`;

    const swatch = card.querySelector('.umi-swatch');
    // Tap the swatch to reveal the rename button (two-step, phone-friendly)
    swatch.addEventListener('click', e => {
      if (e.target.closest('button')) return;
      const was = swatch.classList.contains('revealed');
      resetTransientUI();
      if (!was) swatch.classList.add('revealed');
    });

    card.querySelector('.rename-reveal').addEventListener('click', e => {
      e.stopPropagation();
      swatch.classList.remove('revealed');
      openRenameModal(hex, name, newName => {
        const it = favorites.find(c => c.hex === hex);
        if (it) it.name = newName;
        persistFavorites();
        renderFavorites();
        showToast('名前を変えました');
      });
    });

    const photo = card.querySelector('.umi-photo');
    if (photo) photo.addEventListener('click', () => openMemory(fav));

    armConfirmDelete(card.querySelector('.umi-del'), () => {
      const i = favorites.findIndex(c => c.hex === hex);
      if (i >= 0) favorites.splice(i, 1);
      persistFavorites();
      renderFavorites();
      showToast('お気に入りから外しました');
    });

    umiList.appendChild(card);
  });
}

/* Sort toggle */
document.querySelectorAll('.sort-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.sort-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    sortMode = btn.dataset.sort;
    renderFavorites();
  });
});

/* Memory modal: recall which photo a color came from */
function openMemory(fav) {
  memorySwatch.style.background = fav.hex;
  memoryName.textContent = fav.name;
  memoryHex.textContent = fav.hex;
  memoryDate.textContent = fav.ts ? 'ひろった日  ' + fav.ts : '';
  if (fav.thumb) {
    memoryPhoto.src = fav.thumb;
    memoryFigure.style.display = '';
  } else {
    memoryPhoto.removeAttribute('src');
    memoryFigure.style.display = 'none';
  }
  memoryModal.classList.add('open');
}

function closeMemory() { memoryModal.classList.remove('open'); }
memoryClose.addEventListener('click', closeMemory);
memoryModal.addEventListener('click', e => { if (e.target === memoryModal) closeMemory(); });

/* ===== Restore a saved session into the Home tab ===== */
function restoreSession(s) {
  // Rebuild currentColors with rgb (needed by pencils/shikishi/art)
  currentColors = s.colors.map(c => {
    const [r, g, b] = hexToRgb(c.hex);
    return { r, g, b, hex: c.hex, name: c.name };
  });

  if (restoreUrl) { URL.revokeObjectURL(restoreUrl); restoreUrl = null; }
  const src = sessionThumbSrc(s);
  if (src.startsWith('blob:')) restoreUrl = src;
  // Keep the analysis canvas in sync so re-saving / downloading works
  preview.onload = () => {
    canvas.width = preview.naturalWidth;
    canvas.height = preview.naturalHeight;
    ctx.drawImage(preview, 0, 0);
    preview.onload = null;
  };
  preview.src = src;

  uploadZone.style.display = 'none';
  resultArea.style.display = 'block';
  renderFilmStrip();

  // Switch to Home tab
  document.querySelectorAll('.screen').forEach(sc => sc.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const homeScreen = document.getElementById('screen-home');
  homeScreen.classList.add('active');
  document.querySelector('.nav-btn[data-screen="home"]').classList.add('active');
  homeScreen.scrollTop = 0;
}

/* ===== 色見本メーカー ===== */
const maker         = document.getElementById('maker');
const makerClose    = document.getElementById('makerClose');
const makerSheet    = document.getElementById('makerSheet');
const sheetGrid     = document.getElementById('sheetGrid');
const layoutPicker  = document.getElementById('layoutPicker');
const makerPrint    = document.getElementById('makerPrint');
const makerSave     = document.getElementById('makerSave');
const makerClearBtn = document.getElementById('makerClear');
const makeSwatchBtn = document.getElementById('makeSwatchBtn');
const colorSheet      = document.getElementById('colorSheet');
const colorSheetGrid  = document.getElementById('colorSheetGrid');
const colorSheetClose = document.getElementById('colorSheetClose');
const colorSheetClear = document.getElementById('colorSheetClear');

const SHEET_LAYOUTS = [
  {label:'縦2', cols:1, rows:2}, {label:'縦3', cols:1, rows:3},
  {label:'2×2', cols:2, rows:2}, {label:'2×3', cols:2, rows:3},
  {label:'3×3', cols:3, rows:3}, {label:'3×4', cols:3, rows:4},
];
const CARD_LAYOUTS = [
  {label:'1枚', cols:1, rows:1}, {label:'2×2', cols:2, rows:2},
  {label:'2×3', cols:2, rows:3}, {label:'3×3', cols:3, rows:3},
];

let makerMode = 'sheet';          // 'sheet' | 'cards'
let layout = SHEET_LAYOUTS[2];    // default 2×2
let slots = [];                   // hex | null per frame
let activeSlot = -1;

function favByHex(hex) { return favorites.find(f => f.hex === hex); }

makeSwatchBtn.addEventListener('click', openMaker);
makerClose.addEventListener('click', () => maker.classList.remove('open'));

function layoutsFor(mode) { return mode === 'sheet' ? SHEET_LAYOUTS : CARD_LAYOUTS; }

function openMaker() {
  setMode('sheet');
  maker.classList.add('open');
}

function setMode(mode) {
  makerMode = mode;
  document.querySelectorAll('.maker-mode').forEach(x => x.classList.toggle('active', x.dataset.mmode === mode));
  layout = layoutsFor(mode)[mode === 'sheet' ? 2 : 0];   // sheet→2×2, cards→1枚
  slots = new Array(layout.cols * layout.rows).fill(null);
  activeSlot = -1;
  makerSave.style.display = mode === 'sheet' ? '' : 'none';
  renderLayoutPicker();
  renderMakerSheet();
}

document.querySelectorAll('.maker-mode').forEach(b => {
  b.addEventListener('click', () => setMode(b.dataset.mmode));
});

function renderLayoutPicker() {
  layoutPicker.innerHTML = '';
  layoutsFor(makerMode).forEach(L => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'layout-btn' + (L.cols === layout.cols && L.rows === layout.rows ? ' active' : '');
    const cells = Array.from({ length: L.cols * L.rows }, () => '<i></i>').join('');
    btn.innerHTML = `<span class="layout-mini" style="grid-template-columns:repeat(${L.cols},1fr)">${cells}</span><span class="layout-label">${L.label}</span>`;
    btn.addEventListener('click', () => applyLayout(L));
    layoutPicker.appendChild(btn);
  });
}

function applyLayout(L) {
  const filled = slots.filter(Boolean);     // keep already-placed colors
  layout = L;
  slots = new Array(L.cols * L.rows).fill(null);
  filled.slice(0, slots.length).forEach((hex, i) => { slots[i] = hex; });
  activeSlot = -1;
  renderLayoutPicker();
  renderMakerSheet();
}

makerPrint.addEventListener('click', printMaker);
makerSave.addEventListener('click', saveSheetImage);
makerClearBtn.addEventListener('click', () => {
  slots = new Array(layout.cols * layout.rows).fill(null);
  renderMakerSheet();
});

/* Bottom sheet: pick a color (shown with its linked photo) into the active frame */
function openColorSheet(idx) {
  activeSlot = idx;
  renderColorSheetGrid();
  colorSheetClear.style.display = slots[idx] ? '' : 'none';
  colorSheet.classList.add('open');
  renderMakerSheet();
}

function closeColorSheet() {
  colorSheet.classList.remove('open');
  activeSlot = -1;
  renderMakerSheet();
}

colorSheetClose.addEventListener('click', closeColorSheet);
colorSheet.addEventListener('click', e => { if (e.target === colorSheet) closeColorSheet(); });
colorSheetClear.addEventListener('click', () => {
  if (activeSlot >= 0) slots[activeSlot] = null;
  closeColorSheet();
});

function renderColorSheetGrid() {
  colorSheetGrid.innerHTML = '';
  if (!favorites.length) {
    colorSheetGrid.innerHTML = '<div class="empty-msg">集めた色がありません。ホームで色をひろってください。</div>';
    return;
  }
  favorites.forEach(f => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'cs-item' + (slots[activeSlot] === f.hex ? ' sel' : '');
    const lc = labelColor(f.hex);
    const photo = f.thumb
      ? `<img class="cs-photo" src="${escapeHtml(f.thumb)}" alt="">`
      : `<div class="cs-photo cs-nophoto">写真なし</div>`;
    item.innerHTML = `
      <div class="cs-head" style="background:${escapeHtml(f.hex)}">
        <span class="cs-name" style="color:${escapeHtml(lc)}">${escapeHtml(f.name)}</span>
        <span class="cs-hex" style="color:${escapeHtml(lc)}">${escapeHtml(f.hex)}</span>
      </div>
      ${photo}`;
    item.addEventListener('click', () => {
      if (activeSlot >= 0) slots[activeSlot] = f.hex;
      closeColorSheet();
    });
    colorSheetGrid.appendChild(item);
  });
}

function renderMakerSheet() {
  const isSheet = makerMode === 'sheet';
  makerSheet.classList.toggle('fixed-page', isSheet);
  sheetGrid.className = 'sheet-grid ' + (isSheet ? 'mode-sheet' : 'mode-cards');
  sheetGrid.style.gridTemplateColumns = `repeat(${layout.cols}, 1fr)`;
  sheetGrid.style.gridTemplateRows = isSheet ? `repeat(${layout.rows}, 1fr)` : '';

  sheetGrid.innerHTML = '';
  slots.forEach((hex, idx) => {
    if (!hex) { sheetGrid.appendChild(buildEmptySlot(idx)); return; }
    const fav = favByHex(hex) || { hex, name: hex };
    sheetGrid.appendChild(isSheet ? buildSwatchTile(fav, idx) : buildPrintCard(fav, idx));
  });
}

function buildEmptySlot(idx) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'slot-empty' + (makerMode === 'cards' ? ' slot-card' : '') + (idx === activeSlot ? ' picked' : '');
  el.innerHTML = '<span>＋</span>';
  el.addEventListener('click', () => openColorSheet(idx));
  return el;
}

function buildSwatchTile(fav, idx) {
  const lc = labelColor(fav.hex);
  const el = document.createElement('div');
  el.className = 'swatch-tile' + (idx === activeSlot ? ' picked' : '');
  el.style.background = fav.hex;
  el.innerHTML = `
    <div class="swatch-name" style="color:${escapeHtml(lc)}">${escapeHtml(fav.name)}</div>
    <div class="swatch-hex" style="color:${escapeHtml(lc)}">${escapeHtml(fav.hex)}</div>`;
  el.addEventListener('click', () => openColorSheet(idx));
  return el;
}

function buildPrintCard(fav, idx) {
  const el = document.createElement('div');
  el.className = 'print-card' + (idx === activeSlot ? ' picked' : '');
  const photo = fav.thumb
    ? `<img class="pc-photo" src="${escapeHtml(fav.thumb)}" alt="">`
    : `<div class="pc-noimg">写真なし</div>`;
  el.innerHTML = `
    <div class="pc-banner" style="background:${escapeHtml(fav.hex)}"></div>
    <div class="pc-name">${escapeHtml(fav.name)}</div>
    <div class="pc-hex">${escapeHtml(fav.hex)}</div>
    ${photo}
    <div class="pc-cap">この色に出会った風景</div>
    ${fav.ts ? `<div class="pc-date">ひろった日 ${escapeHtml(fav.ts)}</div>` : ''}`;
  el.addEventListener('click', () => openColorSheet(idx));
  return el;
}

// Build the color-sample sheet as a canvas (fixed 3:4 page)
function renderSheetCanvas() {
  const cols = layout.cols, rows = layout.rows;
  const W = 1200, H = 1600;                 // fixed 3:4 page
  const pad = Math.round(W * 0.045);
  const gridW = W - pad*2, gridH = H - pad*2;
  const gap = Math.round(gridW * 0.04);
  const cellW = (gridW - (cols-1)*gap) / cols;
  const cellH = (gridH - (rows-1)*gap) / rows;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#F7F4EE'; x.fillRect(0, 0, W, H);
  slots.forEach((hex, i) => {
    if (!hex) return;
    const fav = favByHex(hex) || { hex, name: hex };
    const col = i % cols, row = Math.floor(i / cols);
    const px = pad + col*(cellW+gap), py = pad + row*(cellH+gap);
    const cm = Math.min(cellW, cellH), ip = cm*0.09;
    roundRectPath(x, px, py, cellW, cellH, cm*0.06);
    x.fillStyle = fav.hex; x.fill();
    const lc = labelColor(fav.hex);
    x.fillStyle = lc; x.textAlign = 'left';
    x.textBaseline = 'top';
    x.font = `600 ${Math.round(cm*0.11)}px 'Hiragino Mincho ProN', serif`;
    wrapVertical(x, fav.name, px + ip, py + ip, cellW - ip*2, Math.round(cm*0.14));
    x.textBaseline = 'alphabetic';
    x.font = `${Math.round(cm*0.06)}px monospace`;
    x.fillText(fav.hex, px + ip, py + cellH - ip);
  });
  return c;
}

function saveSheetImage() {
  if (makerMode !== 'sheet' || !slots.some(Boolean)) return;
  const link = document.createElement('a');
  link.download = 'iro-swatch-' + Date.now() + '.png';
  link.href = renderSheetCanvas().toDataURL('image/png');
  link.click();
}

function loadImg(src) {
  return new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
}

// Build the memory-cards sheet as a canvas (cards keep 63:88 ratio)
async function renderCardsCanvas() {
  const cols = layout.cols, rows = layout.rows;
  const imgs = {};
  await Promise.all(slots.map(async hex => {
    if (!hex || imgs[hex]) return;
    const fav = favByHex(hex);
    if (fav && fav.thumb) imgs[hex] = await loadImg(fav.thumb);
  }));
  const cardW = 440, cardH = Math.round(cardW * 88 / 63);
  const gap = Math.round(cardW * 0.08), pad = Math.round(cardW * 0.12);
  const W = pad*2 + cols*cardW + (cols-1)*gap;
  const H = pad*2 + rows*cardH + (rows-1)*gap;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#F2EEE6'; x.fillRect(0, 0, W, H);
  slots.forEach((hex, i) => {
    if (!hex) return;
    const fav = favByHex(hex) || { hex, name: hex };
    const col = i % cols, row = Math.floor(i / cols);
    drawMemoryCard(x, fav, pad + col*(cardW+gap), pad + row*(cardH+gap), cardW, cardH, imgs[hex]);
  });
  return c;
}

function drawMemoryCard(x, fav, cx, cy, w, h, img) {
  const pad = w*0.07, r = w*0.05;
  roundRectPath(x, cx, cy, w, h, r); x.fillStyle = '#F7F4EE'; x.fill();
  x.lineWidth = 1; x.strokeStyle = 'rgba(44,40,32,0.12)'; x.stroke();
  const ix = cx + pad, iw = w - pad*2;
  let y = cy + pad;
  const bh = h*0.1;
  roundRectPath(x, ix, y, iw, bh, r*0.5); x.fillStyle = fav.hex; x.fill();
  y += bh + h*0.03;
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.fillStyle = '#2C2820'; x.font = `${Math.round(w*0.09)}px 'Hiragino Mincho ProN', serif`;
  x.fillText(fav.name, cx + w/2, y + w*0.08); y += w*0.13;
  x.fillStyle = '#B0A090'; x.font = `${Math.round(w*0.05)}px monospace`;
  x.fillText(fav.hex, cx + w/2, y); y += h*0.025;
  const capH = h*0.13;
  const ph = (cy + h - pad - capH) - y;
  if (ph > 10) {
    if (img) {
      x.save(); roundRectPath(x, ix, y, iw, ph, r*0.5); x.clip();
      const s = Math.max(iw/img.width, ph/img.height), dw = img.width*s, dh = img.height*s;
      x.drawImage(img, ix + (iw-dw)/2, y + (ph-dh)/2, dw, dh); x.restore();
    } else {
      roundRectPath(x, ix, y, iw, ph, r*0.5); x.fillStyle = '#EDE8DE'; x.fill();
      x.fillStyle = '#C6BBA8'; x.font = `${Math.round(w*0.05)}px 'Hiragino Mincho ProN', serif`;
      x.fillText('写真なし', cx + w/2, y + ph/2);
    }
    y += ph;
  }
  x.fillStyle = '#8C7B5E'; x.font = `${Math.round(w*0.045)}px 'Hiragino Mincho ProN', serif`;
  x.fillText('この色に出会った風景', cx + w/2, y + capH*0.42);
  if (fav.ts) {
    x.fillStyle = '#C6BBA8'; x.font = `${Math.round(w*0.04)}px 'Hiragino Mincho ProN', serif`;
    x.fillText('ひろった日 ' + fav.ts, cx + w/2, y + capH*0.78);
  }
}

// Print the baked image so colors always appear (not gated by "background graphics")
async function printMaker() {
  if (!slots.some(Boolean)) { showToast('先に色を入れてください'); return; }
  let canvas;
  try {
    canvas = makerMode === 'sheet' ? renderSheetCanvas() : await renderCardsCanvas();
  } catch { showToast('印刷用の画像を作れませんでした'); return; }
  let img = document.getElementById('printImg');
  if (!img) { img = document.createElement('img'); img.id = 'printImg'; document.body.appendChild(img); }
  const cleanup = () => { if (img.parentNode) img.remove(); window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  img.onload = () => { window.print(); setTimeout(cleanup, 1500); };
  img.src = canvas.toDataURL('image/png');
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}
function wrapVertical(ctx, text, x, y, maxW, lh) {
  const chars = [...text];
  let line = '', yy = y;
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxW && line) { ctx.fillText(line, x, yy); line = ch; yy += lh; }
    else line += ch;
  }
  if (line) ctx.fillText(line, x, yy);
}

/* ===== 他アプリへ書き出し（あつめた色） ===== */
const exportBtn   = document.getElementById('exportBtn');
const exportSheet = document.getElementById('exportSheet');
const exportClose = document.getElementById('exportClose');
const exportNote  = document.getElementById('exportNote');

function downloadFile(filename, data, mime) {
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch { return false; }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    showToast('コピーしました');
    return;
  } catch {}
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.focus(); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch {}
  ta.remove();
  showToast(ok ? 'コピーしました' : 'コピーできませんでした（公開URLでお試しください）');
}

// Adobe Swatch Exchange (.ase) — Figma(プラグイン)/Photoshop/Illustrator/Procreate
function buildAse(colors) {
  let total = 12;
  for (const c of colors) total += 28 + 2 * c.name.length;
  const dv = new DataView(new ArrayBuffer(total));
  let o = 0;
  const wu8 = v => { dv.setUint8(o, v); o += 1; };
  const wu16 = v => { dv.setUint16(o, v, false); o += 2; };
  const wu32 = v => { dv.setUint32(o, v, false); o += 4; };
  const wf32 = v => { dv.setFloat32(o, v, false); o += 4; };
  'ASEF'.split('').forEach(ch => wu8(ch.charCodeAt(0)));
  wu16(1); wu16(0); wu32(colors.length);
  for (const c of colors) {
    const [r, g, b] = hexToRgb(c.hex);
    const units = c.name.length + 1;
    wu16(0x0001); wu32(2 + 2 * units + 4 + 12 + 2);
    wu16(units);
    for (let i = 0; i < c.name.length; i++) wu16(c.name.charCodeAt(i));
    wu16(0);
    'RGB '.split('').forEach(ch => wu8(ch.charCodeAt(0)));
    wf32(r / 255); wf32(g / 255); wf32(b / 255);
    wu16(2);
  }
  return dv.buffer;
}

// GIMP palette (.gpl) — Krita/GIMP など
function buildGpl(colors) {
  let s = 'GIMP Palette\nName: いろものがたり\nColumns: 0\n#\n';
  for (const c of colors) {
    const [r, g, b] = hexToRgb(c.hex);
    s += `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${c.name}\n`;
  }
  return s;
}

function openExport() {
  if (!favorites.length) { showToast('まだ色がありません。ホームで色を保存してください'); return; }
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  exportNote.textContent = local
    ? '※ p5のプレビューではコピー/保存が制限される場合があります。公開URLなら確実に動きます。'
    : `あつめた色：${favorites.length}色`;
  exportSheet.classList.add('open');
}

if (exportBtn) {
  exportBtn.addEventListener('click', openExport);
  exportClose.addEventListener('click', () => exportSheet.classList.remove('open'));
  exportSheet.addEventListener('click', e => { if (e.target === exportSheet) exportSheet.classList.remove('open'); });
  exportSheet.querySelectorAll('.exp-opt').forEach(btn => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.exp;
      if (kind === 'hex') {
        copyText(favorites.map(f => f.hex).join('\n'));
      } else if (kind === 'css') {
        const css = ':root{\n' + favorites.map((f, i) => `  --iro-${i + 1}: ${f.hex}; /* ${f.name} */`).join('\n') + '\n}';
        copyText(css);
      } else if (kind === 'ase') {
        downloadFile('iromonogatari-palette.ase', buildAse(favorites), 'application/octet-stream')
          ? showToast('.ase を書き出しました') : showToast('書き出せませんでした');
      } else if (kind === 'gpl') {
        downloadFile('iromonogatari-palette.gpl', buildGpl(favorites), 'text/plain')
          ? showToast('.gpl を書き出しました') : showToast('書き出せませんでした');
      }
      exportSheet.classList.remove('open');
    });
  });
}

/* ===== Init ===== */
if (albumWrap) renderGallery();
renderFavorites();
