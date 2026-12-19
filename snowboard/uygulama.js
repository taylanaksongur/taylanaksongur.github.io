/* Snowbud (Aksi Kayak) — Sarıkamış grup konum haritası.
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
const ANDROID_UYG = !!(window.KayakAndroid && window.KayakAndroid.postMessage);   // Snowbud Android uygulaması
const UYGULAMA = ANDROID_UYG || !!(window.KAYAK_UYGULAMA && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kayak);
const yerel = (m) => { try { if (ANDROID_UYG) window.KayakAndroid.postMessage(JSON.stringify(m)); else window.webkit.messageHandlers.kayak.postMessage(m); } catch { } };
let uygulamaDurum = null;
window.kayakUygulamaDurum = (d) => { uygulamaDurum = d; if (typeof takipCiz === 'function') takipCiz(); };
const KURULU = UYGULAMA || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let kimlik = ls.al('kayak-kimlik');      // etkin grup kaydı {id, anahtar, ad, grup, grupAd, yonetici}
// Telefondaki bütün grup kayıtları; biri etkin (konum yalnız etkin gruba gider).
let gruplar = (ls.al('kayak-gruplar') || []).filter((g) => g && g.id);
if (kimlik && !gruplar.some((g) => g.id === kimlik.id)) { gruplar.unshift({ ...kimlik }); ls.koy('kayak-gruplar', gruplar); }
function kimlikKaydet() {
  if (!kimlik) return;
  ls.koy('kayak-kimlik', kimlik);
  const i = gruplar.findIndex((g) => g.id === kimlik.id);
  if (i < 0) gruplar.unshift({ ...kimlik }); else gruplar[i] = { ...kimlik };
  ls.koy('kayak-gruplar', gruplar);
}
function grupGec(id) {
  const g = gruplar.find((x) => x.id === id); if (!g) return;
  ls.koy('kayak-kimlik', g); location.hash = ''; location.reload();
}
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
  if (h === '#giris') { goster('#giris'); $('#giris-geri').classList.remove('gizli'); $('#giris-geri').textContent = '‹ Haritaya dön'; return; }
  // Grubu olmayan da önce haritayı görür; gruba katılma sonra (üstteki "Gruba katıl").
  document.body.classList.toggle('misafir', !kimlik);
  if (!kimlik) { goster('#harita-ekran'); haritaAc(); return; }
  if (benBilgi && benBilgi.durum !== 'onayli') { goster('#kurulum'); onayBekle(); return; }
  if (h === '#sohbet' && !$('#harita-ekran').classList.contains('gizli')) { sohbetAc(); return; }
  goster('#harita-ekran'); haritaAc();
}
addEventListener('hashchange', yonlendir);

// ---------------- 1. katılım ----------------
function swTaban() {
  try {
    const hepsi = [TABAN(), ...gruplar.map((g) => SUNUCU + (g.grup ? '/g/' + g.grup : ''))];
    caches.open('kayak-ayar').then((c) => { c.put('/snowboard/__taban', new Response(TABAN())); c.put('/snowboard/__tabanlar', new Response(JSON.stringify([...new Set(hepsi)]))); });
  } catch { }
}
if (kimlik) setTimeout(swTaban, 0);
function kimlikKoy(v, ek) { kimlik = { id: v.id, anahtar: v.anahtar, ad: v.ad, ...ek }; kimlikKaydet(); swTaban(); }
const kodAl = () => $('#kod').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
$('#katil').onclick = async () => {
  const ad = $('#ad').value.trim(), kod = kodAl();
  $('#giris-hata').textContent = '';
  if (!/^[A-Z0-9]{6}$/.test(kod)) { $('#giris-hata').textContent = 'Davet kodunu yaz (6 karakter).'; return; }
  if (ad.length < 2) { $('#giris-hata').textContent = 'Adını yaz.'; return; }
  $('#katil').disabled = true;
  const gonder = async (ayni) => {
    const v = await api('/katil', { method: 'POST', govde: { ad, ...(ayni === undefined ? {} : { ayni }) }, taban: SUNUCU + '/g/' + kod });
    if (gruplar.some((g) => g.grup === kod && g.id !== v.id)) gruplar = gruplar.filter((g) => g.grup !== kod);
    kimlikKoy(v, { grup: kod, ...(v.yonetici ? { yonetici: true } : {}) });
    location.hash = ''; location.reload();
  };
  try {
    try { await gonder(); }
    catch (e) {
      // Bu adla biri zaten var: aynı kişi mi (başka cihazı), yoksa adaşı mı?
      if (e.durum !== 409 || e.message !== 'AYNI_AD') throw e;
      const c = await secimSor(`Grupta “${ad}” adıyla biri zaten var.\nBu sen misin (başka telefonun ya da uygulaman)?`, [{ ad: 'Evet, benim: aynı kişi olarak gir', deger: 'evet' }, { ad: 'Hayır, başka biriyim', deger: 'hayir' }]);
      if (c === 'evet') await gonder(true);
      else if (c === 'hayir') await gonder(false);
    }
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
    setTimeout(() => { location.hash = ''; location.reload(); }, 1200);
  } catch (e) { $('#kur-hata').textContent = e.message; }
  $('#grup-kur').disabled = false;
};
(() => {
  const q = new URLSearchParams(location.search);
  const g = (q.get('g') || '').toUpperCase(); if (!g) return;
  const a = (q.get('a') || '').toUpperCase();
  history.replaceState(null, '', location.pathname + location.hash);
  // Aktarım bağlantısı (?g=GRUP&a=KOD): diğer cihazdaki kişi olarak gir.
  if (a) { $('#kod').value = g; $('#aktar-kod').value = a; $('#aktar-kutu').classList.remove('gizli'); location.hash = '#giris'; setTimeout(() => $('#aktar-al').click(), 300); return; }
  const var_ = gruplar.find((x) => x.grup === g);
  if (var_) { if (!kimlik || kimlik.id !== var_.id) grupGec(var_.id); return; }
  $('#kod').value = g; $('#kod').dispatchEvent(new Event('input'));
  location.hash = '#giris';
})();
$('#giris-geri').onclick = () => { location.hash = ''; yonlendir(); };
// Başka cihazdan aynı kişi olarak gir (aynı adla ikinci kişi açılmasın, yöneticilik korunsun).
$('#aktar-ac').onclick = () => { $('#aktar-kutu').classList.toggle('gizli'); setTimeout(() => $('#aktar-kod').focus(), 50); };
$('#aktar-al').onclick = async () => {
  const kod = kodAl(), a = $('#aktar-kod').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  $('#aktar-hata').textContent = '';
  if (!/^[A-Z0-9]{6}$/.test(kod)) { $('#aktar-hata').textContent = 'Önce yukarıya davet kodunu yaz (6 karakter).'; return; }
  if (a.length !== 6) { $('#aktar-hata').textContent = 'Diğer cihazda gösterilen 6 karakterlik kodu yaz.'; return; }
  $('#aktar-al').disabled = true;
  try {
    const v = await api('/aktarim/al', { method: 'POST', govde: { kod: a }, taban: SUNUCU + '/g/' + kod });
    gruplar = gruplar.filter((x) => x.grup !== kod || x.id === v.id);
    kimlikKoy(v, { grup: kod, ...(v.yonetici ? { yonetici: true } : {}) });
    location.hash = ''; location.reload();
  } catch (e) { $('#aktar-hata').textContent = e.message; }
  $('#aktar-al').disabled = false;
};
async function cihazEkle() {
  if (!kimlik || !kimlik.grup) { bildir('Bu grupta kullanılamıyor.'); return; }
  try {
    const { kod } = await api('/aktarim', { method: 'POST', govde: { anahtar: kimlik.anahtar } });
    const url = location.origin + '/snowboard/?g=' + kimlik.grup + '&a=' + kod;
    const c = await secimSor(`Başka cihazda sen olarak gir\n\nDiğer cihazda Snowbud'u aç → Gruba katıl → “Başka cihazımda zaten üyeyim”\n\nDavet kodu: ${kimlik.grup}\nAktarım kodu: ${kod}\n\n10 dakika geçerli, bir kez kullanılır. Kimseyle paylaşma.`, [{ ad: 'Kodu kopyala', deger: 'kopyala' }, { ad: 'Bağlantıyı paylaş (kendine)', deger: 'paylas' }]);
    if (c === 'kopyala') { try { await navigator.clipboard.writeText(kod); bildir('Kopyalandı: ' + kod); } catch { bildir('Kod: ' + kod, 8000); } }
    if (c === 'paylas') { try { if (navigator.share) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); bildir('Bağlantı kopyalandı'); } } catch { } }
  } catch (e) { bildir(e.message, 5000); }
}

// ---------------- 2. onay bekleme ----------------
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
    if (kimlik && (!!benBilgi.yonetici !== !!kimlik.yonetici || (benBilgi.grup && benBilgi.grup.ad !== kimlik.grupAd))) { kimlik.yonetici = !!benBilgi.yonetici; kimlik.grupAd = benBilgi.grup && benBilgi.grup.ad; kimlikKaydet(); }
    uygulamayaKimlik(); if (benBilgi.durum === 'onayli') bildirimSessizYenile(); return benBilgi;
  }
  catch (e) {
    if (e.durum === 401) { // kayıt silinmiş / reddedilmiş
      grubuBirak(); bildir('Bu gruptaki kaydın bulunamadı.', 4000);
    }
    return null;
  }
}

function uygulamayaKimlik() {
  if (UYGULAMA && kimlik && benBilgi && benBilgi.durum === 'onayli') yerel({ tur: 'kimlik', id: kimlik.id, anahtar: kimlik.anahtar, sunucu: TABAN() });
}
let onayZaman = null;
function onayBekle() {
  $('#k-ad').textContent = kimlik.ad;
  $('#onay-metin').textContent = benBilgi && benBilgi.bitti ? 'Bu grupta takip şu an kapalı.' : 'Grup yöneticisinin onayı bekleniyor…';
  clearInterval(onayZaman);
  onayZaman = setInterval(async () => {
    if (document.hidden || $('#kurulum').classList.contains('gizli')) return;
    await benYenile();
    if (benBilgi && benBilgi.durum === 'onayli') { clearInterval(onayZaman); yonlendir(); }
  }, 6000);
}
// Etkin gruptan çık: kayıt bu telefondan silinir; başka grup varsa ona geçilir.
function grubuBirak() {
  if (!kimlik) return;
  gruplar = gruplar.filter((g) => g.id !== kimlik.id); ls.koy('kayak-gruplar', gruplar);
  ls.sil('kayak-mesajlar-' + kimlik.id);
  if (gruplar.length) { grupGec(gruplar[0].id); return; }
  ls.sil('kayak-kimlik'); yerel({ tur: 'cikis' }); kimlik = null; benBilgi = null; location.hash = ''; location.reload();
}
async function grubuBirakSor() {
  const ad = (kimlik && (kimlik.grupAd || (kimlik.grup ? kimlik.grup : 'Sarıkamış'))) || '';
  const c = await secimSor(`“${ad}” grubundan çıkılsın mı? Tekrar girmek için davet kodu gerekir.`, [{ ad: 'Gruptan çık', deger: 1, tehlike: true }]);
  if (c) grubuBirak();
}
$('#kayit-sil').onclick = (e) => { e.preventDefault(); grubuBirakSor(); };
$('#gruplar-ac2').onclick = () => { goster('#harita-ekran'); gruplarSayfa(); };

// Alttan açılan seçim penceresi (onay/eylem). Promise: seçilen değer ya da null.
function secimSor(baslik, secenekler) {
  return new Promise((ok) => {
    const k = $('#secim');
    k.innerHTML = `<div class="kutu2"><div class="grup2">${baslik ? `<div class="baslik2">${esc(baslik)}</div>` : ''}${secenekler.map((x, i) => `<button data-i="${i}" class="${x.tehlike ? 'tehlike' : ''}">${esc(x.ad)}</button>`).join('')}</div><button class="vazgec" data-i="-1">Vazgeç</button></div>`;
    k.classList.remove('gizli');
    const bitir = (v) => { k.classList.add('gizli'); k.innerHTML = ''; ok(v); };
    k.onclick = (e) => { const b = e.target.closest('button'); if (b) bitir(+b.dataset.i < 0 ? null : secenekler[+b.dataset.i].deger); else if (e.target === k) bitir(null); };
  });
}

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

// İzin önceden verildiyse aboneliği bu gruba da sessizce kaydet (grup değişince bildirim kopmasın).
let sessizAbone = false;
async function bildirimSessizYenile() {
  if (sessizAbone || UYGULAMA || !('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  sessizAbone = true;
  try {
    const kayit = await navigator.serviceWorker.ready;
    let sub = await kayit.pushManager.getSubscription();
    if (!sub) { const { anahtar } = await api('/vapid'); sub = await kayit.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(anahtar) }); }
    await api('/push', { method: 'POST', govde: { sub: sub.toJSON() } });
  } catch { }
}

// ---------------- 3. harita ----------------
let harita = null, haritaHazir = false, yenileZaman = null, izlenen = null, tumIzler = false;
// İz süresi: 'oto' (Güvenli 60 dk, Kayıt 15 dk) ya da herkes için 15/30/60 dk. Seçim telefonda kalır.
let izSecim = String(ls.al('kayak-iz-dk') || 'oto');
// Tam iz yalnız açılan kişi ya da "Herkesin izi" için istenir; diğerlerinden yalnız son 15 dk gelir (veri tasarrufu).
const haritaYolu = () => '/harita?ms=' + sonMesajZamani() + (izSecim !== 'oto' ? '&iz=' + izSecim : '') + (tumIzler ? '&izle=tum' : izlenen ? '&izle=' + encodeURIComponent(izlenen) : '');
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
  if (m.dem) { ilerleme && ilerleme('3B…'); await demIndir(id).catch(() => { }); }
  indirilen.add(id); ls.koy('kayak-indirilen', [...indirilen]);
  if (harita) await merkezHaritaya(id);
}
async function demIndir(id) {
  const c = await fetch(MERKEZ_URL + 'merkezler/' + id + '-dem.pmtiles', { cache: 'no-cache' });
  if (!c.ok) throw new Error('3B verisi yok');
  await depo.koy('dem:' + id, await c.blob());
}
async function merkezSil(id) {
  if (ucBoyut && ucBoyut.id === id) ucBoyutKapat();
  await depo.sil('dem:' + id); demVar.delete(id);
  await depo.sil('pm:' + id); await depo.sil('pist:' + id);
  indirilen.delete(id); ls.koy('kayak-indirilen', [...indirilen]);
  if (harita && haritadaki.has(id)) { harita.getStyle().layers.filter((l) => l.id.startsWith('m-' + id + '-')).forEach((l) => harita.removeLayer(l.id)); harita.removeSource('m-' + id); ['dem-' + id, 'demt-' + id].forEach((k) => harita.getSource(k) && harita.removeSource(k)); haritadaki.delete(id); pistleriBirlestir(); }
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
  const katmanlar = basemaps.layers('m-' + id, basemaps.namedFlavor('dark'), { lang: 'tr' }).filter((l) => l.type !== 'background');
  for (const l of katmanlar) harita.addLayer({ ...l, id: 'm-' + id + '-' + l.id, layout: { ...(l.layout || {}), visibility: uyduAcik ? 'none' : 'visible' } }, 'pist-alan');
  haritadaki.add(id);
  // 3B kabartma: yükseklik verisi varsa gölgeli kabartma (2B'de de) ve 3B arazi kaynağı.
  let dem = await depo.al('dem:' + id);
  if (!dem && merkezBul(id) && merkezBul(id).dem && navigator.onLine) { try { await demIndir(id); dem = await depo.al('dem:' + id); } catch { } }
  if (dem) {
    pmProtokol.add(new pmtiles.PMTiles(new pmtiles.FileSource(new File([dem], id + '-dem.pmtiles'))));
    const k = { type: 'raster-dem', url: 'pmtiles://' + id + '-dem.pmtiles', encoding: 'terrarium', tileSize: 256, attribution: 'Yükseklik: Terrain Tiles (AWS, Mapzen)' };
    harita.addSource('dem-' + id, k); harita.addSource('demt-' + id, k);
    const once = katmanlar.find((l) => l.type === 'symbol' || /road|transit|building/.test(l.id));
    harita.addLayer({ id: 'm-' + id + '-kabartma', type: 'hillshade', source: 'dem-' + id, layout: { visibility: uyduAcik ? 'none' : 'visible' }, paint: { 'hillshade-exaggeration': 0.75, 'hillshade-shadow-color': '#070b24', 'hillshade-highlight-color': '#dfe8ff', 'hillshade-accent-color': '#2a3570', 'hillshade-illumination-direction': 315 } }, once ? 'm-' + id + '-' + once.id : 'pist-alan');
    demVar.add(id);
    $('#ucb').classList.remove('gizli');
  }
  try { pistVerisi.set(id, JSON.parse(pist)); } catch { }
  pistleriBirlestir();
}
const TURKIYE = [[25.6, 35.8], [44.9, 42.2]];
// ---- 3B dağ görünümü (MapLibre arazi; uydu açıkken uydu görüntüsü dağın üstüne serilir) ----
const demVar = new Set();
let ucBoyut = null;
function ucBoyutKaynak() {
  const c = harita.getCenter(), ic = [...demVar].find((id) => { const m = merkezBul(id); return m && c.lng >= m.bbox[0] && c.lng <= m.bbox[2] && c.lat >= m.bbox[1] && c.lat <= m.bbox[3]; });
  return ic || (demVar.has(grupMerkezi()) ? grupMerkezi() : [...demVar][0]);
}
// 3B'de karlı dağ renkleri: zemin kar beyazı, orman soluk yeşil-gri, yazılar koyu. 2B'ye dönünce eski renkler.
const karEski = new Map();
function karliGorunum(ac) {
  const st = harita.getStyle(); if (!st) return;
  const koy = (id, ozellik, deger) => { const k = id + '|' + ozellik; try { if (ac) { if (!karEski.has(k)) karEski.set(k, harita.getPaintProperty(id, ozellik)); harita.setPaintProperty(id, ozellik, deger); } else if (karEski.has(k)) { harita.setPaintProperty(id, ozellik, karEski.get(k)); karEski.delete(k); } } catch { } };
  for (const l of st.layers) {
    if (l.id === 'zemin') koy(l.id, 'background-color', '#dfe6f2');
    else if (l.id === 'genel') koy(l.id, 'raster-opacity', 0.25);
    if (!l.id.startsWith('m-')) continue;
    if (l.type === 'fill') koy(l.id, 'fill-color', /water/.test(l.id) ? '#8fb4e3' : /wood|forest|landcover|park|grass|scrub/.test(l.id) ? '#b9c8c4' : '#eef2f9');
    else if (l.type === 'line' && /road|path|rail/.test(l.id)) koy(l.id, 'line-color', '#a3adc9');
    else if (l.type === 'line' && /water/.test(l.id)) koy(l.id, 'line-color', '#8fb4e3');
    else if (l.type === 'symbol') { koy(l.id, 'text-color', '#243063'); koy(l.id, 'text-halo-color', '#ffffff'); }
    else if (l.type === 'hillshade') { koy(l.id, 'hillshade-shadow-color', '#3d4c86'); koy(l.id, 'hillshade-highlight-color', '#ffffff'); koy(l.id, 'hillshade-accent-color', '#7d8cc0'); koy(l.id, 'hillshade-exaggeration', 0.6); }
  }
  koy('pist', 'line-width', ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 6]);
  koy('pist-ad', 'text-color', '#10183f'); koy('pist-ad', 'text-halo-color', '#ffffff');
}
function ucBoyutAc() {
  const id = ucBoyutKaynak(); if (!id) { bildir('3B için bir kayak merkezi indir', 3000); return; }
  const m = merkezBul(id), c = harita.getCenter();
  const icinde = m && c.lng >= m.bbox[0] && c.lng <= m.bbox[2] && c.lat >= m.bbox[1] && c.lat <= m.bbox[3];
  ucBoyut = { id };
  harita.setTerrain({ source: 'demt-' + id, exaggeration: 1.35 });
  try { harita.setSky({ 'sky-color': '#2a3a8a', 'horizon-color': '#8ea2e8', 'fog-color': '#1a2256', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.25, 'atmosphere-blend': 0.6 }); } catch { }
  harita.touchZoomRotate.enableRotation(); harita.dragRotate.enable();
  karliGorunum(true);
  // Bakış yönü: liftlerin alttan üste ortalama yönü (OSM'de lift alttan üste çizilir) → kamera yokuş yukarı bakar.
  const ozel = (pistVerisi.get(id) || { features: [] }).features;
  let ux = 0, uy = 0;
  ozel.forEach((f) => { if (f.properties.aerialway && f.geometry.type === 'LineString') { const k = f.geometry.coordinates, a = k[0], z = k[k.length - 1]; ux += (z[0] - a[0]) * Math.cos(a[1] * Math.PI / 180); uy += z[1] - a[1]; } });
  const bearing = harita.getBearing() || (ux || uy ? Math.atan2(ux, uy) * 180 / Math.PI : -25);
  if (icinde && harita.getZoom() >= 12.5) harita.easeTo({ center: c, pitch: 64, bearing, duration: 1400 });
  else {
    // Merkez: pist/lift orta noktalarının ortancası (uzaktaki tek bir lift kamerayı kaydırmasın)
    const xs = [], ys = []; ozel.forEach((f) => { const k = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates; const p = k[Math.floor(k.length / 2)]; xs.push(p[0]); ys.push(p[1]); });
    const ort = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
    harita.easeTo({ center: xs.length ? [ort(xs), ort(ys)] : [(m.bbox[0] + m.bbox[2]) / 2, (m.bbox[1] + m.bbox[3]) / 2], zoom: 13.4, pitch: 62, bearing, duration: 1500 });
  }
  $('#ucb').classList.add('acik'); $('#ucb').textContent = '2B'; $('#pusula').classList.remove('gizli');
}
function ucBoyutKapat() {
  ucBoyut = null;
  harita.setTerrain(null); karliGorunum(false);
  harita.easeTo({ pitch: 0, bearing: 0, duration: 800 });
  harita.touchZoomRotate.disableRotation();
  $('#ucb').classList.remove('acik'); $('#ucb').textContent = '3B'; $('#pusula').classList.add('gizli');
}
$('#ucb').onclick = () => (ucBoyut ? ucBoyutKapat() : ucBoyutAc());
$('#pusula').onclick = () => harita.easeTo({ bearing: 0, duration: 600 });
function grupMerkezi() { return (veri && veri.grup && veri.grup.merkez) || (benBilgi && benBilgi.grup && benBilgi.grup.merkez) || null; }
let gmYapildi = false;
async function grupMerkeziHazirla() {
  const id = grupMerkezi(); if (!id || !haritaHazir || gmYapildi) return;
  gmYapildi = true;
  if (!merkezBul(id)) await merkezListesi();
  const m = merkezBul(id);
  if (m && harita.getZoom() < 9 && !ucBoyut) harita.fitBounds([[m.bbox[0], m.bbox[1]], [m.bbox[2], m.bbox[3]]], { padding: { top: 90, bottom: 110, left: 20, right: 20 }, duration: 1200 });
  if (!indirilen.has(id) && navigator.onLine && !ls.al('kayak-indirme-red-' + id)) {
    bildir('Grubun kayak merkezi haritası indiriliyor…', 3000);
    try { await merkezIndir(id); bildir('Harita indirildi ✓ İnternetsiz de açılır.'); } catch (e) { bildir(e.message, 4000); return; }
  }
}

// ---------------- uydu görünümü ----------------
const UYDU_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
let uyduAcik = !!ls.al('kayak-uydu');
function uyduAyarla(acik) {
  uyduAcik = acik; ls.koy('kayak-uydu', acik);
  const d = $('#uydu-dugme'); if (d) { d.classList.toggle('acik', acik); d.setAttribute('aria-label', acik ? 'Harita görünümü' : 'Uydu görünümü'); }
  if (!haritaHazir) return;
  for (const l of harita.getStyle().layers) {
    if (l.id === 'uydu') harita.setLayoutProperty(l.id, 'visibility', acik ? 'visible' : 'none');
    else if (l.id === 'genel' || l.id === 'genelAd' || l.id.startsWith('m-')) harita.setLayoutProperty(l.id, 'visibility', acik ? 'none' : 'visible');
  }
  if (acik && !navigator.onLine && !uyduIndirildi()) bildir('İnternet yok: uydu için önce çevrimdışı uydu haritasını indir (Menü → Uydu indir).', 4500);
}
const uyduKayit = () => ls.al('kayak-uydu-indirilen') || null;   // { id, karo, mb, tarih }
const uyduIndirildi = () => { const k = uyduKayit(); return !!(k && k.id === (grupMerkezi() || 'harita')); };
function uyduKarolari(b, zMin, zMax) {
  const x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
  const y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
  const l = [];
  for (let z = zMin; z <= zMax; z++) for (let i = x(b[0], z); i <= x(b[2], z); i++) for (let j = y(b[3], z); j <= y(b[1], z); j++) l.push(UYDU_URL.replace('{z}', z).replace('{y}', j).replace('{x}', i));
  return l;
}
async function uyduIndirSor() {
  const id = grupMerkezi() || 'harita', m = merkezBul(id);
  let b = m ? m.bbox : null;
  if (!b && harita) { const s = harita.getBounds(); b = [s.getWest(), s.getSouth(), s.getEast(), s.getNorth()]; }
  if (!b) { bildir('Önce haritayı aç.'); return; }
  const k = uyduKayit();
  if (k && k.id === id) {
    const c = await secimSor('Uydu haritası indirili (' + k.mb + ' MB). İnternetsiz de uydu görünümü açılır.', [{ ad: 'Yeniden indir', deger: 'indir' }, { ad: 'Sil (' + k.mb + ' MB yer açar)', deger: 'sil', tehlike: true }]);
    if (c === 'sil') { await caches.delete('kayak-uydu'); ls.sil('kayak-uydu-indirilen'); bildir('Uydu haritası silindi'); return; }
    if (c !== 'indir') return;
  }
  let zMax = 17, karolar = uyduKarolari(b, 12, zMax);
  while (karolar.length > 2500 && zMax > 14) karolar = uyduKarolari(b, 12, --zMax);
  if (karolar.length > 4000) { bildir('Bölge çok geniş. Haritayı kayak merkezine yakınlaştırıp tekrar dene.', 4500); return; }
  const mb = Math.max(1, Math.round(karolar.length * 22 / 1024));
  const ad = m ? m.ad : 'görünen bölge';
  const c = await secimSor(`Çevrimdışı uydu haritası · ${ad}\n~${mb} MB indirilecek (${karolar.length} parça). Dağda internet yokken de uydu görünümü açılır. Wi‑Fi'de indirmen önerilir.`, [{ ad: 'İndir (~' + mb + ' MB)', deger: 'indir' }]);
  if (c !== 'indir') return;
  if (!navigator.onLine) { bildir('İnternet yok.'); return; }
  const depo = await caches.open('kayak-uydu');
  let bitti = 0, hata = 0, boyut = 0, i = 0;
  const is = async () => {
    while (i < karolar.length) {
      const u = karolar[i++];
      try {
        if (!(await depo.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (!r.ok) throw 0; const bl = await r.clone().blob(); boyut += bl.size; await depo.put(u, r); }
      } catch { hata++; }
      if (++bitti % 50 === 0) bildir('Uydu indiriliyor… %' + Math.round(bitti / karolar.length * 100), 4000);
    }
  };
  await Promise.all(Array.from({ length: 6 }, is));
  const gercek = Math.max(1, Math.round(boyut / 1048576)) || mb;
  ls.koy('kayak-uydu-indirilen', { id, karo: karolar.length, mb: gercek, tarih: Date.now() });
  bildir(hata ? `Uydu indirildi (${hata} parça eksik, tekrar indirebilirsin)` : 'Uydu haritası indirildi ✓ İnternetsiz de açılır.', 4500);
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
      canliiz: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      kuyruk: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      // İndirilmemiş yerler: internetten koyu dünya haritası. İndirilen merkezlerin offline vektör haritası üstte.
      genel: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap' },
      genelAd: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 },
      uydu: { type: 'raster', tiles: [UYDU_URL], tileSize: 256, maxzoom: 18, attribution: 'Uydu: Esri, Maxar, Earthstar Geographics' },
    },
    layers: [{ id: 'zemin', type: 'background', paint: { 'background-color': '#141a3a' } }, { id: 'genel', type: 'raster', source: 'genel', layout: { visibility: uyduAcik ? 'none' : 'visible' } }, { id: 'genelAd', type: 'raster', source: 'genelAd', layout: { visibility: uyduAcik ? 'none' : 'visible' } }, { id: 'uydu', type: 'raster', source: 'uydu', layout: { visibility: uyduAcik ? 'visible' : 'none' }, paint: { 'raster-brightness-max': 0.9 } }],
  };
  const zorluk = ['match', ['get', 'piste:difficulty'], 'novice', '#36d39a', 'easy', '#4fc3ff', 'intermediate', '#ff6b81', 'advanced', '#e8ecff', 'expert', '#ffbf5e', 'freeride', '#ffbf5e', '#4fc3ff'];
  stil.layers.push(
    { id: 'pist-alan', type: 'fill', source: 'pist', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': zorluk, 'fill-opacity': 0.12 } },
    { id: 'pist', type: 'line', source: 'pist', filter: ['all', ['has', 'piste:type'], ['==', ['geometry-type'], 'LineString']], paint: { 'line-color': zorluk, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 16, 4], 'line-opacity': 0.9 } },
    { id: 'lift', type: 'line', source: 'pist', filter: ['has', 'aerialway'], paint: { 'line-color': '#ffffff', 'line-width': 1.6, 'line-dasharray': [3, 2] } },
    { id: 'pist-ad', type: 'symbol', source: 'pist', minzoom: 13.5, layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'piste:name'], ['get', 'name'], ''], 'text-font': ['Noto Sans Medium'], 'text-size': 11 }, paint: { 'text-color': '#e8ecff', 'text-halo-color': '#0f1430', 'text-halo-width': 1.5 } },
    { id: 'kuyruk', type: 'symbol', source: 'kuyruk', minzoom: 12, layout: { 'text-field': ['get', 'metin'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-anchor': 'top', 'text-offset': [0, 0.6], 'text-allow-overlap': true }, paint: { 'text-color': ['get', 'renk'], 'text-halo-color': '#0f1430', 'text-halo-width': 2 } },
    { id: 'canliiz', type: 'line', source: 'canliiz', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 6], 'line-opacity': 0.95 } },
    { id: 'gun', type: 'line', source: 'gun', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 5], 'line-opacity': ['get', 'opak'] } },
    { id: 'iz', type: 'line', source: 'iz', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['get', 'kesik']]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': 4, 'line-opacity': 0.85 } },
    { id: 'iz-kesik', type: 'line', source: 'iz', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['get', 'kesik']], layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'renk'], 'line-width': 3, 'line-opacity': 0.8, 'line-dasharray': [2, 2] } },
    { id: 'iz-nokta', type: 'circle', source: 'iz', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 3, 'circle-color': ['get', 'renk'], 'circle-stroke-color': '#0f1430', 'circle-stroke-width': 1 } },
  );
  const ilk = merkezBul(grupMerkezi() || [...indirilen][0]);
  harita = new maplibregl.Map({ container: 'harita', style: stil, ...(ilk ? { bounds: [[ilk.bbox[0], ilk.bbox[1]], [ilk.bbox[2], ilk.bbox[3]]] } : { center: [35.2, 39.1], zoom: 4.6 }), fitBoundsOptions: { padding: { top: 90, bottom: 110, left: 20, right: 20 } }, minZoom: 4, maxZoom: 18, maxPitch: 75, attributionControl: { compact: true }, pitchWithRotate: false });
  harita.on('rotate', () => { const p = $('#pusula svg'); if (p) p.style.transform = `rotate(${-harita.getBearing()}deg)`; });
  harita.touchZoomRotate.disableRotation();
  harita.on('load', async () => {
    haritaHazir = true; ciz();
    if (!merkezler.length) await merkezListesi(); else merkezListesi();
    document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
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
  if (!kimlik) { $('#grup-baslik').textContent = 'Gruba katıl'; $('#kac-kisi').textContent = 'Davet kodun varsa dokun'; return; }
  if (!benBilgi) benYenile(); else uygulamayaKimlik();
  yenile(); clearInterval(yenileZaman); yenileZaman = setInterval(yenile, 15000);
  webKonumBaslat(); telsizBaglan();
  const m = /#olay=([0-9a-f]+)/.exec(location.hash); if (m) setTimeout(() => olayaGit(m[1]), 1200);
  if (location.hash === '#sohbet') sohbetAc();
  rozetGuncelle();
}

async function yenile() {
  if (document.hidden || !kimlik || $('#harita-ekran').classList.contains('gizli')) return;
  try {
    const v = await api(haritaYolu());
    silinenleriUygula(v.silinen); mesajlariBirlestir(v.mesajlar || []); veri = v; ciz(); ilkGorunum();
  }
  catch (e) {
    if (e.durum === 401) { await benYenile(); return; }
    if (e.durum === 403) { await benYenile(); yonlendir(); return; }
    if (e.ag) $('#kac-kisi').textContent = '· çevrimdışı';
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { yenile(); webKonumBaslat(); } else webKonumDurdur(); });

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
        const iz = (k.iz || []).filter((p) => (veri.simdi || simdi) - p[2] < 900000).map((p) => ({ lat: p[0], lon: p[1], t: p[2] }));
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
  if (!gmYapildi && haritaHazir && grupMerkezi()) grupMerkeziHazirla();
  if (haritaHazir) try { harita.getSource('kuyruk').setData({ type: 'FeatureCollection', features: liftKuyrugu() }); } catch { }
  const simdi = Date.now();
  const gorunen = veri.kisiler.filter((k) => k.son);
  const aktif = gorunen.filter((k) => (simdi - k.son.tst) / 1000 < ESKI_SN).length;
  $('#grup-baslik').textContent = (veri.grup && veri.grup.ad) || 'Kayak';
  $('#kac-kisi').textContent = aktif + '/' + veri.kisiler.length + ' kişi aktif';
  const ben = veri.kisiler.find((k) => k.id === veri.ben);
  if (ben) { gizliUygula(!!ben.gizli); benTakip = ben.gizli ? 'gizli' : (ben.takip || 'guvenli'); }
  takipCiz();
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
    // Bir aralık, bittiği nokta Güvenli (seyrek) modda geldiyse kesikli çizilir.
    let parca = null;
    for (let i = 1; i < k.iz.length; i++) {
      const kesik = k.iz[i][3] === 1;
      if (!parca || parca.kesik !== kesik) { if (parca) ozellik.push(parca.f); parca = { kesik, f: { type: 'Feature', properties: { renk: k.renk, kesik }, geometry: { type: 'LineString', coordinates: [c[i - 1]] } } }; }
      parca.f.geometry.coordinates.push(c[i]);
    }
    if (parca) ozellik.push(parca.f);
    for (const p of c) ozellik.push({ type: 'Feature', properties: { renk: k.renk }, geometry: { type: 'Point', coordinates: p } });
  }
  if (haritaHazir) harita.getSource('iz').setData({ type: 'FeatureCollection', features: ozellik });
  olaylariCiz();
}

const calinanAcil = new Set(ls.al('kayak-calinan-acil') || []);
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
    if (o.tur === 'acil' && o.kimden !== veri.ben && Date.now() - o.zaman < 300000 && !calinanAcil.has(o.id)) { calinanAcil.add(o.id); ls.koy('kayak-calinan-acil', [...calinanAcil].slice(-30)); if (!UYGULAMA) sirenCal(15); }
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

function sayfaAc(html) { const s = $('#sayfa'); s.classList.remove('kucuk'); s.innerHTML = '<div class="tutamac"></div>' + html; s.classList.remove('gizli'); }

function kisiSayfa(id) {
  const k = veri.kisiler.find((x) => x.id === id); if (!k) return;
  const s = k.son, bilgi = [];
  if (s) {
    bilgi.push(once(s.tst));
    if (benimKonum && k.id !== veri.ben) bilgi.push(mYaz(mesafe(benimKonum, s)) + ' uzakta');
    if (s.vel != null && (Date.now() - s.tst) < 120000) bilgi.push(s.vel + ' km/sa');
    if (s.batt != null) bilgi.push('🔋 %' + s.batt);
    if (s.kaynak === 'web') bilgi.push('sayfadan');
    if (k.takip && TAKIP[k.takip]) bilgi.push(TAKIP[k.takip].ad);
  }
  sayfaAc(`<div class="satir"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.id === veri.ben ? k.ad + ' (sen)' : k.ad)}</b><small>${esc(bilgi.join(' · ') || 'konum yok')}</small></div></div>
    <button class="dugme ana" data-iz>${izlenen === k.id ? 'Geçmişi gizle' : 'Son ' + (k.izDk || 15) + ' dk geçmişi göster'}</button>
    <div class="iz-sure"><span>İz süresi</span>${[['oto', 'Oto'], ['15', '15'], ['30', '30'], ['60', '60 dk']].map(([d, a]) => `<button data-izdk="${d}" class="${izSecim === d ? 'secili' : ''}">${a}</button>`).join('')}</div>
    <small class="iz-not">Oto: Güvenli'de 60 dk, Kayıt'ta 15 dk. Kesikli çizgi Güvenli moddaki seyrek noktalar.</small>
    ${s ? '<button class="dugme" data-git>Haritada göster</button>' : ''}
    <button class="dugme" data-gun>📊 Gün özeti</button>`);
  $('#sayfa [data-gun]').onclick = () => gunSayfa(k.id);
  document.querySelectorAll('#sayfa [data-izdk]').forEach((b) => b.onclick = async () => {
    izSecim = b.dataset.izdk; ls.koy('kayak-iz-dk', izSecim);
    if (izlenen !== k.id && !tumIzler) izlenen = k.id;
    await yenile(); kisiSayfa(id);
  });
  $('#sayfa [data-iz]').onclick = async () => {
    izlenen = izlenen === k.id ? null : k.id; ciz(); kisiSayfa(id);
    if (izlenen) await yenile();   // tam izi sunucudan al
    const t = veri && veri.kisiler.find((x) => x.id === k.id);
    if (izlenen === k.id && t && t.iz && t.iz.length > 1) {
      const b = new maplibregl.LngLatBounds(); t.iz.forEach((p) => b.extend([p[1], p[0]])); harita.fitBounds(b, { padding: 80, maxZoom: 16.5 });
    }
  };
  const g = $('#sayfa [data-git]'); if (g) g.onclick = () => harita.flyTo({ center: [s.lon, s.lat], zoom: Math.max(harita.getZoom(), 15.5) });
}

$('#kisiler-ac').onclick = () => {
  if (!veri) return;
  const sirali = [...veri.kisiler].sort((a, b) => (b.son ? b.son.tst : 0) - (a.son ? a.son.tst : 0));
  sayfaAc(`<div style="display:flex;align-items:center"><b style="flex:1">Kişiler (${veri.kisiler.length})</b><button class="dugme" data-tum>${tumIzler ? 'İzleri gizle' : 'Herkesin izi'}</button></div>` +
    sirali.map((k) => `<div class="satir" data-id="${k.id}" style="cursor:pointer"><div class="renk" style="background:${k.renk}">${esc(k.tid)}</div><div class="ic"><b>${esc(k.id === veri.ben ? k.ad + ' (sen)' : k.ad)}</b><small>${k.son ? once(k.son.tst) + (benimKonum && k.id !== veri.ben ? ' · ' + mYaz(mesafe(benimKonum, k.son)) : '') : 'henüz konum yok'}</small></div></div>`).join(''));
  $('#sayfa [data-tum]').onclick = async () => { tumIzler = !tumIzler; ciz(); $('#kisiler-ac').click(); if (tumIzler) await yenile(); };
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
  else if (!kimlik && 'geolocation' in navigator) navigator.geolocation.getCurrentPosition((k) => harita.flyTo({ center: [k.coords.longitude, k.coords.latitude], zoom: 14 }), () => bildir('Konum izni verilmedi.'), { enableHighAccuracy: true, timeout: 15000 });
  else bildir('Konumun henüz gelmedi.');
};

// ---- takip modu: kayıt / güvenli takip / gizli ----
const IK = {
  kayit: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  guvenli: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  gizli: '<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.4 5.4A9.5 9.5 0 0 1 12 5c4 0 7.3 2.3 10 7-.8 1.4-1.6 2.5-2.5 3.5m-2.1 1.9A9 9 0 0 1 12 19c-4 0-7.3-2.3-10-7 1.4-2.4 2.9-4.2 4.6-5.3"/>',
  mik: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  grafik: '<path d="M4 20V11M10 20V5M16 20v-6M2 20h20"/>',
  kupa: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  dag: '<path d="M3 20l6-10 4 6 3-4 5 8z"/><circle cx="16.5" cy="6" r="1.6"/>',
  pin: '<circle cx="12" cy="11" r="3"/><path d="M17.7 16.7 13.4 21a2 2 0 0 1-2.8 0l-4.3-4.3a8 8 0 1 1 11.4 0z"/>',
  davet: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M19 8v6M16 11h6"/>',
  zil: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  ayar: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  katman: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  uyari: '<path d="M10.3 3.9 2 18a2 2 0 0 0 1.7 3h16.6A2 2 0 0 0 22 18L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  hoparlor: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  sessiz: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/>',
  cikis: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  telefon: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 8v6M9 11l3 3 3-3"/>',
  arti: '<path d="M12 5v14M5 12h14"/>',
  anahtar: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l2 2M15 8l2 2"/>',
};
const ik = (ad) => '<svg viewBox="0 0 24 24">' + IK[ad] + '</svg>';
const TAKIP = {
  kayit: { ad: 'Kayıt', kisa: 'Kayıt', renk: '#ff6b81', metin: 'Kayarken aç. Sık konum alır; hız, iniş, lift ve gün özeti çıkar.', pil: 'Pil: yüksek' },
  guvenli: { ad: 'Güvenli takip', kisa: 'Güvenli', renk: '#36d39a', metin: 'Seyrek konum; grup seni her an bulabilir. Gün boyu açık kalabilir.', pil: 'Pil: düşük' },
  gizli: { ad: 'Gizli', kisa: 'Gizli', renk: '#9aa3d6', metin: 'Konum kapalı, kimse seni görmez. Pil harcamaz.', pil: 'Pil: yok' },
};
let benTakip = (benBilgi && benBilgi.takip) || ls.al('kayak-takip') || 'guvenli';
function takipCiz() {
  const t = TAKIP[benTakip] || TAKIP.guvenli, d = $('#takip-dugme');
  d.innerHTML = `${ik(benTakip)}<span class="nokta-mod" style="background:${t.renk}"></span>${t.kisa}`;
  d.style.color = benTakip === 'gizli' ? 'var(--soluk)' : t.renk;
}
async function takipSec(mod) {
  const eski = benTakip; benTakip = mod; ls.koy('kayak-takip', mod); takipCiz();
  try {
    await api('/takip', { method: 'POST', govde: { mod } });
    if (UYGULAMA) yerel({ tur: 'takip', mod });
    benGizli = null; gizliUygula(mod === 'gizli'); webKonumDurdur(); webKonumBaslat();
    bildir({ kayit: 'Kayıt açık: kayarken sık konum alınıyor.', guvenli: 'Güvenli takip: seyrek konum, pil dostu.', gizli: 'Gizlendin: GPS kapalı, kimse seni görmüyor.' }[mod], 3200);
    if (mod === 'kayit' && eski !== 'kayit') oturumBaslat();
    else if (mod !== 'kayit' && oturumAl()) oturumTemizle();
    yenile();
  } catch (e) { benTakip = eski; takipCiz(); bildir(e.message, 3500); }
}
$('#takip-dugme').onclick = () => {
  sayfaAc(`<b style="font-size:18px">Konum takibi</b><p class="alt" style="margin:4px 0 0">Grubun seni nasıl göreceğini seç.</p>
    ${Object.entries(TAKIP).map(([k, t]) => `<button class="secenek${k === benTakip ? ' secili' : ''}" data-mod="${k}" style="--r:${t.renk}"><span class="ik">${ik(k)}</span><span class="ic"><b>${t.ad}</b><small>${t.metin}</small><span class="pil" style="color:${t.renk}">${t.pil}</span></span><span class="tik"></span></button>`).join('')}
    ${!UYGULAMA ? `<p class="alt" style="margin-top:14px">Telefon cebindeyken de çalışması için ${IOS ? '<a href="/Aksi/kayak-yukle/" style="color:var(--mavi)">Snowbud uygulamasını</a> kullan.' : 'Menü → Arka planda konum.'}</p>` : ''}`);
  document.querySelectorAll('#sayfa [data-mod]').forEach((b) => b.onclick = () => { $('#sayfa').classList.add('gizli'); if (b.dataset.mod !== benTakip) takipSec(b.dataset.mod); });
};
takipCiz();

function bulusmaBaslat() {
  bulusmaSec = !bulusmaSec;
  const s = $('#serit');
  if (bulusmaSec) { s.className = 'serit bilgi'; s.innerHTML = '<div class="metin">📍 Haritada buluşma noktasına dokun</div><button data-vazgec>Vazgeç</button>'; s.querySelector('[data-vazgec]').onclick = bulusmaBaslat; }
  else olaylariCiz();
}
function bulusmaNoktasi(ll) {
  bulusmaSec = false;
  sayfaAc(`<b>📍 Buluşma noktası</b><label class="etiket">Not (isteğe bağlı)</label><input type="text" id="bulusma-not" maxlength="80" placeholder="Örn. lift altında, 15 dk sonra">
    <button class="dugme ana" data-gonder>Herkese gönder</button><button class="dugme" data-vazgec>Vazgeç</button>`);
  $('#sayfa [data-vazgec]').onclick = () => { $('#sayfa').classList.add('gizli'); olaylariCiz(); };
  $('#sayfa [data-gonder]').onclick = async () => {
    try { await api('/olay', { method: 'POST', govde: { tur: 'bulusma', lat: ll.lat, lon: ll.lng, not: $('#bulusma-not').value } }); bildir('Buluşma noktası gönderildi ✓'); $('#sayfa').classList.add('gizli'); yenile(); }
    catch (e) { bildir(e.message); }
  };
}

// ---------------- sohbet ----------------
let mesajlar = (ls.al('kayak-mesajlar-' + (kimlik && kimlik.id)) || []).filter((x) => Date.now() - x.zaman < 24 * 3600000);
let mesajKonum = false, sohbetZaman = null;
const HAZIR = ['Liftteyim 🚡', 'Kafeye geçiyoruz ☕', '5 dk 🕔', 'Neredesiniz?', 'Bekliyorum 👋', 'Aşağıdayım ⬇️', 'Tamam 👍'];
const sonMesajZamani = () => mesajlar.length ? mesajlar[mesajlar.length - 1].zaman : 0;
function silinenleriUygula(ids) {
  if (!ids || !ids.length) return;
  const s = new Set(ids), once_ = mesajlar.length;
  mesajlar = mesajlar.filter((x) => !s.has(x.id));
  if (mesajlar.length !== once_) { ls.koy('kayak-mesajlar-' + (kimlik && kimlik.id), mesajlar); if (!$('#sohbet').classList.contains('gizli')) mesajlariCiz(); rozetGuncelle(); }
}
// Uygulama açıkken başkasından mesaj gelince kısa "tink" + hafif titreşim (bas-konuş sessizdeyse çalmaz).
let tinkBaglam = null, sonTink = 0;
function mesajTink() {
  if (document.hidden || telsizSessiz() || Date.now() - sonTink < 1500) return;
  sonTink = Date.now();
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ac = tinkBaglam || (tinkBaglam = new C()); if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime;
    [[1318.5, 0], [1760, 0.09]].forEach(([f, d]) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
      o.connect(g); g.connect(ac.destination); o.start(t + d); o.stop(t + d + 0.27);
    });
  } catch { }
  if (navigator.vibrate) navigator.vibrate(40);
}
function mesajlariBirlestir(yeni) {
  if (!yeni.length) { rozetGuncelle(); return; }
  const var_ = new Set(mesajlar.map((x) => x.id));
  let tazeGelen = false;
  for (const x of yeni) if (!var_.has(x.id)) { mesajlar.push(x); if (x.kimden !== (kimlik && kimlik.id) && Date.now() - x.zaman < 120000) tazeGelen = true; }
  if (tazeGelen && var_.size) mesajTink();
  mesajlar.sort((a, b) => a.zaman - b.zaman); mesajlar = mesajlar.slice(-200);
  ls.koy('kayak-mesajlar-' + (kimlik && kimlik.id), mesajlar);
  if (!$('#sohbet').classList.contains('gizli')) { mesajlariCiz(); okundu(); }
  rozetGuncelle();
}
const okundu = () => ls.koy('kayak-okunan-' + (kimlik && kimlik.id), sonMesajZamani());
function rozetGuncelle() {
  const son = ls.al('kayak-okunan-' + (kimlik && kimlik.id)) || 0, benId = kimlik && kimlik.id;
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
  // Mesaja basılı tut (ya da kendi yazılı mesajına dokun): sil / kopyala.
  k.querySelectorAll('[data-mid]').forEach((el) => {
    let z = null;
    const ac = () => {
      const x = mesajlar.find((m) => m.id === el.dataset.mid); if (!x) return;
      const benim = kimlik && x.kimden === kimlik.id, yon = yMod() === 'grup' || (yMod() === 'aksi' && !(kimlik && kimlik.grup));
      mesajEylem(x, benim, yon);
    };
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('.konum,[data-ses]')) return; clearTimeout(z); el.classList.add('basili'); z = setTimeout(() => { z = 'acildi'; el.classList.remove('basili'); if (navigator.vibrate) navigator.vibrate(20); ac(); }, 450); });
    const birak = () => { if (z && z !== 'acildi') clearTimeout(z); el.classList.remove('basili'); };
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => el.addEventListener(ev, birak));
    el.addEventListener('pointermove', (e) => { if (Math.abs(e.movementY) > 4) birak(); });
    el.addEventListener('click', (e) => { if (z === 'acildi') { z = null; return; } if (e.target.closest('.konum,[data-ses]')) return; if (el.classList.contains('benim')) ac(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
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
    try { const v = await api(haritaYolu()); veri = v; silinenleriUygula(v.silinen); mesajlariBirlestir(v.mesajlar || []); } catch { }
  }, 5000);
}
function sohbetKapat() {
  $('#sohbet').classList.add('gizli'); clearInterval(sohbetZaman); rozetGuncelle(); ciz();
  if (location.hash === '#sohbet') history.replaceState(null, '', location.pathname);
}
async function mesajEylem(x, benim, yon) {
  const sec = [];
  if (x.metin) sec.push({ ad: 'Kopyala', deger: 'kopyala' });
  if (benim || yon) sec.push({ ad: benim ? 'Herkesten sil' : x.ad + ' mesajını sil', deger: 'sil', tehlike: true });
  if (!sec.length) return;
  const c = await secimSor(x.ses ? 'Sesli mesaj' : x.metin.slice(0, 60), sec);
  if (c === 'kopyala') { try { await navigator.clipboard.writeText(x.metin); bildir('Kopyalandı'); } catch { } }
  if (c === 'sil') mesajSil(x, benim);
}
async function mesajSil(x, benim) {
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

// ---- bas-konuş (ana ekran): harita açıkken grubun telsiz kanalına bağlı kalınır.
// Basılı tutup konuşunca ses açık olanlarda hemen çalar ve sohbete de sesli mesaj olarak düşer.
const telsiz = { ws: null, kuyruk: [], caliyor: false, baslik: null, deneme: 0, ping: null, ses: null, kilitAcik: false };
const telsizSessiz = () => !!ls.al('kayak-telsiz-sessiz');
// Bas-konuş kişileri: boşsa herkes. Ses yalnız seçtiklerine gider; seni seçmeyen (ya da herkese açık olmayan) kişiyi duymazsın.
const telsizListe = () => {
  const l = (kimlik && ls.al('kayak-telsiz-liste-' + kimlik.id)) || [];
  // Gruptan çıkanlar listeden düşer (harita verisi geldiyse).
  return veri && veri.kisiler ? l.filter((id) => veri.kisiler.some((k) => k.id === id)) : l;
};
function telsizListeKoy(l) {
  if (!kimlik) return;
  ls.koy('kayak-telsiz-liste-' + kimlik.id, l);
  try { telsiz.ws && telsiz.ws.readyState === 1 && telsiz.ws.send(JSON.stringify({ tur: 'liste', kimler: l })); } catch { }
}
function telsizKisiSayfa() {
  if (!kimlik) return;
  const sec = new Set(telsizListe());
  const kisiler = ((veri && veri.kisiler) || []).filter((k) => k.id !== kimlik.id).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  const ciz2 = () => {
    sayfaAc(`<div style="display:flex;align-items:center;gap:8px"><b style="flex:1">Bas-konuş kişileri</b><button class="dugme ana" data-tamam>Tamam</button></div>
      <p class="alt" style="margin:6px 0 10px">Konuşacağın kişileri seç. Sesin yalnız onlara gider, sen de yalnız onları duyarsın. Onların da seni seçmesi (ya da “Herkes” açık olması) gerekir.</p>
      <div class="satir" data-herkes style="cursor:pointer"><div class="ic"><b>Herkes</b><small>Gruptaki herkesle konuş</small></div><span class="anahtar${sec.size ? '' : ' acik'}"></span></div>
      ${kisiler.map((k) => {
        // Karşı taraf: seni seçti / herkese açık / başkalarını seçti (seni duymaz).
        const o = !k.tl ? '<small style="color:var(--acik-mavi,#4fc3ff)">herkese açık</small>' : k.tl.includes(kimlik.id) ? '<small style="color:var(--iyi)">✓ seni seçti</small>' : '<small style="color:var(--tehlike)">başkalarını seçti · birbirinizi duymazsınız</small>';
        return `<div class="satir" data-kisi="${k.id}" style="cursor:pointer"><div class="renk" style="background:${k.renk}"></div><div class="ic"><b>${esc(k.ad)}</b>${o}</div><span class="anahtar${sec.has(k.id) ? ' acik' : ''}"></span></div>`;
      }).join('')}`);
    const s = $('#sayfa');
    s.querySelector('[data-tamam]').onclick = () => { telsizListeKoy([...sec]); bildir(sec.size ? 'Bas-konuş: ' + sec.size + ' kişi' : 'Bas-konuş: herkes', 2500); s.classList.add('gizli'); };
    s.querySelector('[data-herkes]').onclick = () => { sec.clear(); ciz2(); };
    s.querySelectorAll('[data-kisi]').forEach((e) => e.onclick = () => { sec.has(e.dataset.kisi) ? sec.delete(e.dataset.kisi) : sec.add(e.dataset.kisi); ciz2(); });
  };
  ciz2();
}
function konusanGoster(html, renk) {
  const k = $('#konusan');
  if (!html) { k.classList.add('gizli'); $('#bas-konus').classList.remove('dinle'); return; }
  k.innerHTML = html; k.classList.remove('gizli');
  if (renk) { $('#bas-konus').style.setProperty('--konusan-renk', renk); $('#bas-konus').classList.add('dinle'); }
}
const dalga = '<span class="dalga"><b></b><b></b><b></b><b></b></span>';
function telsizBaglan() {
  if (!kimlik || document.hidden || $('#harita-ekran').classList.contains('gizli') || (telsiz.ws && telsiz.ws.readyState <= 1)) return;
  const ws = new WebSocket(TABAN().replace(/^http/, 'ws') + '/telsiz?k=' + encodeURIComponent(kimlik.id + ':' + kimlik.anahtar) + '&liste=' + encodeURIComponent(telsizListe().join(',')));
  ws.binaryType = 'arraybuffer'; telsiz.ws = ws;
  ws.onopen = () => { telsiz.deneme = 0; clearInterval(telsiz.ping); telsiz.ping = setInterval(() => { try { ws.send('{"tur":"ping"}'); } catch { } }, 25000); };
  ws.onclose = () => { clearInterval(telsiz.ping); if (telsiz.ws === ws) telsiz.ws = null; if (!document.hidden) setTimeout(telsizBaglan, Math.min(20000, 1000 * 2 ** telsiz.deneme++)); };
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') { if (telsiz.baslik) { telsizKuyruga(telsiz.baslik, e.data); telsiz.baslik = null; } return; }
    let g; try { g = JSON.parse(e.data); } catch { return; }
    if (g.tur === 'basladi' && !telsiz.caliyor) konusanGoster(`<i style="background:${g.renk}"></i>${esc(g.ad)} konuşuyor ${dalga}`, g.renk);
    else if (g.tur === 'birakti' && !telsiz.caliyor) konusanGoster(null);
    else if (g.tur === 'ses') telsiz.baslik = g;
  };
}
function telsizKuyruga(b, veri) {
  if (telsizSessiz()) { konusanGoster(null); return; }
  telsiz.kuyruk.push({ b, url: URL.createObjectURL(new Blob([veri], { type: b.mime.split(';')[0] })) });
  if (!telsiz.caliyor) telsizCal();
}
function telsizCal() {
  const x = telsiz.kuyruk.shift();
  if (!x) { telsiz.caliyor = false; konusanGoster(null); return; }
  telsiz.caliyor = true;
  konusanGoster(`<i style="background:${x.b.renk}"></i>${esc(x.b.ad)} ${dalga}`, x.b.renk);
  const a = telsiz.ses || (telsiz.ses = new Audio());
  a.onended = a.onerror = () => { URL.revokeObjectURL(x.url); telsizCal(); };
  a.src = x.url;
  a.play().catch(() => { telsiz.caliyor = false; telsiz.kuyruk.unshift(x); konusanGoster(`<i style="background:${x.b.renk}"></i>${esc(x.b.ad)} · dinlemek için dokun`, x.b.renk); $('#konusan').onclick = () => { $('#konusan').onclick = null; telsizCal(); }; });
}
// iOS: ilk dokunuşta ses çalarını aç (sonraki gelen sesler kendiliğinden çalabilsin).
document.addEventListener('pointerdown', () => {
  if (telsiz.kilitAcik) return; telsiz.kilitAcik = true;
  try { const C = window.AudioContext || window.webkitAudioContext; if (C && !tinkBaglam) { tinkBaglam = new C(); tinkBaglam.resume(); } } catch { }
  const a = telsiz.ses || (telsiz.ses = new Audio());
  a.src = 'data:audio/mp4;base64,AAAAHGZ0eXBNNEEgAAACAE00QSBpc29taXNvMgAAAAhmcmVlAAAAAG1kYXQ='; a.play().catch(() => { });
}, { capture: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) { try { telsiz.ws && telsiz.ws.close(); } catch { } } else telsizBaglan(); });
(() => {
  const d = $('#bas-konus');
  let kayitci = null, akis = null, parcalar = [], t0 = 0, basili = false, zaman = null;
  const TURLER = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
  const yaz = (m) => { try { if (telsiz.ws && telsiz.ws.readyState === 1) telsiz.ws.send(m); } catch { } };
  const bitir = () => { clearInterval(zaman); d.classList.remove('kayit'); konusanGoster(null); if (akis) akis.getTracks().forEach((t) => t.stop()); akis = null; };
  d.addEventListener('pointerdown', async (e) => {
    e.preventDefault(); basili = true;
    try { d.setPointerCapture(e.pointerId); } catch { }
    if (!navigator.mediaDevices || !window.MediaRecorder) { bildir('Bu telefonda ses kaydı desteklenmiyor', 4000); return; }
    try { akis = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { bildir('Mikrofon izni gerekli', 4000); return; }
    if (!basili) { bitir(); bildir('İzin verildi. Şimdi basılı tutup konuş.', 3000); return; }
    telsizBaglan();
    parcalar = []; const tt = TURLER.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    kayitci = new MediaRecorder(akis, Object.assign({ audioBitsPerSecond: 32000 }, tt ? { mimeType: tt } : {}));
    kayitci.ondataavailable = (ev) => { if (ev.data && ev.data.size) parcalar.push(ev.data); };
    kayitci.onstop = async () => {
      const sure = Date.now() - t0, mime = (kayitci && kayitci.mimeType) || 'audio/mp4'; kayitci = null; bitir();
      yaz('{"tur":"birakti"}');
      if (sure < 700) { bildir('Basılı tutup konuş, bırakınca gider.'); return; }
      const blob = new Blob(parcalar, { type: mime.split(';')[0] });
      yaz(JSON.stringify({ tur: 'ses', mime: blob.type, sure })); yaz(await blob.arrayBuffer());
      try {
        const c = await fetch(TABAN() + '/ses?sure=' + sure, { method: 'POST', headers: { 'Content-Type': blob.type, 'X-Kayak': kimlik.id + ':' + kimlik.anahtar }, body: blob });
        const v = await c.json().catch(() => ({}));
        if (!c.ok) throw new Error(v.hata || 'Hata ' + c.status);
        sesler.set(v.id, URL.createObjectURL(blob)); mesajlariBirlestir([v]); okundu();
        bildir('🎤 Gönderildi', 1500);
      } catch (err) { bildir('Ses gönderilemedi: ' + err.message, 4000); }
    };
    kayitci.start(); t0 = Date.now(); d.classList.add('kayit'); if (navigator.vibrate) navigator.vibrate(40);
    yaz('{"tur":"basladi"}');
    zaman = setInterval(() => {
      const sn = Math.floor((Date.now() - t0) / 1000);
      konusanGoster(`<i style="background:var(--tehlike)"></i>Konuşuyorsun 0:${String(sn).padStart(2, '0')} · bırakınca gider`);
      if (Date.now() - t0 >= 15000) birak();
    }, 200);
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
// Siren: acil basan telefonda (yakındakiler duysun) sürekli, gruptakilerde 15 sn. "Sireni durdur" ile susar.
let sirenSes = null;
function sirenCal(sure) {
  try {
    sirenDur();
    // iOS: dokunuş dışında yeni ses bağlamı açılamaz; ilk dokunuşta açılan ortak bağlam kullanılır.
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ac = tinkBaglam || (tinkBaglam = new C()); if (ac.state === 'suspended') ac.resume();
    const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; g.gain.value = 0.35;
    o.connect(g); o2.connect(g); g.connect(ac.destination);
    const t0 = ac.currentTime, bit = sure ? t0 + sure : t0 + 600;
    for (let t = t0, i = 0; t < bit; t += 0.5, i++) { const f = i % 2 ? 770 : 960; o.frequency.setValueAtTime(f, t); o2.frequency.setValueAtTime(f / 2, t); }
    o.start(); o2.start(); o.stop(bit); o2.stop(bit);
    sirenSes = { o, o2, g };
    if (navigator.vibrate) navigator.vibrate([600, 300, 600, 300, 600, 300, 600]);
    let d = $('#siren-dur');
    if (!d) { d = document.createElement('button'); d.id = 'siren-dur'; d.className = 'dugme tehlike'; d.textContent = '🔇 Sireni durdur'; d.style.cssText = 'position:fixed;left:50%;bottom:calc(110px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;font-size:18px;padding:14px 26px'; d.onclick = sirenDur; document.body.appendChild(d); }
    d.classList.remove('gizli');
    const ses = sirenSes; o.onended = () => { if (sirenSes === ses) sirenDur(); };
  } catch { }
}
function sirenDur() {
  if (sirenSes) { const { o, o2, g } = sirenSes; sirenSes = null; try { g.disconnect(); o.stop(); o2.stop(); } catch { } }
  if (navigator.vibrate) navigator.vibrate(0);
  const d = $('#siren-dur'); if (d) d.classList.add('gizli');
}
async function acilGonder() {
  const ben = veri && veri.kisiler.find((k) => k.id === veri.ben);
  const p = benimKonum || (ben && ben.son);
  if (!p) { bildir('Konumun yok; acil gönderilemedi.', 4000); return; }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  try { await api('/olay', { method: 'POST', govde: { tur: 'acil', lat: p.lat, lon: p.lon } }); bildir('🚨 Acil uyarı herkese gönderildi', 4000); sirenCal(0); yenile(); }
  catch (e) { bildir('Gönderilemedi: ' + e.message, 4000); }
}

// Gizliyken konum hiç okunmaz: web izleme durur, uygulama GPS'i kapatır.
let benGizli = null;
function gizliUygula(g) {
  if (benGizli === g) return;
  benGizli = g;
  if (UYGULAMA) yerel(g ? { tur: 'gizli', gizli: true } : { tur: 'takip', mod: benTakip === 'gizli' ? 'guvenli' : benTakip });
  if (g) webKonumDurdur(); else webKonumBaslat();
}

// Sayfa açıkken web konumu (OwnTracks'e yedek)
function webKonumBaslat() {
  if (!kimlik || izleyici != null || benGizli || !('geolocation' in navigator) || $('#harita-ekran').classList.contains('gizli')) return;
  izleyici = navigator.geolocation.watchPosition((p) => {
    benimKonum = { lat: p.coords.latitude, lon: p.coords.longitude };
    if (!UYGULAMA) canliNokta({ lat: p.coords.latitude, lon: p.coords.longitude, vel: p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed * 3.6 : null, acc: p.coords.accuracy, tst: p.timestamp / 1000 });
    ilkGorunum();
    if (Date.now() - sonWebGonderim > (benTakip === 'kayit' ? 10000 : 60000) && p.coords.accuracy < 150) {
      sonWebGonderim = Date.now();
      api('/konum', { method: 'POST', govde: { lat: benimKonum.lat, lon: benimKonum.lon, acc: p.coords.accuracy, alt: p.coords.altitude, vel: p.coords.speed != null && p.coords.speed >= 0 ? p.coords.speed * 3.6 : null } }).catch(() => { });
    }
  }, () => { }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}
function webKonumDurdur() { if (izleyici != null) { navigator.geolocation.clearWatch(izleyici); izleyici = null; } }

const grupAdi = (g) => (g && (g.grupAd || (g.grup ? g.grup : 'Sarıkamış'))) || 'Kayak';
const karo = (a, ikon, ad, renk, durum) => `<button class="karo" data-a="${a}" style="--r:${renk}"><span class="ik">${ik(ikon)}</span>${ad}${durum ? `<span class="durum">${durum}</span>` : ''}</button>`;
const ayarSatir = (a, ikon, ad, alt, renk, sag) => `<div class="ayar-satir" data-a="${a}" style="--r:${renk}"><span class="ik">${ik(ikon)}</span><div class="ic"><b>${ad}</b>${alt ? `<small>${alt}</small>` : ''}</div>${sag || ''}</div>`;
$('#menu-ac').onclick = () => {
  const yon = !!yMod(), g = veri && veri.grup, kisi = veri ? veri.kisiler.length : 0;
  const ud = uygulamaDurum || {}, sessiz = telsizSessiz();
  sayfaAc(`<div class="grup-kart"><div class="ad">${esc((g && g.ad) || grupAdi(kimlik))}</div>
      <div class="bilgi">${kimlik && kimlik.grup ? `Kod <span class="kod">${esc(kimlik.grup)}</span> · ` : ''}${kisi} kişi${kimlik && kimlik.yonetici ? ' · yöneticisin' : ''}</div>
      <div class="dugmeler"><button data-a="davet">${ik('davet')}Davet et</button><button data-a="gruplar">${ik('katman')}Gruplarım${gruplar.length > 1 ? ' (' + gruplar.length + ')' : ''}</button></div></div>
    <h3>Kayak</h3>
    <div class="karolar">
      ${karo('kayislar', 'kayit', 'Kayışlarım', '#ff6b81', (kayisSayisi || '') + '')}
      ${karo('gun', 'grafik', 'Gün özetim', '#4fc3ff')}
      ${karo('karsilastir', 'kupa', 'Karşılaştır', '#ffbf5e')}
      ${karo('bulusma', 'pin', 'Buluşalım', '#36d39a')}
      ${karo('merkezler', 'dag', 'Kayak merkezleri', '#a78bfa', indirilen.size ? indirilen.size + ' ✓' : '')}
      ${karo('uydu-indir', 'katman', 'Uydu indir', '#4fc3ff', uyduIndirildi() ? '✓' : '')}
      ${karo('telsiz-kisi', 'davet', 'Bas-konuş kişileri', '#4fc3ff', telsizListe().length ? telsizListe().length + ' kişi' : 'Herkes')}
      ${karo('telsiz-ses', sessiz ? 'sessiz' : 'hoparlor', sessiz ? 'Telsiz sessiz' : 'Telsiz sesi açık', sessiz ? '#9aa3d6' : '#4a63ff')}
      ${karo('takip', benTakip, TAKIP[benTakip].ad, TAKIP[benTakip].renk)}
    </div>
    <h3>Ayarlar</h3>
    <div class="kart" style="padding:4px 12px;margin:0">
      ${UYGULAMA && 'dusme' in ud ? ayarSatir('dusme', 'uyari', 'Düşme algılama', 'Sert düşüş + hareketsizlikte sorar; cevap yoksa gruba acil uyarı.', '#ff6b81', `<span class="anahtar${ud.dusme ? ' acik' : ''}"></span>`) : ''}
      ${UYGULAMA ? (ud.konumIzni && ud.konumIzni !== 'her-zaman' ? ayarSatir('izin', 'pin', 'Konum izni: Her Zaman', 'Telefon cebindeyken de görünmen için gerekli.', '#ffbf5e', '<span class="rozet bekliyor">Aç</span>') : '')
        : ayarSatir('arkaplan', 'telefon', 'Arka planda konum', IOS ? 'iPhone: Snowbud uygulamasını kur.' : 'Android: Snowbud uygulamasını kur.', '#4fc3ff')}
      ${!(UYGULAMA && ud.bildirim) ? ayarSatir('bildirim', 'zil', 'Bildirimler', 'Buluşma, acil ve sohbet uyarıları', '#ffbf5e') : ''}
      ${ayarSatir('bildirim-test', 'zil', 'Test bildirimi gönder', 'Bildirim bu telefona geliyor mu dene', '#36d39a')}
      ${kimlik && kimlik.grup ? ayarSatir('cihaz-ekle', 'telefon', 'Başka cihazda aç', 'Uygulamada ya da başka telefonda aynı kişi olarak gir', '#4fc3ff') : ''}
      ${yon ? ayarSatir('yonetim', 'ayar', 'Grup yönetimi', 'Üyeler, onaylar, saatler, paylaşım', '#4a63ff') : ''}
      ${ayarSatir('cik', 'cikis', 'Bu gruptan çık', '', '#ff6b81')}
    </div>
    ${UYGULAMA && 'dusme' in ud && ud.dusme ? '<p class="alt" style="text-align:center;margin:10px 0 0"><a href="#" data-a="dusme-dene" style="color:var(--soluk)">Düşme uyarısını dene</a></p>' : ''}`);
  const s = $('#sayfa'), on = (a, f) => { const e = s.querySelector(`[data-a="${a}"]`); if (e) e.onclick = (ev) => { ev.preventDefault(); f(); }; };
  const kapat = () => s.classList.add('gizli');
  on('davet', () => paylas('katil'));
  on('gruplar', gruplarSayfa);
  on('gun', () => gunSayfa(kimlik.id));
  on('kayislar', () => kayislarSayfa());
  on('karsilastir', karsilastirSayfa);
  on('bulusma', () => { kapat(); bulusmaBaslat(); });
  on('merkezler', merkezSayfa);
  on('uydu-indir', () => { kapat(); uyduIndirSor(); });
  on('telsiz-kisi', () => telsizKisiSayfa());
  on('telsiz-ses', () => { ls.koy('kayak-telsiz-sessiz', !telsizSessiz()); bildir(telsizSessiz() ? 'Gelen telsiz sesleri çalmayacak' : 'Gelen telsiz sesleri çalacak'); $('#menu-ac').click(); });
  on('takip', () => $('#takip-dugme').click());
  on('dusme', () => { uygulamaDurum.dusme = !uygulamaDurum.dusme; yerel({ tur: 'dusme', acik: uygulamaDurum.dusme }); $('#menu-ac').click(); });
  on('dusme-dene', () => { kapat(); yerel({ tur: 'dusmeDene' }); });
  on('izin', () => yerel({ tur: 'ayarlar' }));
  on('arkaplan', arkaplanSayfa);
  on('bildirim', () => bildirimAc(false));
  on('cihaz-ekle', () => { kapat(); cihazEkle(); });
  on('bildirim-test', async () => { try { const c = await api('/bildirim-test', { method: 'POST' }); bildir(c && c.kuyruk ? 'Gönderildi; uygulama yarım dakika içinde gösterecek.' + (c.tani ? ' (Anlık bildirim: ' + c.tani + ')' : '') : 'Gönderildi, birkaç saniye içinde gelmeli.', c && c.tani ? 9000 : 4000); } catch (e) { bildir(e.message, 5000); } });
  on('yonetim', () => { kapat(); location.hash = '#yonetim'; });
  on('cik', grubuBirakSor);
};
$('#grup-ac').onclick = () => { if (kimlik) gruplarSayfa(); else location.hash = '#giris'; };
$('#misafir-katil').onclick = () => { location.hash = '#giris'; };
$('#uydu-dugme').onclick = () => uyduAyarla(!uyduAcik);
setTimeout(() => { if (oturumAl() && benTakip === 'kayit') oturumHapGuncelle(); else if (oturumAl() && benTakip !== 'kayit') ls.sil('kayak-oturum'); }, 0);
uyduAyarla(uyduAcik);

function gruplarSayfa() {
  sayfaAc(`<b style="font-size:18px">Gruplarım</b><p class="alt" style="margin:4px 0 6px">Konumun yalnız açık olan gruba gider.</p>
    ${gruplar.map((g) => `<div class="grup-satir${kimlik && g.id === kimlik.id ? ' aktif' : ''}" data-g="${g.id}"><span class="grup-ikon">${ik('dag')}</span><div class="ic"><b>${esc(grupAdi(g))}</b><small>${esc(g.ad)}${g.yonetici ? ' · yönetici' : ''}${g.grup ? ' · ' + esc(g.grup) : ''}</small></div>${kimlik && g.id === kimlik.id ? '<span class="rozet" style="border-color:var(--vurgu);color:var(--mavi)">Açık</span>' : '<span class="alt">Geç ›</span>'}</div>`).join('')}
    <div class="izgara" style="margin-top:12px"><button class="dugme ana" data-a="katil" style="margin:0">${ik('anahtar')} Koda katıl</button><button class="dugme" data-a="kur" style="margin:0">${ik('arti')} Grup kur</button></div>`);
  document.querySelectorAll('#sayfa [data-g]').forEach((e) => e.onclick = () => { if (!kimlik || e.dataset.g !== kimlik.id) grupGec(e.dataset.g); else $('#sayfa').classList.add('gizli'); });
  const git = (odak) => { $('#sayfa').classList.add('gizli'); location.hash = '#giris'; setTimeout(() => { const el = $(odak); el.scrollIntoView({ block: 'center' }); el.focus(); }, 100); };
  $('#sayfa [data-a=katil]').onclick = () => git('#kod');
  $('#sayfa [data-a=kur]').onclick = () => git('#grup-ad');
}
function arkaplanSayfa() {
  const onayli = benBilgi && benBilgi.durum === 'onayli';
  sayfaAc(`<b style="font-size:18px">Arka planda konum</b>
    <p class="alt" style="margin:4px 0 10px">Sayfa kapalıyken de grubun seni görmesi için:</p>
    ${IOS ? `<a class="dugme ana tam" href="/Aksi/kayak-yukle/">iPhone: Snowbud uygulamasını kur</a><p class="alt">TestFlight ile kurulur. Davet e-postası gelmediyse grup yöneticisine Apple hesabının e-postasını yaz.</p>` : ''}
    ${!IOS ? `<a class="dugme ana tam" href="/Aksi/kayak-yukle/">Android: Snowbud uygulamasını kur</a><p class="alt">Uygulama konumu arka planda kendisi gönderir. Kuramıyorsan OwnTracks ile de olur:</p>
      <a class="dugme tam" target="_blank" rel="noopener" href="https://play.google.com/store/apps/details?id=org.owntracks.android">1. OwnTracks'i indir</a>
      <a class="dugme tam" ${onayli ? `href="${otLinki()}"` : 'disabled'}>2. OwnTracks'i bağla</a><p class="alt">Bağlarken “İçe aktar”a dokun, konum iznini “Her zaman” ver. Takip modunu buradan seçersin, OwnTracks kendisi uyar.</p>` : ''}`);
}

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
  udid: { url: location.origin + '/Aksi/kayak-yukle/udid.html', metin: '📱 iPhone kullananlar: Snowbud uygulaması için telefonunu kaydet (1 dk). Safari ile aç → adını yaz → Cihazımı kaydet → Ayarlar → Profil İndirildi → Yükle.' },
  yukle: { url: location.origin + '/Aksi/kayak-yukle/', metin: '⬇️ Snowbud uygulaması hazır. iPhone: davet e-postasını kabul et, TestFlight\'tan kur. Android: bu sayfayı aç → İndir → kur.' },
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

// ---------------- kayıt oturumu (Kayıt modunda canlı rakamlar: süre, hız, mesafe, dikey iniş, lift) ----------------
const oturumAl = () => { const o = ls.al('kayak-oturum'); return o && kimlik && o.id === kimlik.id ? o : null; };
let oturumZaman = null, oturumVeri = null, oturumYol = 0;
// Canlı rakamlar: telefonun GPS'inden anında (uygulamada window.kayakKonum, web'de watchPosition) — sunucuya sorulmaz.
let canli = { mesafe: 0, maks: 0, hiz: 0, t: 0, son: null, iz: [] };
const canliSifirla = () => { canli = { mesafe: 0, maks: 0, hiz: 0, t: 0, son: null, iz: [] }; canliIzCiz(true); };
function canliNokta(p) {
  const o = oturumAl(); if (!o || !p || p.acc > 60 || p.tst < o.bas) return;
  const s = canli.son;
  if (s) {
    const dt = p.tst - s.tst, d = mesafeM(s, p);
    if (dt <= 0) return;
    const v = d / dt * 3.6;
    if (v < 150 && d > 3) canli.mesafe += d;
    canli.hiz = p.vel != null ? p.vel : (dt < 20 ? v : 0);
  } else canli.hiz = p.vel != null ? p.vel : 0;
  canli.hiz = Math.max(0, Math.min(canli.hiz, 140)); canli.maks = Math.max(canli.maks, canli.hiz);
  canli.son = { lat: p.lat, lon: p.lon, tst: p.tst }; canli.t = Date.now();
  // Kayışa eklenmek üzere telefondaki noktalar (sunucuya henüz gitmemiş son saniyeler ve kısa kayışlar için); 2 sn'de bir, en çok 3000.
  const iz = canli.iz || (canli.iz = []), sonIz = iz[iz.length - 1];
  if (!sonIz || p.tst - sonIz[0] >= 2) { iz.push([Math.round(p.tst), +p.lat.toFixed(6), +p.lon.toFixed(6), p.alt != null ? Math.round(p.alt) : null, p.vel != null ? Math.round(p.vel * 10) / 10 : null]); if (iz.length > 3000) iz.splice(0, iz.length - 3000); }
  if (!$('#oturum').classList.contains('gizli')) oturumCiz();
  canliIzCiz();
}
// Kayıt sürerken rota haritada canlı, hıza göre renkli (en çok saniyede bir çizilir).
let canliCizZaman = 0;
function canliIzCiz(zorla) {
  if (!haritaHazir || !harita.getSource('canliiz')) return;
  if (!zorla && Date.now() - canliCizZaman < 1000) return;
  canliCizZaman = Date.now();
  const n = (oturumAl() && canli.iz) || [], f = [];
  for (let i = 1; i < n.length; i++) {
    const a = n[i - 1], b = n[i], dt = b[0] - a[0]; if (dt <= 0 || dt > 240) continue;
    const v = b[4] != null ? b[4] : mesafeM({ lat: a[1], lon: a[2] }, { lat: b[1], lon: b[2] }) / dt * 3.6; if (v > 150) continue;
    f.push({ type: 'Feature', properties: { renk: hizRengi(v) }, geometry: { type: 'LineString', coordinates: [[a[2], a[1]], [b[2], b[1]]] } });
  }
  harita.getSource('canliiz').setData({ type: 'FeatureCollection', features: f });
}
window.kayakKonum = (p) => canliNokta(p);
const mesafeM = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371000; };
const ikiHane = (n) => String(n).padStart(2, '0');
const gecen = (bas) => { const t = Math.max(0, Math.floor(Date.now() / 1000) - bas); return Math.floor(t / 3600) + ':' + ikiHane(Math.floor(t / 60) % 60) + ':' + ikiHane(t % 60); };
function oturumBaslat() { if (!kimlik) return; ls.koy('kayak-oturum', { id: kimlik.id, bas: Math.floor(Date.now() / 1000) }); oturumVeri = null; oturumYol = 0; canliSifirla(); oturumAc(); }
function oturumTemizle() { ls.sil('kayak-oturum'); oturumVeri = null; oturumYol = 0; canliSifirla(); oturumKapat(); $('#oturum-hap').classList.add('gizli'); }
function oturumKapat() { $('#oturum').classList.add('gizli'); clearInterval(oturumZaman); oturumZaman = null; oturumHapGuncelle(); }
function oturumHapGuncelle() {
  const o = oturumAl(), h = $('#oturum-hap');
  if (!o || !$('#oturum').classList.contains('gizli')) { h.classList.add('gizli'); return; }
  h.classList.remove('gizli'); h.querySelector('b').textContent = gecen(o.bas);
}
setInterval(() => { if (oturumAl() && $('#oturum').classList.contains('gizli')) oturumHapGuncelle(); }, 1000);
async function oturumVeriAl() {
  const o = oturumAl(); if (!o) return;
  try {
    const g = await api('/gun?id=' + encodeURIComponent(o.id) + '&bas=' + o.bas);
    oturumVeri = g.ozet;
    // Sunucudaki noktalardan toplam yol (uygulama arka plandayken geçen kısım da sayılsın).
    let y = 0; const n = g.noktalar || [];
    for (let i = 1; i < n.length; i++) { const dt = n[i][0] - n[i - 1][0], d = mesafeM({ lat: n[i - 1][1], lon: n[i - 1][2] }, { lat: n[i][1], lon: n[i][2] }); if (dt > 0 && d / dt * 3.6 < 150) y += d; }
    oturumYol = y;
  } catch { }
  oturumCiz();
}
function oturumAc() {
  const o = oturumAl(); if (!o) return;
  $('#oturum').classList.remove('gizli'); $('#oturum-hap').classList.add('gizli');
  $('#ot-bas').textContent = 'başlangıç ' + saatYaz(o.bas);
  oturumCiz(); oturumVeriAl();
  clearInterval(oturumZaman);
  let say = 0;
  oturumZaman = setInterval(() => { $('#ot-sure').textContent = gecen(o.bas); if (++say % 20 === 0) oturumVeriAl(); }, 1000);
}
function oturumCiz() {
  const o = oturumAl(); if (!o) return;
  const v = oturumVeri || {};
  const ben = veri && veri.kisiler.find((k) => k.id === veri.ben);
  const hiz = Date.now() - canli.t < 15000 ? Math.round(canli.hiz) : (ben && ben.son && ben.son.vel != null && Date.now() / 1000 - ben.son.tst < 90 ? Math.round(ben.son.vel) : 0);
  const yol = Math.max(oturumYol, canli.mesafe);
  $('#ot-sure').textContent = gecen(o.bas);
  const d = { hiz, mesafe: yol ? kmYaz(yol) : '0 m', dikey: v.dikey != null ? v.dikey : '–', lift: v.lift || 0, inis: v.inis || 0, maks: Math.round(Math.max(v.maks || 0, canli.maks)) };
  $('#ot-hiz').textContent = d.hiz; $('#ot-mesafe').textContent = d.mesafe; $('#ot-dikey').textContent = d.dikey;
  $('#ot-lift').textContent = d.lift; $('#ot-inis').textContent = d.inis; $('#ot-maks').textContent = d.maks;
  return d;
}
$('#ot-geri').onclick = oturumKapat;
$('#ot-harita').onclick = oturumKapat;
$('#oturum-hap').onclick = oturumAc;
$('#ot-bitir').onclick = async () => {
  await oturumVeriAl();
  const o = oturumAl(); if (!o) return;
  const v = oturumVeri || {};
  const yol = Math.max(oturumYol, canli.mesafe);
  $('#ot-ozet').innerHTML = `<div><b>${gecen(o.bas)}</b><small>süre</small></div><div><b>${yol ? esc(kmYaz(yol)) : '0 m'}</b><small>toplam mesafe</small></div><div><b>${v.dikey != null ? v.dikey + ' m' : '–'}</b><small>dikey iniş</small></div>`;
  $('#ot-onay').classList.remove('gizli');
};
$('#ot-devam').onclick = () => $('#ot-onay').classList.add('gizli');
$('#ot-kaydet').onclick = async () => {
  $('#ot-onay').classList.add('gizli');
  const o = oturumAl(); let k = null;
  if (o) {
    // Uygulama noktaları 30 sn'de bir topluca yollar: sonuncular sunucuya ulaşsın diye kısa bekle.
    if (UYGULAMA) { bildir('Kayış kaydediliyor…', 3000); await new Promise((r) => setTimeout(r, 2500)); }
    try { k = await api('/kayis', { method: 'POST', govde: { bas: o.bas, son: Math.floor(Date.now() / 1000), noktalar: canli.iz || [] } }); } catch (e) { bildir('Kayış kaydedilemedi: ' + e.message, 5000); }
  }
  await takipSec('guvenli');   // kayıt kapanır, güvenli takibe döner (oturum da temizlenir)
  if (k) { kayisSayisi++; kayisSayfa(k.id); }
};
$('#ot-iptal').onclick = async () => {
  if (!confirm('Bu kayış kaydedilmeden bitsin mi?')) return;
  $('#ot-onay').classList.add('gizli');
  await takipSec('guvenli');
  bildir('Kayıt bitti, kaydedilmedi.', 3000);
};

// ---------------- kayışlarım (ayrı ayrı saklanan kayıtlar; kişi silebilir) ----------------
let kayisSayisi = 0;
const tarihYaz = (t) => new Date(t * 1000).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' });
async function kayislarSayfa() {
  sayfaAc('<b>Kayışlarım</b><p class="alt">Yükleniyor…</p>');
  let v; try { v = await api('/kayislar'); } catch (e) { sayfaAc('<b>Kayışlarım</b><p class="alt">' + esc(e.message) + '</p>'); return; }
  kayisSayisi = v.liste.length;
  sayfaAc(`<div style="display:flex;align-items:center;gap:8px"><b style="flex:1">Kayışlarım</b><button class="dugme" data-kapat>Kapat</button></div>
    <p class="alt" style="margin:6px 0 10px">Kayıt modunda "Bitir ve kaydet" dediğin her kayış burada ayrı durur. Dokun: haritada gör.</p>
    ${v.liste.length ? v.liste.map((k) => `<div class="satir" style="gap:8px"><div class="renk" style="background:${hizRengi(k.ozet.maks)}"></div><div class="ic" data-ac="${k.id}" style="cursor:pointer"><b>${tarihYaz(k.bas)} · ${saatYaz(k.bas)}</b><small>${sureYaz(k.son - k.bas)} · ${kmYaz(k.ozet.mesafe)} · ${k.ozet.inis} iniş · en yüksek ${k.ozet.maks} km/sa</small></div><button class="dugme" data-sil="${k.id}" title="Sil">🗑</button></div>`).join('')
      : '<p class="alt">Henüz kayış yok. Menüden takibi "Kayıt" yap, kayarken rakamları gör, bitince "Bitir ve kaydet".</p>'}`);
  const s = $('#sayfa');
  s.querySelector('[data-kapat]').onclick = () => s.classList.add('gizli');
  s.querySelectorAll('[data-ac]').forEach((e) => e.onclick = () => kayisSayfa(e.dataset.ac));
  s.querySelectorAll('[data-sil]').forEach((b) => b.onclick = async () => {
    if (!confirm('Bu kayış silinsin mi? Geri alınamaz.')) return;
    try { await api('/kayis-sil', { method: 'POST', govde: { id: b.dataset.sil } }); bildir('Kayış silindi', 2500); } catch (e) { bildir(e.message, 4000); }
    kayislarSayfa();
  });
}
// Kayış paneli: önce küçük (harita görünsün), yukarı kaydırınca/dokununca ayrıntılar açılır.
function haritaAltBosluk() { const s = $('#sayfa'); return { top: 90, left: 40, right: 40, bottom: (s.classList.contains('gizli') ? 0 : s.offsetHeight) + 24 }; }
async function kayisSayfa(id) {
  sayfaAc('<b>Kayış</b><p class="alt">Yükleniyor…</p>');
  try { gunVeri = await api('/kayis?id=' + encodeURIComponent(id)); } catch (e) { sayfaAc('<b>Kayış</b><p class="alt">' + esc(e.message) + '</p>'); return; }
  const o = gunVeri.ozet, n = gunVeri.noktalar;
  const kutu = (deger, ad) => `<div class="kart" style="padding:10px 12px;margin:0"><div style="font:600 20px 'IBM Plex Mono',monospace">${deger}</div><small class="alt">${ad}</small></div>`;
  const ozetSatir = (k) => k
    ? `<div><b>${k.maks}</b><small>maks km/sa</small></div><div><b>${kmYaz(k.mesafe)}</b><small>iniş ${o.kosular.indexOf(k) + 1}</small></div><div><b>${k.dikey != null ? k.dikey + ' m' : '–'}</b><small>dikey</small></div><div><b>${sureYaz(k.son - k.bas)}</b><small>süre</small></div>`
    : `<div><b>${kmYaz(o.mesafe)}</b><small>mesafe</small></div><div><b>${o.inis}</b><small>iniş</small></div><div><b>${o.maks}</b><small>maks km/sa</small></div><div><b>${sureYaz(gunVeri.son - gunVeri.bas)}</b><small>süre</small></div>`;
  sayfaAc(`<div class="tutamac-alan"><div style="display:flex;align-items:center;gap:8px"><button class="dugme" data-geri>‹ Liste</button><b style="flex:1">${tarihYaz(gunVeri.bas)} · ${saatYaz(gunVeri.bas)}</b><button class="dugme" data-sil title="Sil">🗑</button><button class="dugme" data-kapat>Kapat</button></div>
    <div class="ozet-satir" data-ozet>${ozetSatir(null)}</div>
    ${n.length > 1 ? `<div style="display:flex;gap:10px;margin:6px 0 0;font-size:11px;flex-wrap:wrap;justify-content:center" class="alt">${HIZ_RENK.map((h, i) => `<span><span style="display:inline-block;width:12px;height:4px;border-radius:2px;background:${h[1]};vertical-align:middle"></span> ${i ? HIZ_RENK[i - 1][0] : 0}${h[0] === Infinity ? '+' : '–' + h[0]}</span>`).join('')}</div>` : '<p class="alt">Haritada çizmek için en az iki konum gerekiyor.</p>'}
    <button class="ac-kapa" data-ackapa>▴ Ayrıntılar ve inişler</button></div>
    <div class="ayrinti">
    <div class="izgara" style="margin-top:6px">${kutu(sureYaz(gunVeri.son - gunVeri.bas), 'süre')}${kutu(kmYaz(o.mesafe), 'kayılan mesafe')}${kutu(o.inis, 'iniş')}${kutu(o.lift, 'lift')}${kutu(o.maks + ' km/sa', 'en yüksek hız')}${kutu(o.ort + ' km/sa', 'ortalama hız')}${kutu(o.dikey != null ? o.dikey + ' m' : '–', 'toplam iniş yüksekliği')}${kutu(o.yuksek != null ? o.yuksek + ' m' : '–', 'en yüksek nokta')}</div>
    ${o.kosular.length ? '<b style="display:block;margin-top:10px">İnişler</b>' + o.kosular.map((k, i) => `<div class="satir" data-kosu="${i}" style="cursor:pointer"><div class="renk" style="background:${hizRengi(k.maks)}">${i + 1}</div><div class="ic"><b>${saatYaz(k.bas)} · ${kmYaz(k.mesafe)}</b><small>en yüksek ${k.maks} km/sa${k.dikey != null ? ' · ' + k.dikey + ' m iniş' : ''} · ${sureYaz(k.son - k.bas)}</small></div></div>`).join('') : ''}
    </div>`);
  const s = $('#sayfa');
  const sigdir = (i, j, z) => { if (j > i) harita.fitBounds(gunSinir(i, j), { padding: haritaAltBosluk(), maxZoom: z || 16 }); };
  const kucult = (k) => { s.classList.add('kucuk'); s.scrollTop = 0; s.querySelector('[data-ackapa]').textContent = '▴ Ayrıntılar ve inişler'; };
  const buyut = () => { s.classList.remove('kucuk'); s.querySelector('[data-ackapa]').textContent = '▾ Haritayı göster'; };
  const kapat = () => { gunVeri = null; gunCiz(); s.classList.remove('kucuk'); };
  kucult(); gunCiz(null);
  requestAnimationFrame(() => sigdir(0, n.length - 1));
  s.querySelector('[data-ackapa]').onclick = () => s.classList.contains('kucuk') ? buyut() : kucult();
  // Bir iniş seçiliyken özet satırına dokununca tüm kayışa döner.
  s.querySelector('[data-ozet]').onclick = () => { gunCiz(null); s.querySelectorAll('[data-kosu]').forEach((x) => x.style.background = ''); s.querySelector('[data-ozet]').innerHTML = ozetSatir(null); kucult(); requestAnimationFrame(() => sigdir(0, n.length - 1)); };
  // Tutamaçtan yukarı/aşağı kaydırma
  const alan = s.querySelector('.tutamac-alan'); let y0 = null;
  alan.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) y0 = e.clientY; });
  alan.addEventListener('pointerup', (e) => { if (y0 == null) return; const dy = e.clientY - y0; y0 = null; if (dy < -25) buyut(); else if (dy > 25) kucult(); });
  s.querySelector('.tutamac').onclick = () => s.classList.contains('kucuk') ? buyut() : kucult();
  s.querySelector('[data-kapat]').onclick = () => { kapat(); s.classList.add('gizli'); };
  s.querySelector('[data-geri]').onclick = () => { kapat(); kayislarSayfa(); };
  s.querySelector('[data-sil]').onclick = async () => {
    if (!confirm('Bu kayış silinsin mi? Geri alınamaz.')) return;
    try { await api('/kayis-sil', { method: 'POST', govde: { id } }); bildir('Kayış silindi', 2500); } catch (e) { bildir(e.message, 4000); return; }
    kapat(); kayislarSayfa();
  };
  // İnişe dokun: panel küçülür, o iniş öne çıkar ve harita onu panelin üstündeki alana sığdırır.
  s.querySelectorAll('[data-kosu]').forEach((el) => el.onclick = () => {
    const k = o.kosular[+el.dataset.kosu]; gunCiz(+el.dataset.kosu);
    s.querySelectorAll('[data-kosu]').forEach((x) => x.style.background = x === el ? 'var(--ust)' : '');
    s.querySelector('[data-ozet]').innerHTML = ozetSatir(k) + '';
    kucult();
    s.querySelector('[data-ackapa]').textContent = '▴ Tüm kayış ve inişler';
    requestAnimationFrame(() => sigdir(k.i, k.j, 16.5));
  });
}

// ---------------- başlangıç ----------------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
swTaban();
if (location.pathname.endsWith('/index.html')) history.replaceState(null, '', location.pathname.replace(/index\.html$/, '') + location.hash);
(async () => {
  yonlendir();
  if (kimlik && location.hash !== '#yonetim') { await benYenile(); if (kimlik && benBilgi && benBilgi.durum !== 'onayli' && !$('#harita-ekran').classList.contains('gizli')) yonlendir(); }
})();
