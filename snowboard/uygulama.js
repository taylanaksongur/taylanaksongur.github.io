/* Aksi Kayak — Sarıkamış grup konum haritası.
   Konum arka planda OwnTracks'ten gelir; bu sayfa haritayı gösterir, açıkken web konumunu da yollar. */
import * as maplibregl from './kutuphane/maplibre-gl.mjs';

const VARSAYILAN_SUNUCU = 'https://aksi.aksisystems.workers.dev';
const SUNUCU = (() => {
  try {
    const q = new URLSearchParams(location.search).get('sunucu');
    const izinli = /^(https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;
    if (q === 'canli') localStorage.removeItem('kayak-sunucu');
    else if (q && izinli.test(q)) localStorage.setItem('kayak-sunucu', q);
    const k = localStorage.getItem('kayak-sunucu');
    return k && izinli.test(k) ? k : VARSAYILAN_SUNUCU;
  } catch { return VARSAYILAN_SUNUCU; }
})();
const MERKEZ = [42.577, 40.307];
const ESKI_SN = 120;
const $ = (s) => document.querySelector(s);
const ls = {
  al(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  koy(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  sil(k) { try { localStorage.removeItem(k); } catch { } },
};
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ANDROID = /Android/.test(navigator.userAgent);
// Kayak iOS uygulaması içinde mi? (uygulama konumu arka planda kendisi gönderir; OwnTracks gerekmez)
const UYGULAMA = !!(window.KAYAK_UYGULAMA && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kayak);
const yerel = (m) => { try { window.webkit.messageHandlers.kayak.postMessage(m); } catch { } };
let uygulamaDurum = null;
window.kayakUygulamaDurum = (d) => { uygulamaDurum = d; if (!$('#kurulum').classList.contains('gizli')) kurulumCiz(); };
const KURULU = UYGULAMA || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let kimlik = ls.al('kayak-kimlik');      // {id, anahtar, ad}
let benBilgi = null;                     // /ben cevabı
let veri = null;                         // /harita cevabı
const aksiBelirtec = () => { try { return localStorage.getItem('aksi-oturum'); } catch { return null; } };

function bildir(m, sure = 2600) {
  const k = $('#bildirim-kutu'); k.textContent = m; k.classList.remove('gizli');
  clearTimeout(bildir.t); bildir.t = setTimeout(() => k.classList.add('gizli'), sure);
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const once = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 45 ? 'şimdi' : s < 3600 ? Math.round(s / 60) + ' dk önce' : Math.round(s / 3600) + ' sa önce'; };
function mesafe(a, b) {
  const R = 6371000, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const mYaz = (m) => m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1) + ' km';

// Grup sunucu adresi: davet koduyla kurulan gruplar /g/KOD altında; kodsuz eski kayıt ana gruba gider.
const TABAN = () => SUNUCU + (kimlik && kimlik.grup ? '/g/' + kimlik.grup : '');
async function api(yol, { method = 'GET', govde, yonetici, aksi, taban } = {}) {
  const h = {};
  if (govde) h['Content-Type'] = 'application/json';
  if (yonetici && !aksi && kimlik && kimlik.yonetici) h['X-Kayak'] = kimlik.id + ':' + kimlik.anahtar;
  else if (yonetici) h.Authorization = 'Bearer ' + aksiBelirtec();
  else if (kimlik) h['X-Kayak'] = kimlik.id + ':' + kimlik.anahtar;
  let c;
  try { c = await fetch((taban || TABAN()) + yol, { method, headers: h, body: govde ? JSON.stringify(govde) : undefined }); }
  catch { const e = new Error('İnternet yok'); e.ag = true; throw e; }
  const v = await c.json().catch(() => ({}));
  if (!c.ok) { const e = new Error(v.hata || 'Hata ' + c.status); e.durum = c.status; throw e; }
  return v;
}

// ---------------- ekranlar ----------------
const EKRANLAR = ['#giris', '#kurulum', '#harita-ekran', '#yonetim'];
function goster(s) { for (const e of EKRANLAR) $(e).classList.toggle('gizli', e !== s); }

function yonlendir() {
  const h = location.hash;
  if (h === '#yonetim') { goster('#yonetim'); yonetimAc(); return; }
  if (!kimlik) { goster('#giris'); return; }
  if (h === '#sohbet' && ls.al('kayak-kurulum-tamam') && !$('#harita-ekran').classList.contains('gizli')) { sohbetAc(); return; }
  if (h === '#kurulum' || !ls.al('kayak-kurulum-tamam') || (benBilgi && benBilgi.durum !== 'onayli')) { goster('#kurulum'); kurulumAc(); return; }
  goster('#harita-ekran'); haritaAc();
}
addEventListener('hashchange', yonlendir);

// ---------------- 1. katılım ----------------
function swTaban() { try { caches.open('kayak-ayar').then((c) => c.put('/snowboard/__taban', new Response(TABAN()))); } catch { } }
function kimlikKoy(v, ek) { kimlik = { id: v.id, anahtar: v.anahtar, ad: v.ad, ...ek }; ls.koy('kayak-kimlik', kimlik); swTaban(); }
const kodAl = () => $('#kod').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
$('#katil').onclick = async () => {
  const ad = $('#ad').value.trim(), kod = kodAl();
  $('#giris-hata').textContent = '';
  if (!/^[A-Z0-9]{6}$/.test(kod)) { $('#giris-hata').textContent = 'Davet kodunu yaz (6 karakter).'; return; }
  if (ad.length < 2) { $('#giris-hata').textContent = 'Adını yaz.'; return; }
  $('#katil').disabled = true;
  try {
    const v = await api('/katil', { method: 'POST', govde: { ad }, taban: SUNUCU + '/g/' + kod });
    kimlikKoy(v, { grup: kod });
    location.hash = '#kurulum'; yonlendir();
  } catch (e) { $('#giris-hata').textContent = e.message; }
  $('#katil').disabled = false;
};
$('#ad').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#katil').click(); });
let kodZaman = null;
$('#kod').addEventListener('input', () => {
  const kod = kodAl(); $('#kod').value = kod; clearTimeout(kodZaman);
  if (kod.length !== 6) { $('#kod-bilgi').textContent = ''; return; }
  kodZaman = setTimeout(async () => {
    try { const g = await api('/bilgi', { taban: SUNUCU + '/g/' + kod }); $('#kod-bilgi').innerHTML = '✓ Grup: <b>' + esc(g.ad) + '</b>' + (g.onayGerekli ? ' (onaylı katılım)' : ''); }
    catch (e) { $('#kod-bilgi').innerHTML = '<span style="color:var(--tehlike)">' + esc(e.message) + '</span>'; }
  }, 250);
});
$('#grup-kur').onclick = async () => {
  const grupAd = $('#grup-ad').value.trim(), ad = $('#kur-ad').value.trim();
  $('#kur-hata').textContent = '';
  if (grupAd.length < 2) { $('#kur-hata').textContent = 'Grup adını yaz.'; return; }
  if (ad.length < 2) { $('#kur-hata').textContent = 'Adını yaz.'; return; }
  $('#grup-kur').disabled = true;
  try {
    const v = await api('/grup-kur', { method: 'POST', govde: { grupAd, ad }, taban: SUNUCU });
    kimlikKoy(v, { grup: v.kod, yonetici: true });
    bildir('Grup kuruldu. Davet kodu: ' + v.kod + ' — Menü → Yönetim → Paylaş', 6000);
    location.hash = '#kurulum'; yonlendir();
  } catch (e) { $('#kur-hata').textContent = e.message; }
  $('#grup-kur').disabled = false;
};
(() => { const g = new URLSearchParams(location.search).get('g'); if (g) { $('#kod').value = g.toUpperCase(); $('#kod').dispatchEvent(new Event('input')); } })();

// ---------------- 2. kurulum ----------------
let kurulumZaman = null, kurulumPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); kurulumPrompt = e; });

function otLinki() {
  const a = (benBilgi && benBilgi.otAyar) || { monitoring: 2, locatorInterval: 30, locatorDisplacement: 50 };
  // iOS OwnTracks yapılandırmayı doğrularken tanımadığı anahtarı reddedebilir: yalnız iki uygulamanın da bildiği anahtarlar.
  const cfg = {
    _type: 'configuration', mode: 3, url: TABAN() + '/ot', auth: true, username: kimlik.id, password: kimlik.anahtar,
    deviceId: 'telefon', tid: (benBilgi && benBilgi.tid) || 'KY', cmd: true, remoteConfiguration: true, ...a,
  };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(cfg))));
  return 'owntracks:///config?inline=' + encodeURIComponent(b64);
}

async function benYenile() {
  try {
    benBilgi = await api('/ben');
    if (kimlik && (!!benBilgi.yonetici !== !!kimlik.yonetici || (benBilgi.grup && benBilgi.grup.ad !== kimlik.grupAd))) { kimlik.yonetici = !!benBilgi.yonetici; kimlik.grupAd = benBilgi.grup && benBilgi.grup.ad; ls.koy('kayak-kimlik', kimlik); }
    uygulamayaKimlik(); return benBilgi;
  }
  catch (e) {
    if (e.durum === 401) { // kayıt silinmiş / reddedilmiş
      ls.sil('kayak-kimlik'); ls.sil('kayak-kurulum-tamam'); kimlik = null; benBilgi = null;
      bildir('Kaydın bulunamadı, yeniden katıl.', 4000); location.hash = ''; yonlendir();
    }
    return null;
  }
}

function uygulamayaKimlik() {
  if (UYGULAMA && kimlik && benBilgi && benBilgi.durum === 'onayli') yerel({ tur: 'kimlik', id: kimlik.id, anahtar: kimlik.anahtar, sunucu: TABAN() });
}
function kurulumCiz() {
  $('#k-ad').textContent = kimlik.ad;
  $('#ot-ios').classList.toggle('gizli', ANDROID);
  $('#ot-android').classList.toggle('gizli', IOS);
  $('#ios-uygulama').classList.toggle('gizli', !IOS);
  const indirdi = !!ls.al('kayak-indirdim');
  $('#adim-indir').classList.toggle('tamam', indirdi);
  const onayli = benBilgi && benBilgi.durum === 'onayli';
  $('#adim-onay').classList.toggle('tamam', !!onayli);
  $('#onay-metin').innerHTML = onayli ? 'Onaylandın ✓' : (benBilgi && benBilgi.bitti ? 'Takip şu an kapalı.' : '<span class="bekle"></span>Taylan\'ın onayı bekleniyor…');
  const bagla = $('#ot-bagla');
  bagla.classList.toggle('gizli', !onayli);
  if (onayli) bagla.href = otLinki();
  const baglandi = !!ls.al('kayak-baglandi');
  $('#adim-bagla').classList.toggle('tamam', baglandi);
  $('#elle').classList.toggle('gizli', !onayli);
  if (onayli) {
    $('#elle-url').textContent = TABAN() + '/ot'; $('#elle-kul').textContent = kimlik.id; $('#elle-sif').textContent = kimlik.anahtar;
  }
  $('#bagla-not').textContent = onayli ? (IOS ? 'Önce OwnTracks\'te bir kez: sol üst (i) → Ayarlar → en alta kaydır → Remote Control → “Allow external configuration” anahtarını aç. Sonra bu düğmeye dokun ve çıkan “Configuration changes” uyarısını onayla.' : 'OwnTracks açılınca “İçe aktar”a dokun.') : 'Onaydan sonra açılır.';
  const bildirimVar = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  $('#adim-ekle').classList.toggle('tamam', KURULU && bildirimVar);
  $('#ana-ekrana-ekle').classList.toggle('gizli', KURULU);
  $('#ekle-metin').innerHTML = KURULU ? 'Ana ekrandan açtın ✓ Şimdi bildirimleri aç (buluşma ve acil uyarıları için).'
    : IOS ? 'Safari\'de alttaki <b style="display:inline">⋯ / ≡</b> → <b style="display:inline">Paylaş ⬆︎</b> → <b style="display:inline">Ana Ekrana Ekle</b>. Sonra ana ekrandaki “Kayak” simgesinden açıp bildirimleri aç.'
      : 'Düğmeye dokun ya da tarayıcı menüsünden “Ana ekrana ekle”.';
  $('#bildirim-ac').classList.toggle('gizli', IOS && !KURULU);
  $('#haritaya-gec').disabled = !onayli;
  if (UYGULAMA) {
    ['#adim-indir', '#adim-bagla', '#adim-ekle'].forEach((s) => $(s).classList.add('gizli'));
    const iz = $('#adim-izin'); iz.classList.remove('gizli');
    const d = uygulamaDurum || {}, her = d.konumIzni === 'her-zaman';
    iz.classList.toggle('tamam', her && d.bildirim);
    $('#izin-metin').innerHTML = !onayli ? 'Onaydan sonra sorulur.'
      : her ? 'Konum: Her Zaman ✓' + (d.tamKonum === false ? ' — <b style="display:inline">Tam Konum</b>\'u da aç.' : '') + (d.bildirim ? '<br>Bildirimler açık ✓' : '<br>Buluşma, acil ve sohbet uyarıları için bildirimlere izin ver.')
        : d.konumIzni === 'sorulmadi' ? 'İzin penceresi gelince “Uygulamayı Kullanırken”, sonra “Her Zaman Kullan”ı seç.'
          : 'Telefon cebindeyken de görünmen için: Ayarlar → Kayak → Konum → <b style="display:inline">Her Zaman</b> ve Tam Konum açık.';
    $('#izin-ayarlar').classList.toggle('gizli', !onayli || her);
    $('#izin-bildirim').classList.toggle('gizli', !onayli || !!d.bildirim);
  }
}

async function kurulumAc() {
  kurulumCiz();
  await benYenile(); if (!kimlik) return;
  kurulumCiz();
  clearInterval(kurulumZaman);
  kurulumZaman = setInterval(async () => {
    if (document.hidden || $('#kurulum').classList.contains('gizli')) return;
    if (benBilgi && benBilgi.durum === 'onayli') { clearInterval(kurulumZaman); return; }
    await benYenile(); if (kimlik) kurulumCiz();
  }, 8000);
}
document.querySelectorAll('[data-kopyala]').forEach((b) => b.onclick = async () => {
  const m = $('#' + b.dataset.kopyala).textContent;
  try { await navigator.clipboard.writeText(m); bildir('Kopyalandı ✓'); } catch { bildir(m, 6000); }
});
$('#izin-ayarlar').onclick = () => yerel({ tur: 'ayarlar' });
$('#izin-bildirim').onclick = () => yerel({ tur: 'bildirimIzni' });
$('#indirdim').onclick = () => { ls.koy('kayak-indirdim', true); kurulumCiz(); };
$('#ot-bagla').addEventListener('click', () => { ls.koy('kayak-baglandi', true); setTimeout(kurulumCiz, 800); });
$('#ana-ekrana-ekle').onclick = async () => {
  if (kurulumPrompt) { kurulumPrompt.prompt(); await kurulumPrompt.userChoice.catch(() => { }); kurulumPrompt = null; }
  else if (!IOS) bildir('Tarayıcı menüsü ⋮ → Ana ekrana ekle', 5000);
};
$('#bildirim-ac').onclick = () => bildirimAc(false).then(kurulumCiz);
$('#haritaya-gec').onclick = () => { ls.koy('kayak-kurulum-tamam', true); location.hash = ''; yonlendir(); };
$('#kayit-sil').onclick = (e) => {
  e.preventDefault();
  if (!confirm('Bu cihazdaki kaydın silinsin mi? Yeniden katılman gerekir.')) return;
  ['kayak-kimlik', 'kayak-kurulum-tamam', 'kayak-baglandi'].forEach(ls.sil); yerel({ tur: 'cikis' }); kimlik = null; benBilgi = null; location.hash = ''; yonlendir();
};

// ---------------- bildirim (Web Push) ----------------
const b64ToU8 = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
async function bildirimAc(yonetici) {
  if (UYGULAMA && !yonetici) { yerel({ tur: 'bildirimIzni' }); return; }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { bildir(IOS ? 'Önce ana ekrana ekle, oradan açınca bildirim açılır.' : 'Bu tarayıcı bildirim desteklemiyor.', 5000); return; }
  try {
    const izin = await Notification.requestPermission();
    if (izin !== 'granted') { bildir('Bildirim izni verilmedi.'); return; }
    const kayit = await navigator.serviceWorker.ready;
    const { anahtar } = await api('/vapid');
    let sub = await kayit.pushManager.getSubscription();
    if (!sub) sub = await kayit.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(anahtar) });
    if (yonetici) await yApi('/y/push', { method: 'POST', govde: { sub: sub.toJSON() } }); else await api('/push', { method: 'POST', govde: { sub: sub.toJSON() } });
    bildir('Bildirimler açık ✓');
  } catch (e) { bildir('Bildirim açılamadı: ' + e.message, 5000); }
}

// ---------------- 3. harita ----------------
let harita = null, haritaHazir = false, yenileZaman = null, izlenen = null, tumIzler = false;
const isaretler = new Map(), olayIsaretleri = new Map();
let benimKonum = null, sonWebGonderim = 0, izleyici = null, bulusmaSec = false, gizlenenOlaylar = new Set(ls.al('kayak-gizlenen-olay') || []);

// ---- Kayak merkezleri: her merkezin vektör haritası ve pistleri telefonda (IndexedDB) saklanır ----
const MERKEZ_URL = new URL('harita/', location.href).href;
const depo = (() => {
  let db = null;
  const ac = () => db || (db = new Promise((ok, red) => { const r = indexedDB.open('kayak-harita', 1); r.onupgradeneeded = () => r.result.createObjectStore('d'); r.onsuccess = () => ok(r.result); r.onerror = () => red(r.error); }));
  const is = (mod, f) => ac().then((d) => new Promise((ok, red) => { const t = d.transaction('d', mod); const r = f(t.objectStore('d')); t.oncomplete = () => ok(r && r.result); t.onerror = () => red(t.error); }));
  return { al: (k) => is('readonly', (o) => o.get(k)), koy: (k, v) => is('readwrite', (o) => o.put(v, k)), sil: (k) => is('readwrite', (o) => o.delete(k)) };
})();
let merkezler = ls.al('kayak-merkezler') || [];
const indirilen = new Set(ls.al('kayak-indirilen') || []);
const haritadaki = new Set();
let pmProtokol = null;
async function merkezListesi() {
  try { const c = await fetch(MERKEZ_URL + 'merkezler.json', { cache: 'no-cache' }); if (c.ok) { merkezler = await c.json(); ls.koy('kayak-merkezler', merkezler); } } catch { }
  return merkezler;
}
const merkezBul = (id) => merkezler.find((m) => m.id === id);
async function merkezIndir(id, ilerleme) {
  const m = merkezBul(id); if (!m) throw new Error('Merkez bulunamadı');
  const al = async (u) => { const c = await fetch(MERKEZ_URL + 'merkezler/' + u, { cache: 'no-cache' }); if (!c.ok) throw new Error('İndirilemedi (' + c.status + ')'); return c.blob(); };
  ilerleme && ilerleme('pistler…'); const pist = await al(id + '.geojson');
  ilerleme && ilerleme('harita…'); const pm = await al(id + '.pmtiles');
  await depo.koy('pm:' + id, pm); await depo.koy('pist:' + id, await pist.text());
  indirilen.add(id); ls.koy('kayak-indirilen', [...indirilen]);
  if (harita) await merkezHaritaya(id);
}
async function merkezSil(id) {
  await depo.sil('pm:' + id); await depo.sil('pist:' + id);
  indirilen.delete(id); ls.koy('kayak-indirilen', [...indirilen]);
  if (harita && haritadaki.has(id)) { harita.getStyle().layers.filter((l) => l.id.startsWith('m-' + id + '-')).forEach((l) => harita.removeLayer(l.id)); harita.removeSource('m-' + id); haritadaki.delete(id); pistleriBirlestir(); }
}
const pistVerisi = new Map();
function pistleriBirlestir() {
  if (!haritaHazir) return;
  const f = []; for (const [id, v] of pistVerisi) if (haritadaki.has(id)) f.push(...v.features);
  harita.getSource('pist').setData({ type: 'FeatureCollection', features: f });
}
async function merkezHaritaya(id) {
  if (!haritaHazir || haritadaki.has(id)) return;
  const pm = await depo.al('pm:' + id), pist = await depo.al('pist:' + id);
  if (!pm) { indirilen.delete(id); ls.koy('kayak-indirilen', [...indirilen]); return; }
  pmProtokol.add(new pmtiles.PMTiles(new pmtiles.FileSource(new File([pm], id + '.pmtiles'))));
  harita.addSource('m-' + id, { type: 'vector', url: 'pmtiles://' + id + '.pmtiles', attribution: '© OpenStreetMap · Protomaps' });
  for (const l of basemaps.layers('m-' + id, basemaps.namedFlavor('dark'), { lang: 'tr' })) if (l.type !== 'background') harita.addLayer({ ...l, id: 'm-' + id + '-' + l.id }, 'pist-alan');
  haritadaki.add(id);
  try { pistVerisi.set(id, JSON.parse(pist)); } catch { }
  pistleriBirlestir();
}
const TURKIYE = [[25.6, 35.8], [44.9, 42.2]];
function grupMerkezi() { return (veri && veri.grup && veri.grup.merkez) || (benBilgi && benBilgi.grup && benBilgi.grup.merkez) || null; }
async function grupMerkeziHazirla() {
  const id = grupMerkezi(); if (!id || !haritaHazir) return;
  if (!merkezBul(id)) await merkezListesi();
  if (!indirilen.has(id) && navigator.onLine && !ls.al('kayak-indirme-red-' + id)) {
    bildir('Grubun kayak merkezi haritası indiriliyor…', 3000);
    try { await merkezIndir(id); bildir('Harita indirildi ✓ İnternetsiz de açılır.'); } catch (e) { bildir(e.message, 4000); return; }
  }
}

async function haritaKur() {
  pmProtokol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', pmProtokol.tilev4);
  const taban = MERKEZ_URL;
  const stil = {
    version: 8,
    glyphs: taban + 'fonts/{fontstack}/{range}.pbf',
    sprite: taban + 'sprites/dark',
    sources: {
      pist: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      iz: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      gun: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      kuyruk: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      // İndirilmemiş yerler: internetten koyu dünya haritası. İndirilen merkezlerin offline vektör haritası üstte.
      genel: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap' },
    },
    layers: [{ id: 'zemin', type: 'background', paint: { 'background-color': '#141a3a' } }, { id: 'genel', type: 'raster', source: 'genel', paint: { 'raster-brightness-max': 0.55, 'raster-saturation': -0.55, 'raster-contrast': 0.1, 'raster-hue-rotate': 200 } }],
  };
  const zorluk = ['match', ['get', 'piste:difficulty'], 'novice', '#36d39a', 'easy', '#4fc3ff', 'intermediate', '#ff6b81', 'advanced', '#e8ecff', 'expert', '#ffbf5e', 'freeride', '#ffbf5e', '#4fc3ff'];
  stil.layers.push(
    { id: 'pist-alan', type: 'fill', source: 'pist', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': zorluk, 'fill-opacity': 0.12 } },
    { id: 'pist', type: 'line', source: 'pist', filter: ['all', ['has', 'piste:type'], ['==', ['geometry-type'], 'LineString']], paint: { 'line-color': zorluk, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 16, 4], 'line-opacity': 0.9 } },
    { id: 'lift', type: 'line', source: 'pist', filter: ['has', 'aerialway'], paint: { 'line-color': '#ffffff', 'line-width': 1.6, 'line-dasharray': [3, 2] } },
    { id: 'pist-ad', type: 'symbol', source: 'pist', minzoom: 13.5, layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'piste:name'], ['get', 'name'], ''], 'text-font': ['Noto Sans Medium'], 'text-size': 11 }, paint: { 'text-color': '#e8ecff', 'text-halo-color': '#0f1430', 'text-halo-width': 1.5 } },
    { id: 'kuyruk', type: 'symbol', source: 'kuyruk', minzoom: 12, layout: { 'text-field': ['get', 'metin'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.6], 'text-allow-overlap': true }, paint: { 'text-color': ['get', 'renk'], 'text-halo-color': '#0f1430', 'text-halo-width': 2 } },
    { id: 'gun', type: 'line', source: 'gun', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 5], 'line-opacity': ['get', 'opak'] } },
    { id: 'iz', type: 'line', source: 'iz', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': 4, 'line-opacity': 0.85 } },
    { id: 'iz-nokta', type: 'circle', source: 'iz', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 3, 'circle-color': ['get', 'renk'], 'circle-stroke-color': '#0f1430', 'circle-stroke-width': 1 } },
  );
  const ilk = merkezBul(grupMerkezi() || [...indirilen][0]);
  harita = new maplibregl.Map({ container: 'harita', style: stil, bounds: ilk ? [[ilk.bbox[0], ilk.bbox[1]], [ilk.bbox[2], ilk.bbox[3]]] : TURKIYE, fitBoundsOptions: { padding: { top: 90, bottom: 110, left: 20, right: 20 } }, minZoom: 4, maxZoom: 18, attributionControl: { compact: true }, pitchWithRotate: false });
  harita.touchZoomRotate.disableRotation();
  harita.on('load', async () => {
    haritaHazir = true; ciz();
    if (!merkezler.length) await merkezListesi(); else merkezListesi();
    for (const id of indirilen) await merkezHaritaya(id).catch(() => { });
    grupMerkeziHazirla();
  });
  harita.on('click', (e) => {
    if (bulusmaSec) { bulusmaNoktasi(e.lngLat); return; }
    $('#sayfa').classList.add('gizli');
  });
}

async function haritaAc() {
  if (!harita) await haritaKur();
  else harita.resize();
  if (!benBilgi) benYenile(); else uygulamayaKimlik();
  yenile(); clearInterval(yenileZaman); yenileZaman = setInterval(yenile, 15000);
  webKonumBaslat();
  const m = /#olay=([0-9a-f]+)/.exec(location.hash); if (m) setTimeout(() => olayaGit(m[1]), 1200);
  if (location.hash === '#sohbet') sohbetAc();
  rozetGuncelle();
}

async function yenile() {
  if (document.hidden || !kimlik || $('#harita-ekran').classList.contains('gizli')) return;
  try {
    const v = await api('/harita?ms=' + sonMesajZamani());
    silinenleriUygula(v.silinen); mesajlariBirlestir(v.mesajlar || []); veri = v; ciz(); ilkGorunum();
  }
  catch (e) {
    if (e.durum === 401) { await benYenile(); return; }
    if (e.durum === 403) { location.hash = '#kurulum'; return; }
    if (e.ag) $('#kac-kisi').textContent = '· çevrimdışı';
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { yenile(); webKonumBaslat(); } else webKonumDurdur(); });

const GOZ_SVG = '<svg viewBox="0 0 24 24"><path d="M12 5c-4 0-7.33 2.33-10 7 2.67 4.67 6 7 10 7s7.33-2.33 10-7c-2.67-4.67-6-7-10-7z"/><circle cx="12" cy="12" r="2.5"/></svg>';
const GOZ_KAPALI_SVG = '<svg viewBox="0 0 24 24"><path d="M3 3l18 18"/><path d="M10.58 10.59a2 2 0 0 0 2.83 2.83"/><path d="M9.36 5.37A9.5 9.5 0 0 1 12 5c4 0 7.33 2.33 10 7-.78 1.36-1.61 2.52-2.5 3.49m-2.14 1.86C15.73 18.45 13.94 19 12 19c-4 0-7.33-2.33-10-7 1.37-2.4 2.91-4.18 4.63-5.34"/></svg>';
$('#gizle-dugme').innerHTML = GOZ_KAPALI_SVG + 'Gizle';
let ilkGorunumYapildi = false;
function ilkGorunum() {
  if (ilkGorunumYapildi || !harita || !veri) return;
  const gm = merkezBul(grupMerkezi());
  const ic = (p) => gm && p.lon >= gm.bbox[0] && p.lon <= gm.bbox[2] && p.lat >= gm.bbox[1] && p.lat <= gm.bbox[3];
  const noktalar = veri.kisiler.filter((k) => k.son && Date.now() - k.son.tst < 6 * 3600000).map((k) => k.son);
  if (benimKonum) noktalar.push(benimKonum);
  if (!noktalar.length) return; // konum gelince tekrar denenir
  ilkGorunumYapildi = true;
  if (noktalar.every(ic)) return; // herkes grubun merkezinde: pist görünümü kalır
  const b = new maplibregl.LngLatBounds(); noktalar.forEach((p) => b.extend([p.lon, p.lat]));
  harita.fitBounds(b, { padding: { top: 110, bottom: 120, left: 50, right: 50 }, maxZoom: 15, duration: 0 });
}

function isaretEl(k) {
  const el = document.createElement('div');
  el.className = 'isaret';
  el.innerHTML = '<div class="nokta"></div><div class="ad"></div>';
  el.addEventListener('click', (e) => { e.stopPropagation(); kisiSayfa(k.id); });
  return el;
}

// ---- lift kuyruğu tahmini: grubun son 15 dk izinden, lift alt istasyonunda geçen süre ----
// OSM'de lift çizgisi alttan üste çizilir: ilk nokta alt istasyon.
function noktaCizgiUzak(p, a, b) {
  const kx = 111320 * Math.cos(p.lat * Math.PI / 180), ky = 110540;
  const ax = (a[0] - p.lon) * kx, ay = (a[1] - p.lat) * ky, bx = (b[0] - p.lon) * kx, by = (b[1] - p.lat) * ky;
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}
function liftKuyrugu() {
  const sonuc = [], simdi = Date.now();
  for (const [id, v] of pistVerisi) {
    if (!haritadaki.has(id)) continue;
    for (const f of v.features) {
      if (!f.properties.aerialway || f.geometry.type !== 'LineString') continue;
      const c = f.geometry.coordinates, alt = { lon: c[0][0], lat: c[0][1] };
      const hatta = (p) => c.slice(1).some((q, i) => noktaCizgiUzak(p, c[i], q) < 35);
      const bekleme = []; let bekleyen = 0;
      for (const k of veri.kisiler) {
        const iz = (k.iz || []).map((p) => ({ lat: p[0], lon: p[1], t: p[2] }));
        let giris = null;
        for (const p of iz) {
          const yakin = mesafe(p, alt) < 70;
          if (yakin) { if (giris == null) giris = p.t; continue; }
          if (giris != null) { if (hatta(p)) bekleme.push((p.t - giris) / 60000); giris = null; }
        }
        if (giris != null && k.son && simdi - k.son.tst < 150000 && mesafe(k.son, alt) < 70) { bekleyen++; bekleme.push(Math.max(0, (simdi - giris) / 60000)); }
      }
      if (!bekleme.length) continue;
      const dk = Math.max(0, Math.round(bekleme.reduce((t, x) => t + x, 0) / bekleme.length - 0.5));
      sonuc.push({ type: 'Feature', properties: { metin: '⏱ ' + (dk < 1 ? '<1' : '~' + dk) + ' dk' + (bekleyen ? ' · ' + bekleyen + ' kişi' : ''), renk: dk >= 10 ? '#ff6b81' : dk >= 5 ? '#ffbf5e' : '#36d39a' }, geometry: { type: 'Point', coordinates: c[0] } });
    }
  }
  return sonuc;
}

function ciz() {
  if (!harita || !veri) return;
  if (haritaHazir) try { harita.getSource('kuyruk').setData({ type: 'FeatureCollection', features: liftKuyrugu() }); } catch { }
  const simdi = Date.now();
  const gorunen = veri.kisiler.filter((k) => k.son);
  const aktif = gorunen.filter((k) => (simdi - k.son.tst) / 1000 < ESKI_SN).length;
  $('#grup-baslik').textContent = (veri.grup && veri.grup.ad) || 'Kayak';
  $('#kac-kisi').textContent = '· ' + aktif + '/' + veri.kisiler.length + ' aktif';
  const ben = veri.kisiler.find((k) => k.id === veri.ben);
  $('#gizle-dugme').classList.toggle('etkin', !!(ben && ben.gizli));
  if (ben) gizliUygula(!!ben.gizli);
  $('#gizle-dugme').innerHTML = ben && ben.gizli ? GOZ_SVG + 'Görün' : GOZ_KAPALI_SVG + 'Gizle';
  const kalan = new Set();
  for (const k of gorunen) {
    kalan.add(k.id);
    let m = isaretler.get(k.id);
    if (!m) { m = new maplibregl.Marker({ element: isaretEl(k), anchor: 'bottom' }).setLngLat([k.son.lon, k.son.lat]).addTo(harita); isaretler.set(k.id, m); }
    m.setLngLat([k.son.lon, k.son.lat]);
    const el = m.getElement(), eski = (simdi - k.son.tst) / 1000 >= ESKI_SN;
    el.classList.toggle('eski', eski); el.classList.toggle('ben', k.id === veri.ben);
    const n = el.querySelector('.nokta'); n.style.background = k.renk; n.textContent = k.tid;
    el.querySelector('.ad').textContent = (k.id === veri.ben ? 'Sen' : k.ad) + (eski ? ' · ' + once(k.son.tst) : '') + (k.gizli ? ' 🙈' : '');
  }
  for (const [id, m] of isaretler) if (!kalan.has(id)) { m.remove(); isaretler.delete(id); }
  // izler
  const ozellik = [];
  for (const k of veri.kisiler) {
    if (!(tumIzler || izlenen === k.id) || !k.iz || k.iz.length < 1) continue;
    const c = k.iz.map((p) => [p[1], p[0]]);
    if (c.length > 1) ozellik.push({ type: 'Feature', properties: { renk: k.renk }, geometry: { type: 'LineString', coordinates: c } });
    for (const p of c) ozellik.push({ type: 'Feature', properties: { renk: k.renk }, geometry: { type: 'Point', coordinates: p } });
  }
  if (haritaHazir) harita.getSource('iz').setData({ type: 'FeatureCollection', features: ozellik });
  olaylariCiz();
}

function olaylariCiz() {
  const kalan = new Set();
  let acil = null, bulusma = null;
  for (const o of veri.olaylar || []) {
    kalan.add(o.id);
    if (!olayIsaretleri.has(o.id)) {
      const el = document.createElement('div');
      el.className = 'olay-isaret' + (o.tur === 'acil' ? ' acil' : '');
      el.textContent = o.tur === 'acil' ? '🚨' : '📍';
      el.title = o.ad + (o.not ? ': ' + o.not : '');
      el.addEventListener('click', (e) => { e.stopPropagation(); olaySayfa(o.id); });
      olayIsaretleri.set(o.id, new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([o.lon, o.lat]).addTo(harita));
    }
    if (gizlenenOlaylar.has(o.id)) continue;
    if (o.tur === 'acil' && (!acil || o.zaman > acil.zaman)) acil = o;
    if (o.tur === 'bulusma' && Date.now() - o.zaman < 3600000 && (!bulusma || o.zaman > bulusma.zaman)) bulusma = o;
  }
  for (const [id, m] of olayIsaretleri) if (!kalan.has(id)) { m.remove(); olayIsaretleri.delete(id); }
  if (bulusmaSec) return;
  const s = $('#serit'), o = acil || bulusma;
  if (!o) { s.classList.add('gizli'); return; }
  s.className = 'serit ' + (o.tur === 'acil' ? 'acil' : 'bilgi');
  const kendi = o.kimden === veri.ben;
  s.innerHTML = `<div class="metin"><b>${o.tur === 'acil' ? '🚨 ACİL' : '📍 Buluşma'}</b> · ${esc(kendi ? 'Sen' : o.ad)}${o.not ? ': ' + esc(o.not) : ''}<br><small>${once(o.zaman)}${benimKonum ? ' · ' + mYaz(mesafe(benimKonum, o)) : ''}</small></div><button data-git>Göster</button><button data-kapat>${kendi ? 'Kaldır' : 'Kapat'}</button>`;
  s.querySelector('[data-git]').onclick = () => olayaGit(o.id);
  s.querySelector('[data-kapat]').onclick = async () => {
    if (kendi) { try { await api('/olay-kapat', { method: 'POST', govde: { id: o.id } }); } catch { } yenile(); }
    gizlenenOlaylar.add(o.id); ls.koy('kayak-gizlenen-olay', [...gizlenenOlaylar].slice(-50)); olaylariCiz();
  };
  s.classList.remove('gizli');
}

function olayaGit(id) {
  const o = veri && (veri.olaylar || []).find((x) => x.id === id);
  if (!o) return;
  harita.flyTo({ center: [o.lon, o.lat], zoom: Math.max(harita.getZoom(), 15.5) });
  olaySayfa(id);
}
function olaySayfa(id) {
  const o = (veri.olaylar || []).find((x) => x.id === id); if (!o) return;
  sayfaAc(`<b>${o.tur === 'acil' ? '🚨 Acil' : '📍 Buluşma noktası'}</b><p>${esc(o.ad)}${o.not ? ': ' + esc(o.not) : ''}<br><span class="alt">${once(o.zaman)}${benimKonum ? ' · sana ' + mYaz(mesafe(benimKonum, o)) : ''}</span></p>
    <a class="dugme ana" target="_blank" rel="noopener" href="${IOS ? `https://maps.apple.com/?daddr=${o.lat},${o.lon}&dirflg=w` : `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lon}&travelmode=walking`}">Yol tarifi</a>
    ${o.kimden === veri.ben ? '<button class="dugme" data-kaldir>Kaldır</button>' : ''}`);
  const k = $('#sayfa [data-kaldir]');
  if (k) k.onclick = async () => { try { await api('/olay-kapat', { method: 'POST', govde: { id } }); } catch { } $('#sayfa').classList.add('gizli'); yenile(); };
}

function sayfaAc(html) { const s = $('#sayfa'); s.innerHTML = '<div class="tutamac"></div>' + html; s.classList.remove('gizli'); }

function kisiSayfa(id) {
  const k = veri.kisiler.find((x) => x.id === id); if (!k) return;
  const s = k.son, bilgi = [];
  if (s) {
    bilgi.push(once(s.tst));
    if (benimKonum && k.id !== veri.ben) bilgi.push(mYaz(mesafe(benimKonum, s)) + ' uzakta');
    if (s.vel != null && (Date.now() - s.tst) < 120000) bilgi.push(s.vel + ' km/sa');
    if (s.batt != null) bilgi.push('🔋 %' + s.batt);
    if (s.kaynak === 'web') bilgi.push('sayfadan');
  }
  sayfaAc(`<div class="satir"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.id === veri.ben ? k.ad + ' (sen)' : k.ad)}</b><small>${esc(bilgi.join(' · ') || 'konum yok')}</small></div></div>
    <button class="dugme ana" data-iz>${izlenen === k.id ? 'Geçmişi gizle' : 'Son 15 dk geçmişi göster'}</button>
    ${s ? '<button class="dugme" data-git>Haritada göster</button>' : ''}
    <button class="dugme" data-gun>📊 Gün özeti</button>`);
  $('#sayfa [data-gun]').onclick = () => gunSayfa(k.id);
  $('#sayfa [data-iz]').onclick = () => {
    izlenen = izlenen === k.id ? null : k.id; ciz(); kisiSayfa(id);
    if (izlenen && k.iz && k.iz.length > 1) {
      const b = new maplibregl.LngLatBounds(); k.iz.forEach((p) => b.extend([p[1], p[0]])); harita.fitBounds(b, { padding: 80, maxZoom: 16.5 });
    }
  };
  const g = $('#sayfa [data-git]'); if (g) g.onclick = () => harita.flyTo({ center: [s.lon, s.lat], zoom: Math.max(harita.getZoom(), 15.5) });
}

$('#kisiler-ac').onclick = () => {
  if (!veri) return;
  const sirali = [...veri.kisiler].sort((a, b) => (b.son ? b.son.tst : 0) - (a.son ? a.son.tst : 0));
  sayfaAc(`<div style="display:flex;align-items:center"><b style="flex:1">Kişiler (${veri.kisiler.length})</b><button class="dugme" data-tum>${tumIzler ? 'İzleri gizle' : 'Herkesin izi'}</button></div>` +
    sirali.map((k) => `<div class="satir" data-id="${k.id}" style="cursor:pointer"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.id === veri.ben ? k.ad + ' (sen)' : k.ad)}</b><small>${k.son ? once(k.son.tst) + (benimKonum && k.id !== veri.ben ? ' · ' + mYaz(mesafe(benimKonum, k.son)) : '') : 'henüz konum yok'}</small></div></div>`).join(''));
  $('#sayfa [data-tum]').onclick = () => { tumIzler = !tumIzler; ciz(); $('#kisiler-ac').click(); };
  document.querySelectorAll('#sayfa .satir[data-id]').forEach((el) => el.onclick = () => {
    const k = veri.kisiler.find((x) => x.id === el.dataset.id);
    if (k && k.son) harita.flyTo({ center: [k.son.lon, k.son.lat], zoom: Math.max(harita.getZoom(), 15.5) });
    kisiSayfa(el.dataset.id);
  });
};

$('#beni-ortala').onclick = () => {
  const ben = veri && veri.kisiler.find((k) => k.id === veri.ben);
  const p = benimKonum || (ben && ben.son);
  if (p) harita.flyTo({ center: [p.lon, p.lat], zoom: Math.max(harita.getZoom(), 15.5) });
  else bildir('Konumun henüz gelmedi.');
};

$('#gizle-dugme').onclick = async () => {
  const ben = veri && veri.kisiler.find((k) => k.id === veri.ben);
  const yeni = !(ben && ben.gizli);
  try {
    await api('/gizle', { method: 'POST', govde: { gizli: yeni } });
    gizliUygula(yeni);
    bildir(yeni ? 'Gizlendin: GPS kapalı, pil harcanmaz. Kimse seni görmüyor.' : 'Tekrar görünüyorsun, konum açıldı.', 3500); yenile();
  }
  catch (e) { bildir(e.message); }
};

$('#bulusma-dugme').onclick = () => {
  bulusmaSec = !bulusmaSec;
  $('#bulusma-dugme').classList.toggle('etkin', bulusmaSec);
  const s = $('#serit');
  if (bulusmaSec) { s.className = 'serit bilgi'; s.innerHTML = '<div class="metin">📍 Haritada buluşma noktasına dokun</div><button data-vazgec>Vazgeç</button>'; s.querySelector('[data-vazgec]').onclick = () => $('#bulusma-dugme').click(); }
  else olaylariCiz();
};
function bulusmaNoktasi(ll) {
  bulusmaSec = false; $('#bulusma-dugme').classList.remove('etkin');
  sayfaAc(`<b>📍 Buluşma noktası</b><label class="etiket">Not (isteğe bağlı)</label><input type="text" id="bulusma-not" maxlength="80" placeholder="Örn. lift altında, 15 dk sonra">
    <button class="dugme ana" data-gonder>Herkese gönder</button><button class="dugme" data-vazgec>Vazgeç</button>`);
  $('#sayfa [data-vazgec]').onclick = () => { $('#sayfa').classList.add('gizli'); olaylariCiz(); };
  $('#sayfa [data-gonder]').onclick = async () => {
    try { await api('/olay', { method: 'POST', govde: { tur: 'bulusma', lat: ll.lat, lon: ll.lng, not: $('#bulusma-not').value } }); bildir('Buluşma noktası gönderildi ✓'); $('#sayfa').classList.add('gizli'); yenile(); }
    catch (e) { bildir(e.message); }
  };
}

// ---------------- sohbet ----------------
let mesajlar = (ls.al('kayak-mesajlar') || []).filter((x) => Date.now() - x.zaman < 24 * 3600000);
let mesajKonum = false, sohbetZaman = null;
const HAZIR = ['Liftteyim 🚡', 'Kafeye geçiyoruz ☕', '5 dk 🕔', 'Neredesiniz?', 'Bekliyorum 👋', 'Aşağıdayım ⬇️', 'Tamam 👍'];
const sonMesajZamani = () => mesajlar.length ? mesajlar[mesajlar.length - 1].zaman : 0;
function silinenleriUygula(ids) {
  if (!ids || !ids.length) return;
  const s = new Set(ids), once_ = mesajlar.length;
  mesajlar = mesajlar.filter((x) => !s.has(x.id));
  if (mesajlar.length !== once_) { ls.koy('kayak-mesajlar', mesajlar); if (!$('#sohbet').classList.contains('gizli')) mesajlariCiz(); rozetGuncelle(); }
}
function mesajlariBirlestir(yeni) {
  if (!yeni.length) { rozetGuncelle(); return; }
  const var_ = new Set(mesajlar.map((x) => x.id));
  for (const x of yeni) if (!var_.has(x.id)) mesajlar.push(x);
  mesajlar.sort((a, b) => a.zaman - b.zaman); mesajlar = mesajlar.slice(-200);
  ls.koy('kayak-mesajlar', mesajlar);
  if (!$('#sohbet').classList.contains('gizli')) { mesajlariCiz(); okundu(); }
  rozetGuncelle();
}
const okundu = () => ls.koy('kayak-okunan', sonMesajZamani());
function rozetGuncelle() {
  const son = ls.al('kayak-okunan') || 0, benId = kimlik && kimlik.id;
  const n = mesajlar.filter((x) => x.zaman > son && x.kimden !== benId).length;
  const r = $('#okunmamis'); r.textContent = n > 9 ? '9+' : n; r.classList.toggle('gizli', !n || !$('#sohbet').classList.contains('gizli'));
}
const saat = (t) => new Date(t).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' });
function mesajlariCiz() {
  const k = $('#mesajlar'), altta = k.scrollHeight - k.scrollTop - k.clientHeight < 80;
  k.innerHTML = mesajlar.length ? mesajlar.map((x) => {
    const benim = kimlik && x.kimden === kimlik.id;
    return `<div class="mesaj${benim ? ' benim' : ''}" data-mid="${x.id}">${benim ? '' : `<div class="kim" style="color:${x.renk}">${esc(x.ad)}</div>`}${x.ses ? `<button class="ses-cal" data-ses="${x.id}">▶︎ 🎤 ${x.ses.sure} sn</button>` : `<div>${esc(x.metin)}</div>`}${x.lat != null ? `<span class="konum" data-lat="${x.lat}" data-lon="${x.lon}">📍 Haritada gör</span>` : ''}<div class="zaman">${saat(x.zaman)}</div></div>`;
  }).join('') : '<p class="alt" style="text-align:center;margin-top:30vh">Henüz mesaj yok. İlk mesajı sen yaz 👋</p>';
  k.querySelectorAll('.konum').forEach((el) => el.onclick = () => {
    sohbetKapat(); harita.flyTo({ center: [+el.dataset.lon, +el.dataset.lat], zoom: Math.max(harita.getZoom(), 16) });
    if (sohbetIsaret) sohbetIsaret.remove();
    const d = document.createElement('div'); d.className = 'olay-isaret'; d.textContent = '💬';
    sohbetIsaret = new maplibregl.Marker({ element: d, anchor: 'bottom' }).setLngLat([+el.dataset.lon, +el.dataset.lat]).addTo(harita);
    setTimeout(() => { if (sohbetIsaret) { sohbetIsaret.remove(); sohbetIsaret = null; } }, 60000);
  });
  k.querySelectorAll('[data-ses]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); sesCal(b); });
  k.querySelectorAll('[data-mid]').forEach((el) => el.onclick = (e) => {
    if (e.target.closest('.konum')) return;
    const x = mesajlar.find((m) => m.id === el.dataset.mid); if (!x) return;
    const benim = kimlik && x.kimden === kimlik.id, yon = yMod() === 'grup' || (yMod() === 'aksi' && !(kimlik && kimlik.grup));
    if (!benim && !yon) return;
    mesajSilSor(x, benim);
  });
  if (altta || !k.dataset.ilk) { k.scrollTop = k.scrollHeight; k.dataset.ilk = '1'; }
}
let sohbetIsaret = null;
function sohbetAc() {
  $('#sayfa').classList.add('gizli');
  $('#sohbet').classList.remove('gizli');
  $('#hazir').innerHTML = HAZIR.map((h) => `<button>${esc(h)}</button>`).join('');
  $('#hazir').querySelectorAll('button').forEach((b) => b.onclick = () => mesajGonder(b.textContent));
  delete $('#mesajlar').dataset.ilk; mesajlariCiz(); okundu(); rozetGuncelle();
  clearInterval(sohbetZaman);
  sohbetZaman = setInterval(async () => {
    if (document.hidden || $('#sohbet').classList.contains('gizli')) return;
    try { const v = await api('/harita?ms=' + sonMesajZamani()); veri = v; silinenleriUygula(v.silinen); mesajlariBirlestir(v.mesajlar || []); } catch { }
  }, 5000);
}
function sohbetKapat() {
  $('#sohbet').classList.add('gizli'); clearInterval(sohbetZaman); rozetGuncelle(); ciz();
  if (location.hash === '#sohbet') history.replaceState(null, '', location.pathname);
}
async function mesajSilSor(x, benim) {
  if (!confirm((benim ? 'Mesajın' : x.ad + ' adlı kişinin mesajı') + ' herkesten silinsin mi?')) return;
  try {
    if (benim) await api('/mesaj-sil', { method: 'POST', govde: { id: x.id } });
    else await yApi('/y/mesaj-sil', { method: 'POST', govde: { id: x.id } });
    silinenleriUygula([x.id]); bildir('Silindi');
  } catch (e) { bildir(e.message, 3500); }
}
async function mesajGonder(metin) {
  metin = String(metin || '').trim(); if (!metin) return;
  const govde = { metin };
  if (mesajKonum) {
    const ben = veri && veri.kisiler.find((k) => k.id === veri.ben), p = benimKonum || (ben && ben.son);
    if (p) { govde.lat = p.lat; govde.lon = p.lon; } else bildir('Konumun yok, konumsuz gönderildi.');
  }
  try {
    const o = await api('/mesaj', { method: 'POST', govde });
    mesajlariBirlestir([o]); okundu(); mesajlariCiz(); $('#mesajlar').scrollTop = $('#mesajlar').scrollHeight;
    $('#mesaj-metin').value = ''; mesajKonum = false; $('#mesaj-konum').classList.remove('etkin');
  } catch (e) { bildir(e.ag ? 'İnternet yok, gönderilemedi' : e.message, 3500); }
}
// ---- bas-konuş (sesli mesaj) ----
const sesler = new Map(); let calan = null;
async function sesCal(b) {
  const id = b.dataset.ses;
  try {
    if (calan) { calan.pause(); if (calan.dataset.id === id) { calan = null; b.textContent = b.textContent.replace('⏸', '▶︎'); return; } }
    let u = sesler.get(id);
    if (!u) {
      b.textContent = '… yükleniyor';
      const c = await fetch(TABAN() + '/ses/' + id, { headers: { 'X-Kayak': kimlik.id + ':' + kimlik.anahtar } });
      if (!c.ok) throw new Error('Ses bulunamadı');
      u = URL.createObjectURL(await c.blob()); sesler.set(id, u);
    }
    const x = mesajlar.find((m) => m.id === id), etiket = '🎤 ' + ((x && x.ses.sure) || '') + ' sn';
    const a = new Audio(u); a.dataset.id = id; calan = a;
    b.textContent = '⏸ ' + etiket;
    a.onended = a.onpause = () => { b.textContent = '▶︎ ' + etiket; if (calan === a) calan = null; };
    await a.play();
  } catch (e) { bildir('Çalınamadı: ' + e.message, 3500); b.textContent = '▶︎ 🎤'; }
}
(() => {
  const d = $('#mesaj-ses');
  let kayitci = null, akis = null, parcalar = [], t0 = 0, basili = false, zaman = null, iptal = false;
  const TURLER = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
  const tur = () => (window.MediaRecorder && TURLER.find((t) => MediaRecorder.isTypeSupported(t))) || '';
  const gosterge = (acik) => { $('#kayit-gosterge').classList.toggle('gizli', !acik); d.classList.toggle('kayit', acik); };
  const bitir = () => { clearInterval(zaman); gosterge(false); if (akis) akis.getTracks().forEach((t) => t.stop()); akis = null; };
  async function basla(e) {
    e.preventDefault(); basili = true; iptal = false;
    try { d.setPointerCapture(e.pointerId); } catch { }
    if (!navigator.mediaDevices || !window.MediaRecorder) { bildir('Bu telefonda ses kaydı desteklenmiyor', 4000); return; }
    try { akis = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { bildir('Mikrofon izni gerekli', 4000); return; }
    if (!basili) { bitir(); bildir('İzin verildi. Şimdi 🎤\'e basılı tutup konuş.', 3500); return; } // ilk izin sorusunda parmak kalkmış olabilir
    parcalar = []; const tt = tur();
    kayitci = new MediaRecorder(akis, Object.assign({ audioBitsPerSecond: 32000 }, tt ? { mimeType: tt } : {}));
    kayitci.ondataavailable = (ev) => { if (ev.data && ev.data.size) parcalar.push(ev.data); };
    kayitci.onstop = gonder;
    kayitci.start(); t0 = Date.now(); gosterge(true); if (navigator.vibrate) navigator.vibrate(40);
    zaman = setInterval(() => {
      const sn = Math.floor((Date.now() - t0) / 1000); $('#kayit-sure').textContent = '0:' + String(sn).padStart(2, '0');
      if (Date.now() - t0 >= 15000) birak();
    }, 200);
  }
  function birak() {
    basili = false;
    if (kayitci && kayitci.state === 'recording') { if (Date.now() - t0 < 700) iptal = true; kayitci.stop(); }
  }
  async function gonder() {
    const sure = Date.now() - t0, mime = (kayitci && kayitci.mimeType) || 'audio/mp4'; kayitci = null; bitir();
    if (iptal) { bildir('Çok kısa, gönderilmedi. Basılı tutup konuş.'); return; }
    const blob = new Blob(parcalar, { type: mime.split(';')[0] });
    try {
      const c = await fetch(TABAN() + '/ses?sure=' + sure, { method: 'POST', headers: { 'Content-Type': blob.type, 'X-Kayak': kimlik.id + ':' + kimlik.anahtar }, body: blob });
      const v = await c.json().catch(() => ({}));
      if (!c.ok) throw new Error(v.hata || 'Hata ' + c.status);
      sesler.set(v.id, URL.createObjectURL(blob));
      mesajlariBirlestir([v]); okundu(); mesajlariCiz(); $('#mesajlar').scrollTop = $('#mesajlar').scrollHeight;
    } catch (e) { bildir('Ses gönderilemedi: ' + e.message, 4000); }
  }
  d.addEventListener('pointerdown', basla);
  ['pointerup', 'pointercancel'].forEach((ev) => d.addEventListener(ev, birak));
  window.addEventListener('pointerup', () => { if (basili) birak(); });
  d.addEventListener('contextmenu', (e) => e.preventDefault());
})();

// ---- telsiz: canlı bas-konuş (WebSocket). Açıkken gelen sesler sırayla kendiliğinden çalar. ----
const telsiz = { ws: null, acik: false, kuyruk: [], caliyor: false, baslik: null, kilit: null, deneme: 0, ping: null, gecmis: [] };
function telsizBaglan() {
  if (!telsiz.acik || (telsiz.ws && telsiz.ws.readyState <= 1)) return;
  $('#t-durum').textContent = 'bağlanıyor…';
  const ws = new WebSocket(TABAN().replace(/^http/, 'ws') + '/telsiz?k=' + encodeURIComponent(kimlik.id + ':' + kimlik.anahtar));
  ws.binaryType = 'arraybuffer'; telsiz.ws = ws;
  ws.onopen = () => { telsiz.deneme = 0; $('#t-durum').textContent = '● bağlı'; $('#t-durum').style.color = 'var(--iyi)'; clearInterval(telsiz.ping); telsiz.ping = setInterval(() => { try { ws.send('{"tur":"ping"}'); } catch { } }, 25000); };
  ws.onclose = () => {
    clearInterval(telsiz.ping); $('#t-durum').textContent = 'bağlantı yok'; $('#t-durum').style.color = 'var(--tehlike)';
    if (telsiz.acik) setTimeout(telsizBaglan, Math.min(15000, 1000 * 2 ** telsiz.deneme++));
  };
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { if (telsiz.baslik) { telsizCalKuyruk(telsiz.baslik, e.data); telsiz.baslik = null; } return; }
    let g; try { g = JSON.parse(e.data); } catch { return; }
    if (g.tur === 'kanal') $('#t-kanal').innerHTML = g.kisiler.map((k) => `<span><i style="background:${k.renk}"></i>${esc(k.id === kimlik.id ? k.ad + ' (sen)' : k.ad)}</span>`).join('') || '<span class="alt">Kanalda kimse yok</span>';
    else if (g.tur === 'basladi') { $('#t-konusan').innerHTML = `<span style="color:${g.renk}">●</span> ${esc(g.ad)} konuşuyor…`; $('#t-bas').classList.add('mesgul'); }
    else if (g.tur === 'birakti') { $('#t-konusan').textContent = ''; $('#t-bas').classList.remove('mesgul'); }
    else if (g.tur === 'ses') telsiz.baslik = g;
  };
}
function telsizCalKuyruk(b, veri) {
  const url = URL.createObjectURL(new Blob([veri], { type: b.mime.split(';')[0] }));
  telsiz.gecmis.unshift({ ad: b.ad, renk: b.renk, zaman: b.zaman, url, sure: b.sure }); telsiz.gecmis = telsiz.gecmis.slice(0, 12);
  telsizGecmisCiz();
  telsiz.kuyruk.push({ b, url }); if (!telsiz.caliyor) telsizCal();
}
function telsizCal() {
  const s = telsiz.kuyruk.shift(); if (!s) { telsiz.caliyor = false; $('#t-konusan').textContent = ''; $('#t-bas').classList.remove('mesgul'); return; }
  telsiz.caliyor = true;
  $('#t-konusan').innerHTML = `<span style="color:${s.b.renk}">🔊</span> ${esc(s.b.ad)}`;
  const a = new Audio(s.url); a.onended = a.onerror = () => telsizCal();
  a.play().catch(() => { bildir('🔊 Ses çalmak için ekrana bir kez dokun', 3000); telsiz.caliyor = false; telsiz.kuyruk.unshift(s); document.addEventListener('pointerdown', () => { if (!telsiz.caliyor) telsizCal(); }, { once: true }); });
}
function telsizGecmisCiz() {
  $('#t-gecmis').innerHTML = telsiz.gecmis.map((x, i) => `<div class="satir" data-tg="${i}" style="cursor:pointer"><div class="renk" style="background:${x.renk}"></div><div class="ic"><b>${esc(x.ad)}</b><small>${new Date(x.zaman).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} · ${Math.round(x.sure / 1000)} sn</small></div><span>▶︎</span></div>`).join('');
  document.querySelectorAll('#t-gecmis [data-tg]').forEach((el) => el.onclick = () => new Audio(telsiz.gecmis[+el.dataset.tg].url).play());
}
async function telsizAc() {
  if (!kimlik) return;
  telsiz.acik = true; $('#telsiz').classList.remove('gizli'); telsizBaglan();
  try { telsiz.kilit = await navigator.wakeLock.request('screen'); } catch { }
}
function telsizKapat() {
  telsiz.acik = false; $('#telsiz').classList.add('gizli');
  try { telsiz.ws && telsiz.ws.close(); } catch { } telsiz.ws = null;
  try { telsiz.kilit && telsiz.kilit.release(); } catch { } telsiz.kilit = null;
}
document.addEventListener('visibilitychange', () => {
  if (!telsiz.acik) return;
  if (document.hidden) { try { telsiz.ws && telsiz.ws.close(); } catch { } }
  else { telsizBaglan(); navigator.wakeLock && navigator.wakeLock.request('screen').then((k) => telsiz.kilit = k).catch(() => { }); }
});
$('#telsiz-kapat').onclick = telsizKapat;
$('#telsiz-ac2').onclick = telsizAc;
(() => {
  const d = $('#t-bas');
  let kayitci = null, akis = null, parcalar = [], t0 = 0, basili = false, zaman = null;
  const TURLER = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
  const yaz = (m) => { try { telsiz.ws.send(m); } catch { } };
  const bitir = () => { clearInterval(zaman); d.classList.remove('kayit'); d.firstChild.textContent = 'BAS KONUŞ'; if (akis) akis.getTracks().forEach((t) => t.stop()); akis = null; };
  d.addEventListener('pointerdown', async (e) => {
    e.preventDefault(); basili = true;
    try { d.setPointerCapture(e.pointerId); } catch { }
    if (!telsiz.ws || telsiz.ws.readyState !== 1) { bildir('Telsiz bağlı değil', 2500); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { bildir('Bu telefonda ses kaydı desteklenmiyor', 4000); return; }
    try { akis = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { bildir('Mikrofon izni gerekli', 4000); return; }
    if (!basili) { bitir(); bildir('İzin verildi. Şimdi basılı tutup konuş.', 3000); return; }
    parcalar = []; const tt = (window.MediaRecorder && TURLER.find((t) => MediaRecorder.isTypeSupported(t))) || '';
    kayitci = new MediaRecorder(akis, Object.assign({ audioBitsPerSecond: 32000 }, tt ? { mimeType: tt } : {}));
    kayitci.ondataavailable = (ev) => { if (ev.data && ev.data.size) parcalar.push(ev.data); };
    kayitci.onstop = async () => {
      const sure = Date.now() - t0, mime = (kayitci && kayitci.mimeType) || 'audio/mp4'; kayitci = null; bitir();
      yaz('{"tur":"birakti"}');
      if (sure < 600) return;
      const blob = new Blob(parcalar, { type: mime.split(';')[0] });
      yaz(JSON.stringify({ tur: 'ses', mime: blob.type, sure })); yaz(await blob.arrayBuffer());
    };
    kayitci.start(); t0 = Date.now(); d.classList.add('kayit'); d.firstChild.textContent = '● KONUŞ'; if (navigator.vibrate) navigator.vibrate(40);
    yaz('{"tur":"basladi"}');
    zaman = setInterval(() => { if (Date.now() - t0 >= 15000) birak(); }, 200);
  });
  const birak = () => { basili = false; if (kayitci && kayitci.state === 'recording') kayitci.stop(); };
  ['pointerup', 'pointercancel'].forEach((ev) => d.addEventListener(ev, birak));
  d.addEventListener('contextmenu', (e) => e.preventDefault());
})();

$('#sohbet-ac').onclick = sohbetAc;
$('#sohbet-kapat').onclick = sohbetKapat;
$('#mesaj-gonder').onclick = () => mesajGonder($('#mesaj-metin').value);
$('#mesaj-metin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); mesajGonder($('#mesaj-metin').value); } });
$('#mesaj-konum').onclick = () => { mesajKonum = !mesajKonum; $('#mesaj-konum').classList.toggle('etkin', mesajKonum); bildir(mesajKonum ? 'Konumun mesaja eklenecek' : 'Konum eklenmeyecek', 1800); };

// Acil: 2 saniye basılı tut
(() => {
  const d = $('#acil-dugme'), dolgu = d.querySelector('i');
  let t0 = 0, z = null;
  const birak = () => { clearInterval(z); z = null; dolgu.style.height = '0'; };
  const bas = (e) => {
    e.preventDefault(); t0 = Date.now(); clearInterval(z);
    z = setInterval(() => {
      const o = Math.min(1, (Date.now() - t0) / 2000); dolgu.style.height = o * 100 + '%';
      if (o >= 1) { birak(); acilGonder(); }
    }, 50);
  };
  d.addEventListener('pointerdown', bas); ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => d.addEventListener(ev, birak));
  d.addEventListener('click', () => { if (!z) bildir('Acil için 2 saniye basılı tut.'); });
})();
async function acilGonder() {
  const ben = veri && veri.kisiler.find((k) => k.id === veri.ben);
  const p = benimKonum || (ben && ben.son);
  if (!p) { bildir('Konumun yok; acil gönderilemedi.', 4000); return; }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  try { await api('/olay', { method: 'POST', govde: { tur: 'acil', lat: p.lat, lon: p.lon } }); bildir('🚨 Acil uyarı herkese gönderildi', 4000); yenile(); }
  catch (e) { bildir('Gönderilemedi: ' + e.message, 4000); }
}

// Gizliyken konum hiç okunmaz: web izleme durur, uygulama GPS'i kapatır.
let benGizli = null;
function gizliUygula(g) {
  if (benGizli === g) return;
  benGizli = g;
  if (UYGULAMA) yerel({ tur: 'gizli', gizli: g });
  if (g) webKonumDurdur(); else webKonumBaslat();
}

// Sayfa açıkken web konumu (OwnTracks'e yedek)
function webKonumBaslat() {
  if (izleyici != null || benGizli || !('geolocation' in navigator) || $('#harita-ekran').classList.contains('gizli')) return;
  izleyici = navigator.geolocation.watchPosition((p) => {
    benimKonum = { lat: p.coords.latitude, lon: p.coords.longitude };
    ilkGorunum();
    if (Date.now() - sonWebGonderim > 30000 && p.coords.accuracy < 150) {
      sonWebGonderim = Date.now();
      api('/konum', { method: 'POST', govde: { lat: benimKonum.lat, lon: benimKonum.lon, acc: p.coords.accuracy, alt: p.coords.altitude, vel: p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed * 3.6 : null } }).catch(() => { });
    }
  }, () => { }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}
function webKonumDurdur() { if (izleyici != null) { navigator.geolocation.clearWatch(izleyici); izleyici = null; } }

$('#menu-ac').onclick = () => {
  const yon = !!yMod();
  sayfaAc(`<b>Menü</b>${kimlik && kimlik.grup ? `<p class="alt" style="margin:6px 0">Grup: <b>${esc((veri && veri.grup && veri.grup.ad) || kimlik.grupAd || '')}</b> · kod <b style="letter-spacing:2px">${esc(kimlik.grup)}</b></p>` : ''}
    <button class="dugme tam" data-a="davet">📨 Arkadaş davet et</button>
    <button class="dugme tam" data-a="telsiz">📻 Telsiz (canlı bas-konuş)</button>
    <button class="dugme tam" data-a="gun">📊 Gün özetim</button>
    <button class="dugme tam" data-a="karsilastir">🏆 Arkadaşlarla karşılaştır</button>
    <button class="dugme tam" data-a="merkezler">🏔 Kayak merkezleri (offline harita)</button>
    <button class="dugme tam" data-a="kurulum">⚙️ Kurulum adımları (OwnTracks, ana ekran)</button>
    <button class="dugme tam" data-a="bildirim">🔔 Bildirimleri aç</button>
    ${UYGULAMA && uygulamaDurum && 'dusme' in uygulamaDurum ? `<div class="satir"><div class="ic"><b>🤕 Düşme algılama</b><small>Sert düşüş + 30 sn hareketsizlikte sorar; cevap yoksa gruba acil uyarı gider.</small></div><button class="dugme${uygulamaDurum.dusme ? ' ana' : ''}" data-a="dusme">${uygulamaDurum.dusme ? 'Açık' : 'Kapalı'}</button><button class="dugme" data-a="dusme-dene">Dene</button></div>` : ''}
    ${yon ? '<button class="dugme tam" data-a="yonetim">🛠 Yönetim (onaylar, ayarlar)</button>' : ''}
    <button class="dugme tam" data-a="cik">🚪 Gruptan çık / başka gruba geç</button>
    <p class="alt">Harita telefonda saklanır, internetsiz de açılır. Başkalarının yeri internet gelince güncellenir.</p>`);
  const s = $('#sayfa');
  s.querySelector('[data-a=kurulum]').onclick = () => { s.classList.add('gizli'); location.hash = '#kurulum'; };
  s.querySelector('[data-a=bildirim]').onclick = () => bildirimAc(false);
  s.querySelector('[data-a=davet]').onclick = () => paylas('katil');
  s.querySelector('[data-a=merkezler]').onclick = () => merkezSayfa();
  s.querySelector('[data-a=gun]').onclick = () => gunSayfa(kimlik.id);
  s.querySelector('[data-a=telsiz]').onclick = () => { s.classList.add('gizli'); telsizAc(); };
  const dm = s.querySelector('[data-a=dusme]'); if (dm) dm.onclick = () => { uygulamaDurum.dusme = !uygulamaDurum.dusme; yerel({ tur: 'dusme', acik: uygulamaDurum.dusme }); $('#menu-ac').click(); };
  const dd = s.querySelector('[data-a=dusme-dene]'); if (dd) dd.onclick = () => { s.classList.add('gizli'); yerel({ tur: 'dusmeDene' }); };
  s.querySelector('[data-a=karsilastir]').onclick = () => karsilastirSayfa();
  s.querySelector('[data-a=cik]').onclick = () => $('#kayit-sil').click();
  const y = s.querySelector('[data-a=yonetim]'); if (y) y.onclick = () => { s.classList.add('gizli'); location.hash = '#yonetim'; };
};

// ---------------- düşme algılama (iPhone uygulaması) ----------------
window.kayakDusme = ({ kalan }) => {
  let el = $('#dusme-uyari');
  if (kalan < 0) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'dusme-uyari';
    el.style.cssText = 'position:fixed;inset:0;z-index:99;background:rgba(15,20,48,.94);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:30px;text-align:center';
    el.innerHTML = '<div style="font:700 26px Sora,sans-serif">Düştün mü?</div><div id="dusme-kalan" style="font:700 86px \'IBM Plex Mono\',monospace;color:var(--tehlike)"></div><p class="alt">Cevap vermezsen grubuna acil uyarı ve konumun gider.</p><button class="dugme ana tam" id="dusme-iyi" style="font-size:20px;padding:18px">İyiyim</button><button class="dugme tehlike tam" id="dusme-yardim">Yardım çağır</button>';
    document.body.appendChild(el);
    $('#dusme-iyi').onclick = () => { yerel({ tur: 'dusmeIptal' }); el.remove(); };
    $('#dusme-yardim').onclick = () => { yerel({ tur: 'dusmeYardim' }); el.remove(); bildir('🚨 Acil uyarı gönderiliyor', 4000); };
    if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
  }
  $('#dusme-kalan').textContent = kalan;
};

// ---------------- nabız (Apple Saat, yalnız uygulamada; telefonda kalır) ----------------
let nabizBekleyen = null;
window.kayakNabiz = (d) => { if (nabizBekleyen) { nabizBekleyen(d); nabizBekleyen = null; } };
const nabizOku = (bas, son) => new Promise((ok) => { nabizBekleyen = ok; yerel({ tur: 'nabiz', bas, son }); setTimeout(() => { if (nabizBekleyen === ok) { nabizBekleyen = null; ok({ ornekler: [], hata: 'cevap yok' }); } }, 15000); });
async function nabizEkle(o) {
  const yer = $('#nabiz-yer'); if (!yer) return;
  const d = await nabizOku(o.ilk - 600, o.son + 600);
  const l = d.ornekler || [];
  if (!l.length) { yer.innerHTML = `<p class="alt">❤️ Nabız yok. Apple Saat takılıyken (tercihen "Kayak" antrenmanı açık) Sağlık'a kaydedilir${d.hata ? ' · ' + esc(d.hata) : ''}.</p>`; return; }
  const ort = Math.round(l.reduce((t, x) => t + x[1], 0) / l.length), maks = Math.max(...l.map((x) => x[1]));
  yer.innerHTML = `<div class="izgara" style="margin-top:10px"><div class="kart" style="padding:10px 12px;margin:0"><div style="font:600 20px 'IBM Plex Mono',monospace;color:var(--tehlike)">${maks}</div><small class="alt">❤️ en yüksek nabız</small></div><div class="kart" style="padding:10px 12px;margin:0"><div style="font:600 20px 'IBM Plex Mono',monospace">${ort}</div><small class="alt">❤️ ortalama nabız</small></div></div>`;
  o.kosular.forEach((k, i) => {
    const x = l.filter((p) => p[0] >= k.bas - 30 && p[0] <= k.son + 30).map((p) => p[1]);
    const el = document.querySelector(`#sayfa [data-kosu="${i}"] small`); if (el && x.length) el.textContent += ' · ❤️ ' + Math.max(...x);
  });
}

// ---------------- gün özeti / iniş analizi / karşılaştırma ----------------
const HIZ_RENK = [[15, '#4fc3ff'], [30, '#36d39a'], [50, '#ffbf5e'], [Infinity, '#ff6b81']];
const hizRengi = (v) => HIZ_RENK.find((h) => v < h[0])[1];
const kmYaz = (m) => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
const sureYaz = (sn) => { const d = Math.round(sn / 60); return d >= 60 ? Math.floor(d / 60) + ' sa ' + (d % 60) + ' dk' : d + ' dk'; };
const saatYaz = (sn) => new Date(sn * 1000).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
let gunVeri = null;
function gunCiz(secili) {
  if (!haritaHazir) return;
  const f = [];
  if (gunVeri) {
    const n = gunVeri.noktalar, k = secili != null ? gunVeri.ozet.kosular[secili] : null;
    for (let i = 1; i < n.length; i++) {
      const a = n[i - 1], b = n[i], dt = b[0] - a[0]; if (dt <= 0 || dt > 240) continue;
      const v = mesafe({ lat: a[1], lon: a[2] }, { lat: b[1], lon: b[2] }) / dt * 3.6; if (v > 150) continue;
      const ic = !k || (i > k.i && i <= k.j);
      f.push({ type: 'Feature', properties: { renk: hizRengi(b[4] != null ? Math.max(b[4], v) : v), opak: ic ? 0.95 : 0.2 }, geometry: { type: 'LineString', coordinates: [[a[2], a[1]], [b[2], b[1]]] } });
    }
  }
  harita.getSource('gun').setData({ type: 'FeatureCollection', features: f });
}
function gunSinir(i, j) { const b = new maplibregl.LngLatBounds(); gunVeri.noktalar.slice(i, j + 1).forEach((p) => b.extend([p[2], p[1]])); return b; }
async function gunSayfa(id, gun) {
  sayfaAc('<b>Gün özeti</b><p class="alt">Yükleniyor…</p>');
  try { gunVeri = await api('/gun?id=' + encodeURIComponent(id) + (gun ? '&gun=' + gun : '')); } catch (e) { sayfaAc('<b>Gün özeti</b><p class="alt">' + esc(e.message) + '</p>'); return; }
  const o = gunVeri.ozet, n = gunVeri.noktalar, bugun = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const gunAdi = (g) => g === bugun ? 'Bugün' : new Date(g + 'T12:00:00Z').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' });
  const kutu = (deger, ad) => `<div class="kart" style="padding:10px 12px;margin:0"><div style="font:600 20px 'IBM Plex Mono',monospace">${deger}</div><small class="alt">${ad}</small></div>`;
  gunCiz(null);
  if (n.length > 1) harita.fitBounds(gunSinir(0, n.length - 1), { padding: { top: 90, bottom: 380, left: 40, right: 40 }, maxZoom: 16 });
  sayfaAc(`<div style="display:flex;align-items:center;gap:8px"><b style="flex:1">${esc(gunVeri.ad)} · gün özeti</b><button class="dugme" data-kapat>Kapat</button></div>
    ${gunVeri.gunler.length > 1 ? `<div style="display:flex;gap:6px;margin:8px 0;overflow-x:auto">${gunVeri.gunler.slice().reverse().map((g) => `<button class="dugme${g === gunVeri.gun ? ' ana' : ''}" data-gunsec="${g}">${gunAdi(g)}</button>`).join('')}</div>` : ''}
    ${n.length < 2 ? '<p class="alt">Bu gün için kayıt yok. Takip açıkken kaydedilir.</p>' : `
    <p class="alt" style="margin:6px 0 10px">${saatYaz(o.ilk)} – ${saatYaz(o.son)}${o.dikey == null ? ' · yükseklik bilgisi yok, inişler hızdan ayrıldı' : ''}</p>
    <div class="izgara">${kutu(o.inis, 'iniş')}${kutu(o.lift, 'lift')}${kutu(kmYaz(o.mesafe), 'kayılan mesafe')}${kutu(o.maks + ' km/sa', 'en yüksek hız')}${kutu(o.dikey != null ? o.dikey + ' m' : '–', 'toplam iniş yüksekliği')}${kutu(o.ort + ' km/sa', 'ortalama hız')}${kutu(sureYaz(o.sure), 'kayış süresi')}${kutu(o.yuksek != null ? o.yuksek + ' m' : '–', 'en yüksek nokta')}</div>
    ${UYGULAMA && id === kimlik.id && uygulamaDurum && uygulamaDurum.nabiz ? '<div id="nabiz-yer"></div>' : ''}
    <div style="display:flex;gap:10px;margin:12px 0 4px;font-size:12px;flex-wrap:wrap" class="alt">${HIZ_RENK.map((h, i) => `<span><span style="display:inline-block;width:14px;height:4px;border-radius:2px;background:${h[1]};vertical-align:middle"></span> ${i ? HIZ_RENK[i - 1][0] : 0}${h[0] === Infinity ? '+' : '–' + h[0]} km/sa</span>`).join('')}</div>
    ${o.kosular.length ? '<b style="display:block;margin-top:10px">İnişler</b>' + o.kosular.map((k, i) => `<div class="satir" data-kosu="${i}" style="cursor:pointer"><div class="renk" style="background:${hizRengi(k.maks)}">${i + 1}</div><div class="ic"><b>${saatYaz(k.bas)} · ${kmYaz(k.mesafe)}</b><small>en yüksek ${k.maks} km/sa${k.dikey != null ? ' · ' + k.dikey + ' m iniş' : ''} · ${sureYaz(k.son - k.bas)}</small></div></div>`).join('') : ''}`}`);
  const s = $('#sayfa');
  s.querySelector('[data-kapat]').onclick = () => { gunVeri = null; gunCiz(); s.classList.add('gizli'); };
  s.querySelectorAll('[data-gunsec]').forEach((b) => b.onclick = () => gunSayfa(id, b.dataset.gunsec));
  if (n.length > 1) nabizEkle(o);
  s.querySelectorAll('[data-kosu]').forEach((el) => el.onclick = () => {
    const k = o.kosular[+el.dataset.kosu]; gunCiz(+el.dataset.kosu);
    s.querySelectorAll('[data-kosu]').forEach((x) => x.style.background = x === el ? 'var(--ust)' : '');
    harita.fitBounds(gunSinir(k.i, k.j), { padding: { top: 90, bottom: 380, left: 40, right: 40 }, maxZoom: 16.5 });
  });
}
async function karsilastirSayfa() {
  sayfaAc('<b>Karşılaştır</b><p class="alt">Yükleniyor…</p>');
  let v; try { v = await api('/ozetler'); } catch (e) { sayfaAc('<b>Karşılaştır</b><p class="alt">' + esc(e.message) + '</p>'); return; }
  const olcu = { maks: ['En hızlı', (o) => o.maks + ' km/sa'], inis: ['En çok iniş', (o) => o.inis + ' iniş'], mesafe: ['En uzun mesafe', (o) => kmYaz(o.mesafe)], dikey: ['En çok yükseklik', (o) => o.dikey != null ? o.dikey + ' m' : '–'], sure: ['En uzun kayış', (o) => sureYaz(o.sure)] };
  let sec = karsilastirSayfa.sec || 'maks';
  const ciz2 = () => {
    karsilastirSayfa.sec = sec;
    const l = [...v.liste].sort((a, b) => (b.ozet[sec] ?? -1) - (a.ozet[sec] ?? -1));
    sayfaAc(`<b>Bugün · karşılaştır</b>
      <div style="display:flex;gap:6px;margin:8px 0;overflow-x:auto">${Object.entries(olcu).map(([k, o]) => `<button class="dugme${k === sec ? ' ana' : ''}" data-olcu="${k}" style="white-space:nowrap">${o[0]}</button>`).join('')}</div>
      ${l.length ? l.map((k, i) => `<div class="satir" data-kim="${k.id}" style="cursor:pointer"><div style="width:26px;text-align:center;font-weight:700">${['🥇', '🥈', '🥉'][i] || i + 1}</div><div class="renk" style="background:${k.renk}"></div><div class="ic"><b>${esc(k.ad)}${k.id === kimlik.id ? ' (sen)' : ''}</b><small>${k.ozet.inis} iniş · ${kmYaz(k.ozet.mesafe)} · en yüksek ${k.ozet.maks} km/sa</small></div><b style="font-family:'IBM Plex Mono',monospace">${olcu[sec][1](k.ozet)}</b></div>`).join('') : '<p class="alt">Bugün henüz kimsenin kaydı yok.</p>'}
      <p class="alt">Gizlenenler listede görünmez. Kişiye dokun: gün özeti.</p>`);
    document.querySelectorAll('#sayfa [data-olcu]').forEach((b) => b.onclick = () => { sec = b.dataset.olcu; ciz2(); });
    document.querySelectorAll('#sayfa [data-kim]').forEach((b) => b.onclick = () => gunSayfa(b.dataset.kim));
  };
  ciz2();
}

async function merkezSayfa() {
  sayfaAc('<b>Kayak merkezleri</b><p class="alt">Yükleniyor…</p>');
  await merkezListesi();
  const gm = grupMerkezi(), yon = yMod() === 'grup' || (yMod() === 'aksi' && !(kimlik && kimlik.grup));
  const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';
  const sira = [...merkezler].sort((a, b) => (b.id === gm) - (a.id === gm) || indirilen.has(b.id) - indirilen.has(a.id) || a.ad.localeCompare(b.ad, 'tr'));
  const toplam = merkezler.filter((m) => indirilen.has(m.id)).reduce((t, m) => t + (m.boyut || 0), 0);
  sayfaAc(`<b>Kayak merkezleri</b>
    <p class="alt" style="margin:6px 0 10px">İndirdiğin merkezlerin haritası ve pistleri telefonda saklanır, internetsiz çalışır.${toplam ? ' Telefonda: ' + mb(toplam) : ''}</p>
    ${merkezler.length ? '' : '<p class="alt">Liste alınamadı. İnternete bağlanıp tekrar dene.</p>'}
    ${sira.map((m) => `<div class="satir" style="gap:8px"><div class="ic" data-git="${m.id}" style="cursor:pointer"><b>${esc(m.ad)}${m.id === gm ? ' <span style="color:var(--sari)">★ grup</span>' : ''}</b><small>${esc(m.il || '')}${m.il ? ' · ' : ''}${m.km} km pist · ${m.lift} lift · ${mb(m.boyut || 0)}</small></div>
      ${yon && m.id !== gm ? `<button class="dugme" data-grup="${m.id}" title="Grubun merkezi yap">★</button>` : ''}
      ${indirilen.has(m.id) ? `<button class="dugme" data-sil="${m.id}">✓ Sil</button>` : `<button class="dugme ana" data-indir="${m.id}">İndir</button>`}</div>`).join('')}`);
  const s = $('#sayfa');
  s.querySelectorAll('[data-git]').forEach((e) => e.onclick = () => { const m = merkezBul(e.dataset.git); s.classList.add('gizli'); harita && harita.fitBounds([[m.bbox[0], m.bbox[1]], [m.bbox[2], m.bbox[3]]], { padding: { top: 90, bottom: 110, left: 20, right: 20 } }); });
  s.querySelectorAll('[data-indir]').forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try { await merkezIndir(b.dataset.indir, (t) => b.textContent = t); bildir('İndirildi ✓'); merkezSayfa(); }
    catch (e) { bildir(e.message, 4000); b.disabled = false; b.textContent = 'İndir'; }
  });
  s.querySelectorAll('[data-sil]').forEach((b) => b.onclick = async () => { if (b.dataset.sil === gm) ls.koy('kayak-indirme-red-' + gm, true); await merkezSil(b.dataset.sil); merkezSayfa(); });
  s.querySelectorAll('[data-grup]').forEach((b) => b.onclick = async () => {
    try { await yApi('/y/ayar', { method: 'POST', govde: { merkez: b.dataset.grup } }); if (veri && veri.grup) veri.grup.merkez = b.dataset.grup; bildir('Grubun merkezi: ' + merkezBul(b.dataset.grup).ad); merkezSayfa(); }
    catch (e) { bildir(e.message, 4000); }
  });
}

// ---------------- 4. yönetim ----------------
let yZaman = null, yVeri = null;
// Yönetim: grup yöneticisi kendi grubunu, Aksi yöneticisi (Taylan) kodsuz ana grubu yönetir.
function yMod() { return kimlik && kimlik.yonetici ? 'grup' : (aksiBelirtec() ? 'aksi' : null); }
const yApi = (yol, o = {}) => api(yol, { ...o, yonetici: true, aksi: yMod() === 'aksi', taban: yMod() === 'aksi' ? SUNUCU : undefined });
async function yonetimAc() {
  $('#y-haritaya').onclick = (e) => { e.preventDefault(); location.hash = ''; };
  document.querySelectorAll('.aksi-ozel').forEach((e) => e.classList.toggle('gizli', !aksiBelirtec()));
  const geri = document.querySelector('#yonetim a[href="/Aksi/"]'); if (geri) geri.classList.toggle('gizli', !aksiBelirtec());
  if (!yMod()) { $('#y-hata').innerHTML = 'Bu ekran grup yöneticisine açık.'; return; }
  await yonetimYenile(true); if (aksiBelirtec()) udidYenile();
  clearInterval(yZaman); yZaman = setInterval(() => { if (!document.hidden && location.hash === '#yonetim') yonetimYenile(false); }, 20000);
}
async function yonetimYenile(formuDoldur) {
  try { yVeri = await yApi('/y/liste'); $('#y-hata').textContent = ''; }
  catch (e) { $('#y-hata').textContent = e.message; return; }
  const a = yVeri.ayar, gb = yVeri.grup || {};
  $('#y-grup-kart').classList.toggle('gizli', !gb.kod);
  if (gb.kod) { $('#y-kod').textContent = gb.kod; if (formuDoldur) { $('#y-grup-ad').value = gb.ad; $('#y-onay-gerekli').checked = !!gb.onayGerekli; } }
  const modAd = { 2: 'hareket (sık)', 1: 'seyrek', '-1': 'sessiz' }[yVeri.mod];
  $('#y-durum').textContent = `Bugün ${yVeri.istekBugun.toLocaleString('tr')} istek (sigorta ${yVeri.sigorta.toLocaleString('tr')}). Telefonlar şu an: ${modAd}. Onaylı isim: ${yVeri.onayliAdlar || 0} (bu adlarla girenler onay beklemez).`;
  const bekleyen = yVeri.kisiler.filter((k) => k.durum === 'bekliyor');
  $('#y-bekleyen').innerHTML = bekleyen.length ? bekleyen.map((k) => `<div class="satir"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.ad)}</b><small>${once(k.kayit)}</small></div><button class="dugme ana" data-onay="${k.id}">Onayla</button><button class="dugme" data-red="${k.id}">Reddet</button></div>`).join('') : '<span class="alt">Bekleyen yok.</span>';
  const onayli = yVeri.kisiler.filter((k) => k.durum === 'onayli');
  $('#y-grup').innerHTML = onayli.length ? onayli.map((k) => `<div class="satir"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.ad)}</b><small>${k.son ? once(k.son.tst) + (k.son.kaynak === 'ot' ? (k.uygulama ? ' · 📱 Uygulama' : ' · OwnTracks') : ' · sayfa') + (k.son.batt != null ? ' · 🔋%' + k.son.batt : '') : 'konum yok'}${k.gizli ? ' · gizli' : ''}${k.bildirim ? ' · 🔔' : ''}</small></div>${gb.kod ? `<button class="dugme" data-yon="${k.id}" data-deger="${k.yonetici ? '' : '1'}">${k.yonetici ? '★ Yönetici' : '☆'}</button>` : ''}<button class="dugme" data-sil="${k.id}">Çıkar</button></div>`).join('') : '<span class="alt">Henüz kimse yok.</span>';
  document.querySelectorAll('#yonetim [data-yon]').forEach((b) => b.onclick = () => yIslem('/y/yonetici', { id: b.dataset.yon, deger: !!b.dataset.deger }, b.dataset.deger ? 'Yönetici yapıldı' : 'Yöneticilik kaldırıldı'));
  document.querySelectorAll('#yonetim [data-onay]').forEach((b) => b.onclick = () => yIslem('/y/onay', { id: b.dataset.onay }));
  document.querySelectorAll('#yonetim [data-red]').forEach((b) => b.onclick = () => yIslem('/y/sil', { id: b.dataset.red }));
  document.querySelectorAll('#yonetim [data-sil]').forEach((b) => b.onclick = () => confirm('Gruptan çıkarılsın mı? Adı da unutulur; tekrar girerse onay gerekir.') && yIslem('/y/sil', { id: b.dataset.sil }));
  $('#y-takip-durum').textContent = a.bitti ? 'Takip KAPALI.' : 'Takip açık.' + (a.bitis ? ' Otomatik bitiş: ' + new Date(a.bitis).toLocaleString('tr') : '');
  if (formuDoldur) {
    $('#y-acilis').value = a.acilis; $('#y-kapanis').value = a.kapanis; $('#y-aralik').value = a.aralik; $('#y-mesafe').value = a.mesafe;
    if (a.bitis) { const d = new Date(a.bitis - new Date().getTimezoneOffset() * 60000); $('#y-bitis').value = d.toISOString().slice(0, 16); }
  }
}
let udidler = [];
async function udidYenile() {
  try { udidler = (await api('/y/udid', { yonetici: true, aksi: true, taban: SUNUCU })).udidler || []; } catch { return; }
  $('#y-udid').innerHTML = udidler.length ? udidler.map((u) => `<div class="satir"><div class="renk" style="background:#e8ecff">📱</div><div class="ic"><b>${esc(u.ad || u.cihazAdi || '?')}</b><small>${esc(u.model)} · iOS ${esc(u.surum)} · ${once(u.zaman)}<br><code style="font-size:11px">${esc(u.udid)}</code></small></div><button class="dugme" data-udid-sil="${esc(u.udid)}">Sil</button></div>`).join('') : '<span class="alt">Henüz kayıtlı iPhone yok.</span>';
  document.querySelectorAll('#yonetim [data-udid-sil]').forEach((b) => b.onclick = async () => {
    if (!confirm('Listeden silinsin mi? (Apple hesabındaki kaydı silmez)')) return;
    try { await api('/y/udid-sil', { method: 'POST', govde: { udid: b.dataset.udidSil }, yonetici: true, aksi: true, taban: SUNUCU }); udidYenile(); } catch (e) { bildir(e.message); }
  });
}
// Paylaşım linkleri (WhatsApp vb. için telefonun paylaş menüsü)
const PAYLAS = {
  get katil() {
    const kod = (yVeri && yVeri.grup && yVeri.grup.kod) || (kimlik && kimlik.grup) || '';
    const ad = (yVeri && yVeri.grup && yVeri.grup.ad) || (kimlik && kimlik.grupAd) || 'Kayak';
    return { url: location.origin + '/snowboard/' + (kod ? '?g=' + kod : ''), metin: `🏂 ${ad}: kayarken birbirimizi haritada görelim. Linke gir, adını yaz${kod ? ` (davet kodu: ${kod})` : ''}.` };
  },
  udid: { url: location.origin + '/Aksi/kayak-yukle/udid.html', metin: '📱 iPhone kullananlar: Kayak uygulaması için telefonunu kaydet (1 dk). Safari ile aç → adını yaz → Cihazımı kaydet → Ayarlar → Profil İndirildi → Yükle.' },
  yukle: { url: location.origin + '/Aksi/kayak-yukle/', metin: '⬇️ Kayak uygulaması hazır. iPhone\'da Safari ile aç → Yükle. (Önce cihaz kaydı yapanlar kurabilir.)' },
};
async function paylas(tur) {
  const p = PAYLAS[tur];
  if (navigator.share) { try { await navigator.share({ text: p.metin, url: p.url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(p.metin + '\n' + p.url); bildir('Kopyalandı, gruba yapıştır', 3000); } catch { prompt('Link:', p.url); }
}
document.querySelectorAll('[data-paylas]').forEach((b) => b.onclick = () => paylas(b.dataset.paylas));
document.querySelectorAll('[data-kopyala-link]').forEach((b) => b.onclick = async () => {
  const p = PAYLAS[b.dataset.kopyalaLink];
  try { await navigator.clipboard.writeText(p.url); bildir('Kopyalandı: ' + p.url, 3000); } catch { prompt('Link:', p.url); }
});
$('#y-udid-txt').onclick = () => {
  if (!udidler.length) { bildir('Liste boş'); return; }
  // Apple'ın .deviceids (plist) biçimi; ad yalnız harf/rakam/boşluk (Türkçe harfler sadeleştirilir).
  const sade = (t) => String(t || '').replace(/[çÇ]/g, 'c').replace(/[ğĞ]/g, 'g').replace(/[ıİ]/g, 'i').replace(/[öÖ]/g, 'o').replace(/[şŞ]/g, 's').replace(/[üÜ]/g, 'u')
    .replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    // Apple'ın örnek .txt biçimi: sekmeyle ayrılmış, sonunda boş satır YOK (Apple bunu kabul etti).
  const satirlar = udidler.map((u) => `${u.udid}\t${sade(u.ad || u.cihazAdi) || 'iPhone ' + u.udid.slice(-6)}\tios`);
  const txt = ['Device ID\tDevice Name\tDevice Platform', ...satirlar].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/octet-stream' })); a.download = 'kayak-cihazlar.txt'; a.click();
};
async function yIslem(yol, govde, mesaj) {
  try { await yApi(yol, { method: 'POST', govde }); if (mesaj) bildir(mesaj); await yonetimYenile(false); }
  catch (e) { bildir(e.message, 4000); }
}
$('#y-grup-kaydet').onclick = () => yIslem('/y/ayar', { grupAd: $('#y-grup-ad').value, onayGerekli: $('#y-onay-gerekli').checked }, 'Kaydedildi ✓');
$('#y-ayar-kaydet').onclick = () => yIslem('/y/ayar', { acilis: $('#y-acilis').value, kapanis: $('#y-kapanis').value, aralik: +$('#y-aralik').value, mesafe: +$('#y-mesafe').value }, 'Kaydedildi ✓');
$('#y-bitis-kaydet').onclick = () => { const v = $('#y-bitis').value; yIslem('/y/ayar', { bitis: v ? new Date(v).getTime() : null }, 'Bitiş kaydedildi ✓'); };
$('#y-bitir').onclick = () => confirm('Takip şimdi bitsin mi? Telefonlar sessiz moda geçer.') && yIslem('/y/ayar', { bitti: true, bitis: null }, 'Takip bitti');
$('#y-baslat').onclick = () => yIslem('/y/ayar', { bitti: false }, 'Takip açık');
$('#y-bildirim').onclick = () => bildirimAc(true);
$('#y-sifirla').onclick = () => { const v = prompt('Herkes ve tüm veriler silinecek. Onay için SİL yaz:'); if (v === 'SİL') yIslem('/y/sifirla', { onay: 'SİL' }, 'Silindi'); };

// iPhone'da Safari'den açıldıysa: Paylaş menüsünü gösteren "ana ekrana ekle" balonu (ana ekrandan açılınca görünmez).
function ekleBalonu() {
  const b = $('#ekle-balon');
  let kapali = false; try { kapali = sessionStorage.getItem('kayak-balon-kapali') === '1'; } catch { }
  b.classList.toggle('gizli', !IOS || KURULU || UYGULAMA || kapali);
  b.querySelector('.kapat').onclick = () => { b.classList.add('gizli'); try { sessionStorage.setItem('kayak-balon-kapali', '1'); } catch { } };
}
$('#ana-ekrana-ekle').addEventListener('click', () => { if (IOS) { try { sessionStorage.removeItem('kayak-balon-kapali'); } catch { } ekleBalonu(); } });

// ---------------- başlangıç ----------------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
swTaban();
if (location.pathname.endsWith('/index.html')) history.replaceState(null, '', location.pathname.replace(/index\.html$/, '') + location.hash);
(async () => {
  ekleBalonu();
  yonlendir();
  if (kimlik && location.hash !== '#yonetim') { await benYenile(); if (kimlik && benBilgi && benBilgi.durum !== 'onayli' && !$('#harita-ekran').classList.contains('gizli')) yonlendir(); }
})();
