/* PM MKG - service worker
   VERSI cukup dinaikkan jika file statis (ikon/manifest) berubah.
   index.html sudah network-first, jadi selalu mengambil versi terbaru saat ada sinyal. */
const AWALAN='pm-mkg-';
const VERSI=AWALAN+'v16';
const WAJIB=['./index.html'];                                   /* gagal di-cache = install gagal & diulang */
const OPSIONAL=['./','./manifest.json','./icon-192.png','./icon-512.png'];
const TIMEOUT_MS=4000;                                          /* sinyal lemah: setelah ini pakai cache */
/* hanya alamat ini yang dianggap aplikasi PM; halaman lain di folder yang sama tidak disentuh */
const HALAMAN=['./','./index.html'].map(u=>new URL(u,self.location).pathname);

/* cache:'reload' = ambil dari server, bukan dari cache HTTP browser */
const segar=u=>new Request(u,{cache:'reload'});

self.addEventListener('install',e=>{
  e.waitUntil(caches.open(VERSI)
    .then(c=>c.addAll(WAJIB.map(segar))
      .then(()=>Promise.all(OPSIONAL.map(u=>c.add(segar(u)).catch(()=>{})))))
    .then(()=>self.skipWaiting()));
});

self.addEventListener('activate',e=>{
  /* hapus versi lama milik PM saja; cache aplikasi lain di domain yang sama dibiarkan */
  e.waitUntil(caches.keys()
    .then(k=>Promise.all(k.filter(x=>x.startsWith(AWALAN)&&x!==VERSI).map(x=>caches.delete(x))))
    .then(()=>self.clients.claim()));
});

function dariCache(){
  return caches.open(VERSI).then(c=>c.match('./index.html').then(h=>h||c.match('./')));
}

self.addEventListener('fetch',e=>{
  const r=e.request;
  if(r.method!=='GET')return;
  const u=new URL(r.url);
  /* Apps Script (data), CDN, dan semua domain lain: langsung ke jaringan, tidak pernah di-cache di sini */
  if(u.origin!==location.origin)return;

  /* Halaman utama: jaringan dulu, tapi jika lambat (>TIMEOUT_MS), gagal, atau server error, pakai cache.
     Hanya respons sehat (ok, bukan redirect) yang disimpan, agar cache tidak tertimpa halaman error. */
  if(r.mode==='navigate'){
    if(!HALAMAN.includes(u.pathname))return;

    let simpan=Promise.resolve();
    const net=fetch(r,{cache:'no-cache'}).then(res=>{
      if(res.ok&&res.type==='basic'&&!res.redirected){
        const cp=res.clone();
        simpan=caches.open(VERSI).then(c=>c.put('./index.html',cp)).catch(()=>{});
      }
      return res;
    });
    e.waitUntil(net.then(()=>simpan,()=>{}));   /* biar cache tetap diperbarui walau respons cache sudah dipakai */
    const batas=new Promise(res=>setTimeout(()=>res(null),TIMEOUT_MS));

    e.respondWith((async()=>{
      try{
        const hasil=await Promise.race([net,batas]);
        if(hasil&&hasil.status<400)return hasil;      /* redirect (status 0) tetap diteruskan */
        const h=await dariCache();
        return h||hasil||net;                         /* belum ada cache: tunggu jaringan */
      }catch(err){
        const h=await dariCache();
        if(h)return h;
        throw err;
      }
    })());
    return;
  }

  /* File statis (ikon, manifest): cache dulu, perbarui di latar belakang */
  const cache=caches.open(VERSI);
  const net=cache.then(c=>fetch(r).then(res=>{
    if(res.ok)c.put(r,res.clone()).catch(()=>{});
    return res;
  }));
  e.waitUntil(net.catch(()=>{}));
  e.respondWith(cache.then(c=>c.match(r)).then(h=>h||net));
});
