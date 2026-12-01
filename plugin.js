// Čerpací stanice a nabíječky z OpenStreetMap (build zdroj osm.fuel-stations) v živém 3D i na izomapě, ceny paliv
// z mBenzin.cz (runtime zdroj cz.mbenzin.fuel-prices, u cen vždy odkaz „Ceny: mbenzin.cz“).
// 3D: u pumpy cenový totem v barvě značky se seznamem paliv, u nabíječky stojany; okno se seznamem stanic.
// 2D: ikony nad mapou (pumpa, blesk). V obou pohledech klik na stanici ukáže kartu (paliva, konektory, otevírací
// doba, ceník nabíjení provozovatele). Převzato z izomapy Rakovník (web/jizda_pumpy.js, web/js/70-animace.js).
// Nic neimportuje z jádra (three.js je v api.three), takže stejný modul běží ve 3D i ve 2D.
import { CONNECTOR, FUEL_SHORT, PRICE_STALE_DAYS, brandColor, chargeFrom, decimal, freshPrices, groups, maxPower, nearest, place, priceAge, priceOf, priceWhen, rows, tariff, title } from './stations.js';

const SOURCE = 'osm.fuel-stations';
const PRICES = 'cz.mbenzin.fuel-prices';          // runtime zdroj, server ho stahuje jednou za 6 h (klíč MBENZIN_KLIC)
// Barvy a písmo přebírá z mapy (proměnné CSS procházejí do shadow DOM): živé 3D --live-*, izomapa --panel, --ink…
const THEME = `:host{--fs-bg:var(--live-panel,var(--panel,#182a30));--fs-ink:var(--live-ink,var(--ink,#eef1e6));--fs-muted:var(--live-muted,var(--muted,#b7c7bf));
--fs-edge:var(--live-border,var(--edge,#43585b));--fs-link:var(--live-active,var(--lamp,#cfe2a5));font:13px/1.45 var(--body,system-ui,sans-serif);color:var(--fs-ink)}`;
const BOX = {
  // živé 3D: jako okna mapy (.live-window)
  '3d': `.box{background:var(--fs-bg);border:1px solid var(--fs-edge);border-radius:10px;box-shadow:0 5px 20px #0b151a60}
h2{font-family:inherit;font-weight:700}`,
  // izomapa: jako její karta (.card ve web/app.html): ostré rohy, tvrdý stín, pixelové písmo nadpisu
  '2d': `.box{background:var(--fs-bg);border:2px solid var(--fs-edge);box-shadow:4px 4px 0 rgba(0,0,0,.35)}
.card{border-color:var(--tile,var(--fs-edge))}h2{font-family:var(--display,inherit);font-weight:500;font-size:1.2rem;line-height:1.1}`,
};
const CARD_CSS = (view) => `${THEME}${BOX[view] || BOX['3d']}
.card{position:relative;width:min(300px,calc(100vw - 32px));box-sizing:border-box;padding:10px 40px 10px 12px;pointer-events:auto}
h2{margin:0 0 6px;font-size:1rem;text-wrap:balance}dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0;font-size:.86rem}
dt{color:var(--fs-muted)}dd{margin:0;font-variant-numeric:tabular-nums}dd.b{font-weight:700}
p{margin:8px 0 0;font-size:.78rem;color:var(--fs-muted)}a{color:var(--fs-link)}p.stale::after{content:" (starší údaj)"}
button.close{position:absolute;top:6px;right:6px;width:30px;height:30px;padding:0;border:0;border-radius:5px;background:transparent;color:var(--fs-muted);font-size:1.14rem;line-height:1;cursor:pointer}
button.close:hover{color:var(--fs-ink);background:#ffffff14}button:focus-visible,a:focus-visible{outline:2px solid var(--fs-link);outline-offset:2px}
`;
// Okno v liště: barvy okna mapy (--live-*), řádky oddělené čarou, cena vpravo; žádné barevné pruhy (shared/rules.md)
const LIST_CSS = `${THEME}:host{display:block}
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;margin:0 0 10px}
.seg button{min-height:32px;padding:5px 8px;border:1px solid var(--fs-edge);border-radius:5px;background:transparent;color:var(--fs-ink);font:inherit;font-size:.82rem;font-weight:700;cursor:pointer;white-space:nowrap}
.seg button:hover{background:#33474b}.seg button[aria-pressed="true"]{background:var(--fs-link);border-color:var(--fs-link);color:#17271c}
.seg button span{font-weight:400;opacity:.75;margin-left:4px}
h3{display:flex;justify-content:space-between;margin:14px 0 2px;font-size:.72rem;font-weight:400;letter-spacing:.05em;text-transform:uppercase;color:var(--fs-muted)}
h3:first-of-type{margin-top:4px}
ul{list-style:none;margin:0;padding:0}li+li{border-top:1px solid #ffffff14}
.row{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:baseline;width:100%;padding:7px 4px;border:0;border-radius:5px;background:transparent;color:var(--fs-ink);font:inherit;text-align:left;cursor:pointer}
.row:hover{background:#ffffff0d}.row:focus-visible,.seg button:focus-visible,a:focus-visible,input:focus-visible{outline:2px solid var(--fs-link);outline-offset:1px}
.name{font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.price{font-weight:700;font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.price small{font-weight:400;color:var(--fs-muted);margin-left:3px}
.price.best{color:var(--fs-link)}.price.none{font-weight:400;color:var(--fs-muted)}
.sub,.age{font-size:.78rem;color:var(--fs-muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.age{text-align:right}
.foot{margin-top:14px;padding-top:10px;border-top:1px solid var(--fs-edge);font-size:.78rem;color:var(--fs-muted)}
.foot label{display:flex;align-items:center;gap:8px;margin-bottom:6px;color:var(--fs-ink);font-size:.86rem;cursor:pointer}a{color:var(--fs-link)}
.empty{color:var(--fs-muted);margin:8px 0}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}`;

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export default {
  id: 'fuel-stations',
  async setup(api) {
    const settings = { showBikes: false, ...api.settings };
    let stations = [], operators = [], visible = true, cardRoot = null, render3d = null, shown = null, priceSource = null, pricesLoaded = false;
    const view = api.view === '2d' ? '2d' : '3d';
    const onPrices = [];                                   // co se má překreslit, když přijdou ceny (totemy, seznam)
    // Podmínka mBenzinu: u cen viditelně „Ceny: mbenzin.cz“ jako odkaz (karta, seznam, izomapa).
    const priceLink = (url) => `<a href="${escape(url || priceSource?.url || 'https://www.mbenzin.cz')}" target="_blank" rel="noopener">${escape(priceSource?.text || 'Ceny: mbenzin.cz')}</a>`;

    // ---------- karta (oba pohledy) ----------
    const card = api.ui.corner((root) => { cardRoot = root; root.innerHTML = `<style>${CARD_CSS(view)}</style><div class="card box" role="region" aria-live="polite" hidden></div>`; });
    card.hidden = true;
    function show(station) {
      const box = cardRoot.querySelector('.card');
      shown = station;
      if (!station) { card.hidden = true; box.hidden = true; return; }
      const prices = freshPrices(station);
      const priceNote = prices.length ? `<p${priceAge(station.price) > PRICE_STALE_DAYS ? ' class="stale"' : ''}>${priceLink(station.price.url)} · aktualizace ${escape(priceWhen(station.price))}</p>`
        : station.kind === 'fuel' && pricesLoaded ? `<p>Aktuální cenu (z posledního týdne) mBenzin pro tuhle pumpu nemá. ${priceLink()}</p>` : '';
      const list = rows(station, operators).map(([k, v, bold]) => `<dt>${escape(k)}</dt><dd${bold ? ' class="b"' : ''}>${escape(v)}</dd>`).join('');
      const t = tariff(station, operators);
      const tariffNote = t ? `<p>Ceník ${escape(t.name)}${t.night ? ` · noc ${escape(t.night)}` : ''}${t.fee ? ` · ${escape(t.fee)}` : ''}<br><a href="${escape(t.url)}" target="_blank" rel="noopener">${escape(t.source)}</a>, ověřeno ${escape(t.verified)}</p>` : '';
      const web = station.website ? ` · <a href="${escape(station.website)}" target="_blank" rel="noopener">web</a>` : '';
      box.innerHTML = `<button class="close" type="button" aria-label="Zavřít kartu">×</button><h2>${escape(title(station))}</h2><dl>${list}</dl>${priceNote}${tariffNote}
        <p>Data © <a href="https://www.openstreetmap.org/${escape(station.id)}" target="_blank" rel="noopener">přispěvatelé OpenStreetMap</a>${web}</p>`;
      box.querySelector('button').addEventListener('click', () => show(null));
      card.hidden = false; box.hidden = false;
    }

    try {
      const data = await api.sources.data(SOURCE);
      stations = (data.stations || []).filter((s) => settings.showBikes || s.kind !== 'bike').map((s) => {
        const [x, north] = api.toLocal(s.lon, s.lat);
        return { ...s, x, north };
      });
    } catch (error) {
      api.ui.toast(`stanice nejde načíst (${error.message})`);
      return;
    }
    try { operators = (await (await fetch(api.asset('charging-prices.json'))).json()).operators || []; } catch { operators = []; }

    // Přehled mapy na M (háček map.places v jádře): benzinky a nabíječky jako vlastní kategorie se seznamem a značkami.
    // Izomapa (2D) a starší jádro háček nemají, tam se nic nepřidá.
    if (api.map?.places) {
      // Značka a místo („Shell · Žatecká“), ať jdou pumpy stejné značky v seznamu rozlišit.
      const label = (s) => [title(s), place(s) || s.area].filter(Boolean).join(' · ');
      const items = (test) => stations.filter(test).map((s) => ({ name: label(s), x: s.x, north: s.north }));
      const fuel = items((s) => s.kind === 'fuel'), charging = items((s) => s.kind !== 'fuel');
      if (fuel.length) api.map.places({ id: 'fuel', label: 'Benzinky', color: '#ff8a3d', items: fuel });
      if (charging.length) api.map.places({ id: 'charging', label: 'Nabíječky', color: '#3ddc97', shown: false, items: charging });
    }

    // ceny paliv: server je páruje s pumpami a obnovuje jednou za 6 h; bez klíče přijde prázdný seznam
    if ((api.settings.prices ?? true) && stations.some((s) => s.kind === 'fuel')) {
      // odkaz „Ceny: mbenzin.cz“ je u cen v kartě a v okně Pumpy; samostatný box v rohu mapy nepatří (rušil by)
      try {
        api.sources.subscribe(PRICES, (value) => {
          const data = value?.data || {};
          priceSource = data.source || priceSource;
          pricesLoaded = !data.error;                      // bez klíče nebo při chybě karta o cenách mlčí
          for (const s of stations) if (s.kind === 'fuel') s.price = data.stations?.[s.id] || null;
          for (const fn of onPrices) fn();
          if (shown) show(shown);
          api.invalidate();
        });
      } catch { /* mapa bez zdroje cen */ }
    }

    const toggle = () => { visible = !visible; if (!visible) show(null); render3d?.(); for (const fn of onPrices) fn(); api.invalidate(); api.ui.toast(visible ? 'čerpací stanice zobrazené' : 'čerpací stanice skryté'); };
    // ve 3D přepíná zobrazení okno v liště (zaškrtávátko), samostatné tlačítko by lištu jen zdvojilo
    if (api.view === '2d') api.ui.menu({ label: 'Pumpy a nabíječky', onSelect: toggle });

    if (api.view === '2d') setup2d(); else setup3d();

    // ---------- izomapa: ikony nad mapou ----------
    function setup2d() {
      let drawn = [], toScreen = null;
      api.iso.layer((ctx, view) => {
        drawn = []; toScreen = view.toScreen;
        if (!visible || view.scale < 0.06) return;
        for (const s of stations) {
          const [x, y] = view.toScreen(s.x, s.north);
          if (x < -40 || y < -40 || x > view.width + 40 || y > view.height + 40) continue;
          const color = brandColor(s);
          if (view.scale < 0.15) {
            ctx.fillStyle = 'rgba(15,18,26,.75)'; ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 6, 6);
            ctx.fillStyle = color; ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4);
            drawn.push([s, x, y, 6]); continue;
          }
          const r = Math.min(11, Math.max(6, 9 * Math.sqrt(view.scale))), top = y - Math.max(10, 14 * view.scale) - r;
          ctx.fillStyle = 'rgba(15,18,26,.7)'; ctx.fillRect(Math.round(x) - 1, Math.round(top), 2, Math.round(y - top));
          icon(ctx, x, top - r, r, s.kind, color);
          drawn.push([s, x, top - r, r + 4]);
          const [fuel, price] = freshPrices(s)[0] || [];
          const label = price !== undefined && view.scale > 0.22 ? `${fuel === 'diesel' ? 'N' : FUEL_SHORT[fuel]} ${decimal(price)}` : view.scale > 0.55 ? title(s) : '';
          if (label) {
            ctx.font = '600 12px system-ui, sans-serif'; ctx.textBaseline = 'middle';
            const w = Math.ceil(ctx.measureText(label).width) + 8;
            ctx.fillStyle = 'rgba(15,18,26,.82)'; ctx.fillRect(Math.round(x + r + 3), Math.round(top - r * 2), w, r * 2);
            ctx.fillStyle = price !== undefined && priceAge(s.price) > PRICE_STALE_DAYS ? '#a9b3c4' : '#fff';
            ctx.fillText(label, Math.round(x + r + 8), Math.round(top - r));
          }
        }
      });
      api.on('click', ({ x, north }) => {
        // klik je v metrech mapy, ikona visí nad zemí: porovnat v obrazovce s posledním vykreslením
        if (!drawn.length || !toScreen) return;
        const [px, py] = toScreen(x, north);
        let best = null, bd = Infinity;
        for (const [s, sx, sy, r] of drawn) { const d = Math.hypot(sx - px, sy - py); if (d < r && d < bd) { bd = d; best = s; } }
        show(best);
      });
    }

    function icon(ctx, x, y, r, kind, color) {
      ctx.fillStyle = 'rgba(15,18,26,.85)'; ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; const u = r / 7;
      if (kind === 'fuel') {                                       // stojan s hadicí
        ctx.fillRect(x - 3.5 * u, y - 4 * u, 4.5 * u, 8 * u);
        ctx.fillStyle = color; ctx.fillRect(x - 2.5 * u, y - 3 * u, 2.5 * u, 2 * u); ctx.fillStyle = '#fff';
        ctx.fillRect(x + 1.5 * u, y - 2 * u, 1.2 * u, 5 * u); ctx.fillRect(x + 1 * u, y - 3 * u, 2.5 * u, 1.2 * u);
      } else {                                                     // blesk
        ctx.beginPath(); ctx.moveTo(x + 1 * u, y - 5 * u); ctx.lineTo(x - 3 * u, y + 1 * u); ctx.lineTo(x, y + 1 * u);
        ctx.lineTo(x - 1 * u, y + 5 * u); ctx.lineTo(x + 3 * u, y - 1 * u); ctx.lineTo(x, y - 1 * u); ctx.closePath(); ctx.fill();
      }
    }

    // ---------- živé 3D: totemy a stojany ----------
    function setup3d() {
      const THREE = api.three;
      const textures = new Map();                                  // stejná značka a paliva = jedna textura
      const side = new THREE.MeshLambertMaterial({ color: 0x2a2f38 }), foot = new THREE.MeshLambertMaterial({ color: 0x5b6068 });
      const evSide = new THREE.MeshLambertMaterial({ color: 0xe6e9e4 });
      const board = new THREE.BoxGeometry(1.5, 5.25, 0.3), base = new THREE.BoxGeometry(0.9, 0.55, 0.45), post = new THREE.BoxGeometry(0.55, 1.7, 0.35);
      const texture = (key, draw, w, h) => {
        if (textures.has(key)) return textures.get(key);
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        draw(canvas.getContext('2d'), w, h);
        const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
        const material = new THREE.MeshBasicMaterial({ map, color: 0xdddddd });
        textures.set(key, material);
        return material;
      };
      // totem: značka nahoře, pod ní paliva; s cenou z mBenzinu i červené číslice (jako skutečný cenový totem)
      const totemFace = (s) => {
        const name = (s.brand || title(s)).toUpperCase(), prices = freshPrices(s);
        const lines = prices.length ? prices : (s.fuels || []).filter((k) => k !== 'adblue').slice(0, 5).map((k) => [k, null]);
        return texture(`fuel|${name}|${brandColor(s)}|${lines.map((l) => l.join('=')).join(',')}`, (g, W, H) => {
          g.fillStyle = '#20242c'; g.fillRect(0, 0, W, H);
          g.fillStyle = brandColor(s); g.fillRect(0, 0, W, 96);
          g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
          let size = 28; do { g.font = `700 ${size}px system-ui, sans-serif`; size -= 2; } while (g.measureText(name).width > W - 12 && size > 10);
          g.fillText(name, W / 2, 48);
          lines.forEach(([k, v], i) => {
            const y = 118 + i * 64;
            g.fillStyle = '#e8e8e8'; g.fillRect(8, y, W - 16, 52);
            g.fillStyle = '#20242c';
            if (v === null) { g.textAlign = 'center'; g.font = '700 22px system-ui, sans-serif'; g.fillText(FUEL_SHORT[k] || k, W / 2, y + 27); return; }
            g.textAlign = 'left'; g.font = '700 15px system-ui, sans-serif'; g.fillText(FUEL_SHORT[k] || k, 14, y + 13);
            g.fillStyle = '#111'; g.fillRect(14, y + 24, W - 28, 24);
            g.fillStyle = '#ff4a3a'; g.textAlign = 'right'; g.font = '700 21px "Courier New", monospace'; g.fillText(decimal(v), W - 18, y + 37);
          });
        }, 128, 448);
      };
      const evFace = () => texture('ev', (g) => {
        g.fillStyle = '#f2f4f0'; g.fillRect(0, 0, 64, 128); g.fillStyle = '#2c9a4b'; g.fillRect(0, 0, 64, 22); g.fillRect(0, 110, 64, 18);
        g.fillStyle = '#16202a'; g.fillRect(12, 34, 40, 26);
        g.fillStyle = '#2c9a4b'; g.beginPath(); g.moveTo(36, 66); g.lineTo(22, 88); g.lineTo(31, 88); g.lineTo(27, 104); g.lineTo(42, 82); g.lineTo(33, 82); g.closePath(); g.fill();
      }, 64, 128);

      const objects = stations.map((s) => {
        const group = new THREE.Group();
        group.name = `fuel-stations:${s.id}`;
        if (s.kind === 'fuel') {
          const face = totemFace(s);
          const plate = new THREE.Mesh(board, [side, side, side, side, face, face]); plate.position.y = 0.55 + 5.25 / 2;
          const stand = new THREE.Mesh(base, foot); stand.position.y = 0.275;
          group.add(plate, stand);
          group.userData.plate = plate;
        } else {
          const face = evFace(), n = Math.max(1, Math.min(3, s.capacity || ((s.connectors || []).length > 1 ? 2 : 1)));
          for (let i = 0; i < n; i++) {
            const box = new THREE.Mesh(post, [evSide, evSide, evSide, evSide, face, face]);
            box.position.set((i - (n - 1) / 2) * 1.6, 0.85, 0); group.add(box);
          }
        }
        return [s, api.world.add(group, [s.x, s.north])];
      });

      // výška terénu se zpřesní, až se načte čtverec s objekty: posadit stanice znovu na zem
      let settle = null;
      api.on('tile', ({ type }) => {
        if (type !== 'load' || settle) return;
        settle = setTimeout(() => {
          settle = null;
          for (const [s, object] of objects) { const h = api.groundHeight(s.x, s.north); if (Number.isFinite(h)) object.position.y = h; }
          api.invalidate();
        }, 300);
      });
      render3d = () => { for (const [, object] of objects) object.visible = visible; };
      onPrices.push(() => {                                   // nové ceny = nové líce totemů; nepoužité textury uvolnit
        for (const [s, object] of objects) {
          if (s.kind !== 'fuel') continue;
          const face = totemFace(s);
          object.userData.plate.material = [side, side, side, side, face, face];
        }
        const used = new Set(objects.flatMap(([, o]) => (o.userData.plate ? [o.userData.plate.material[4]] : [])));
        for (const [key, material] of textures) {
          if (key !== 'ev' && !used.has(material)) { material.map.dispose(); material.dispose(); textures.delete(key); }
        }
      });

      api.on('click', ({ x, north }) => {
        if (!visible) return;
        const hit = nearest(stations.filter((s) => s.kind === 'fuel'), x, north, 25) || nearest(stations, x, north, 12);
        show(hit);
      });

      let listRoot = null, tab = 'fuel', fuel = '95';
      const FUEL_TABS = [['95', '95'], ['diesel', 'Nafta'], ['lpg', 'LPG']];
      const fill = () => {
        if (!listRoot) return;
        const focused = listRoot.activeElement?.dataset?.key;
        const fuelList = stations.filter((s) => s.kind === 'fuel'), evList = stations.filter((s) => s.kind !== 'fuel');
        const priced = fuelList.some((s) => freshPrices(s).length);
        const list = tab === 'fuel' ? fuelList : evList;
        const value = tab === 'fuel' ? (s) => priceOf(s, fuel) : (s) => chargeFrom(s, operators);
        const row = (s, best) => {
          const v = value(s);
          let price, sub, age = '';
          if (tab === 'fuel') {
            price = v !== null ? `<span class="price${best ? ' best' : ''}">${decimal(v)}<small>Kč</small>${best ? '<span class="sr"> (nejlevnější)</span>' : ''}</span>`
              : `<span class="price none" aria-label="bez ceny">${(s.fuels || []).includes(fuel) || !s.fuels?.length ? '–' : 'neprodává'}</span>`;
            if (v !== null) age = priceWhen(s.price);
            sub = [place(s), s.hours === '24/7' ? 'nonstop' : ''].filter(Boolean).join(' · ');
          } else {
            price = v === 0 ? '<span class="price best">zdarma</span>'
              : v !== null ? `<span class="price">od ${decimal(v)}<small>Kč/kWh</small></span>` : '<span class="price none" aria-label="cena neznámá">–</span>';
            const kw = maxPower(s), plugs = [...new Set((s.connectors || []).map((c) => CONNECTOR[c[0]] || c[0]))].join(', ');
            sub = [place(s), kw ? `až ${kw} kW` : '', plugs].filter(Boolean).join(' · ');
          }
          return `<li><button class="row" type="button" data-id="${escape(s.id)}" data-key="row:${escape(s.id)}"><span class="name">${escape(title(s))}</span>${price}
            <span class="sub">${escape(sub || ' ')}</span><span class="age">${escape(age)}</span></button></li>`;
        };
        const sections = groups(list, value).map(([area, items]) => {
          const values = items.map(value).filter((v) => v !== null && v > 0);
          const cheapest = values.length > 1 ? Math.min(...values) : null;
          return `<h3><span>${escape(area || 'Ostatní')}</span><span>${items.length}</span></h3><ul>${items.map((s) => row(s, cheapest !== null && value(s) === cheapest)).join('')}</ul>`;
        }).join('');
        const tabs = `<div class="seg" role="group" aria-label="Druh stanic">
          <button type="button" data-tab="fuel" data-key="tab:fuel" aria-pressed="${tab === 'fuel'}">Pumpy<span>${fuelList.length}</span></button>
          <button type="button" data-tab="ev" data-key="tab:ev" aria-pressed="${tab === 'ev'}">Nabíječky<span>${evList.length}</span></button></div>`;
        const fuels = tab === 'fuel' && priced ? `<div class="seg" role="group" aria-label="Cena paliva">${FUEL_TABS.map(([k, label]) =>
          `<button type="button" data-fuel="${k}" data-key="fuel:${k}" aria-pressed="${fuel === k}">${label}</button>`).join('')}</div>` : '';
        const credits = tab === 'fuel'
          ? `${priced ? `Ceny za litr, seřazené od nejlevnější. ${priceLink()}. ` : ''}Stanice © přispěvatelé OpenStreetMap.`
          : `Nejnižší cena bez registrace podle ceníku provozovatele${operators.length ? ` (stav ${escape(operators.map((o) => o.verified).sort().at(-1))})` : ''}. Stanice © přispěvatelé OpenStreetMap.`;
        listRoot.innerHTML = `<style>${LIST_CSS}</style>${tabs}${fuels}
          ${sections || '<p class="empty">V oblasti mapy tu nic není.</p>'}
          <div class="foot"><label><input type="checkbox" ${visible ? 'checked' : ''} data-toggle data-key="toggle"> Zobrazit na mapě</label>${credits}</div>`;
        listRoot.querySelector('[data-toggle]').addEventListener('change', (event) => { if (event.target.checked !== visible) toggle(); });
        for (const b of listRoot.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { tab = b.dataset.tab; fill(); });
        for (const b of listRoot.querySelectorAll('[data-fuel]')) b.addEventListener('click', () => { fuel = b.dataset.fuel; fill(); });
        for (const b of listRoot.querySelectorAll('[data-id]')) b.addEventListener('click', () => show(stations.find((s) => s.id === b.dataset.id)));
        if (focused) listRoot.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
      };
      onPrices.push(fill);
      api.ui.panel({
        title: 'Pumpy',                                  // krátce jako ostatní tlačítka lišty (Měřit, Trasa, MHD)
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 8h6M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
        render(root) { listRoot = root; fill(); },
      });
    }
  },
};
