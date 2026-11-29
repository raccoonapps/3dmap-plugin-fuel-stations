// Čerpací stanice a nabíječky z OpenStreetMap (build zdroj osm.fuel-stations) v živém 3D i na izomapě, ceny paliv
// z mBenzin.cz (runtime zdroj cz.mbenzin.fuel-prices, u cen vždy odkaz „Ceny: mbenzin.cz“).
// 3D: u pumpy cenový totem v barvě značky se seznamem paliv, u nabíječky stojany; okno se seznamem stanic.
// 2D: ikony nad mapou (pumpa, blesk). V obou pohledech klik na stanici ukáže kartu (paliva, konektory, otevírací
// doba, ceník nabíjení provozovatele). Převzato z izomapy Rakovník (web/jizda_pumpy.js, web/js/70-animace.js).
// Nic neimportuje z jádra (three.js je v api.three), takže stejný modul běží ve 3D i ve 2D.
import { FUEL_SHORT, PRICE_STALE_DAYS, brandColor, decimal, freshPrices, nearest, priceAge, priceWhen, rows, tariff, title } from './stations.js';

const SOURCE = 'osm.fuel-stations';
const PRICES = 'cz.mbenzin.fuel-prices';          // runtime zdroj, server ho stahuje jednou za 6 h (klíč MBENZIN_KLIC)
const CARD_CSS = `:host{font:13px/1.45 system-ui,sans-serif}
.card{position:relative;max-width:290px;box-sizing:border-box;background:#fffffff2;color:#1d2433;border-radius:8px;border-left:6px solid var(--c,#1f6f8b);padding:8px 34px 8px 12px;box-shadow:0 2px 8px #0004}
h2{margin:0 0 4px;font-size:15px}dl{display:grid;grid-template-columns:auto 1fr;gap:1px 10px;margin:0}dt{color:#4b5468}dd{margin:0}dd.b{font-weight:700}
p{margin:6px 0 0;font-size:12px;color:#4b5468}a{color:#1a5fb4}p.stale::after{content:" (starší údaj)"}
button{position:absolute;top:4px;right:4px;width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:#1d2433;font-size:18px;line-height:1;cursor:pointer}
button:hover{background:#0001}button:focus-visible,a:focus-visible{outline:2px solid #1a5fb4;outline-offset:2px}`;
const LIST_CSS = `:host{font:13px/1.45 system-ui,sans-serif;color:inherit}h3{margin:10px 0 4px;font-size:14px}h3:first-child{margin-top:0}
ul{list-style:none;margin:0;padding:0}li button{display:block;width:100%;text-align:left;padding:4px 6px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer}
li button:hover{background:#ffffff1a}li button:focus-visible{outline:2px solid currentColor;outline-offset:1px}small{opacity:.8}label{display:block;margin:4px 0 8px}`;

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export default {
  id: 'fuel-stations',
  async setup(api) {
    const settings = { showBikes: false, ...api.settings };
    let stations = [], operators = [], visible = true, cardRoot = null, render3d = null, shown = null, priceSource = null;
    const onPrices = [];                                   // co se má překreslit, když přijdou ceny (totemy, seznam)
    // Podmínka mBenzinu: u cen viditelně „Ceny: mbenzin.cz“ jako odkaz (karta, seznam, izomapa).
    const priceLink = (url) => `<a href="${escape(url || priceSource?.url || 'https://www.mbenzin.cz')}" target="_blank" rel="noopener">${escape(priceSource?.text || 'Ceny: mbenzin.cz')}</a>`;

    // ---------- karta (oba pohledy) ----------
    const card = api.ui.corner((root) => { cardRoot = root; root.innerHTML = `<style>${CARD_CSS}</style><div class="card" role="region" aria-live="polite" hidden></div>`; });
    card.hidden = true;
    function show(station) {
      const box = cardRoot.querySelector('.card');
      shown = station;
      if (!station) { card.hidden = true; box.hidden = true; return; }
      const prices = freshPrices(station);
      const priceNote = prices.length ? `<p${priceAge(station.price) > PRICE_STALE_DAYS ? ' class="stale"' : ''}>${priceLink(station.price.url)} · aktualizace ${escape(priceWhen(station.price))}</p>` : '';
      const list = rows(station, operators).map(([k, v, bold]) => `<dt>${escape(k)}</dt><dd${bold ? ' class="b"' : ''}>${escape(v)}</dd>`).join('');
      const t = tariff(station, operators);
      const tariffNote = t ? `<p>Ceník ${escape(t.name)}${t.night ? ` · noc ${escape(t.night)}` : ''}${t.fee ? ` · ${escape(t.fee)}` : ''}<br><a href="${escape(t.url)}" target="_blank" rel="noopener">${escape(t.source)}</a>, ověřeno ${escape(t.verified)}</p>` : '';
      const web = station.website ? ` · <a href="${escape(station.website)}" target="_blank" rel="noopener">web</a>` : '';
      box.style.setProperty('--c', brandColor(station));
      box.innerHTML = `<button type="button" aria-label="Zavřít kartu">×</button><h2>${escape(title(station))}</h2><dl>${list}</dl>${priceNote}${tariffNote}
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

    // ceny paliv: server je páruje s pumpami a obnovuje jednou za 6 h; bez klíče přijde prázdný seznam
    if ((api.settings.prices ?? true) && stations.some((s) => s.kind === 'fuel')) {
      let credit = null;                                   // trvalý odkaz na zdroj cen, dokud jsou na mapě nějaké ceny
      const creditBox = api.ui.corner((root) => { credit = root; });
      creditBox.hidden = true;
      onPrices.push(() => {
        const any = visible && stations.some((s) => freshPrices(s).length);
        creditBox.hidden = !any;
        credit.innerHTML = any ? `<style>:host{font:12px/1.4 system-ui,sans-serif}div{display:inline-block;background:#fffffff2;color:#1d2433;border-radius:6px;padding:3px 8px;margin-top:4px;box-shadow:0 1px 4px #0003}a{color:#1a5fb4}a:focus-visible{outline:2px solid #1a5fb4}</style><div>${priceLink()}</div>` : '';
      });
      try {
        api.sources.subscribe(PRICES, (value) => {
          const data = value?.data || {};
          priceSource = data.source || priceSource;
          for (const s of stations) if (s.kind === 'fuel') s.price = data.stations?.[s.id] || null;
          for (const fn of onPrices) fn();
          if (shown) show(shown);
          api.invalidate();
        });
      } catch { /* mapa bez zdroje cen */ }
    }

    const toggle = () => { visible = !visible; if (!visible) show(null); render3d?.(); for (const fn of onPrices) fn(); api.invalidate(); api.ui.toast(visible ? 'čerpací stanice zobrazené' : 'čerpací stanice skryté'); };
    api.ui.menu({ label: 'Benzinky a nabíječky', onSelect: toggle });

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

      const counts = { fuel: 0, ev: 0, bike: 0 };
      for (const s of stations) counts[s.kind]++;
      let listRoot = null;
      const fill = () => {
        if (!listRoot) return;
        const detail = (s) => {
          if (s.kind !== 'fuel') return (s.connectors || []).map((c) => c[2] || c[0]).join(' · ');
          const prices = freshPrices(s);
          return prices.length ? prices.map(([k, v]) => `${FUEL_SHORT[k] || k} ${decimal(v)}`).join(' · ') : (s.fuels || []).map((k) => FUEL_SHORT[k] || k).join(' · ');
        };
        const group = (kind, heading) => {
          const items = stations.filter((s) => s.kind === kind).sort((a, b) => title(a).localeCompare(title(b), 'cs'));
          if (!items.length) return '';
          return `<h3>${heading} (${items.length})</h3><ul>${items.map((s) => `<li><button type="button" data-id="${escape(s.id)}">${escape(title(s))}${
            detail(s) ? `<br><small>${escape(detail(s))}</small>` : ''}</button></li>`).join('')}</ul>`;
        };
        const priced = stations.some((s) => freshPrices(s).length);
        listRoot.innerHTML = `<style>${LIST_CSS}</style>
          <label><input type="checkbox" ${visible ? 'checked' : ''} data-toggle> Zobrazit na mapě</label>
          ${group('fuel', 'Čerpací stanice')}${group('ev', 'Nabíječky elektromobilů')}${group('bike', 'Nabíjení elektrokol')}
          ${counts.fuel + counts.ev + counts.bike ? '' : '<p>V oblasti mapy nejsou žádné stanice.</p>'}
          <small>Data © přispěvatelé OpenStreetMap (ODbL)${priced ? `. ${priceLink()} (Kč/l)` : ''}${operators.length ? `. Ceníky nabíjení z webů provozovatelů (stav ${escape(operators.map((o) => o.verified).sort().at(-1))})` : ''}.</small>`;
        listRoot.querySelector('[data-toggle]').addEventListener('change', (event) => { if (event.target.checked !== visible) toggle(); });
        for (const button of listRoot.querySelectorAll('[data-id]')) button.addEventListener('click', () => show(stations.find((s) => s.id === button.dataset.id)));
      };
      onPrices.push(fill);
      api.ui.panel({
        title: 'Benzinky a nabíječky',
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 8h6M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>',
        render(root) { listRoot = root; fill(); },
      });
    }
  },
};
