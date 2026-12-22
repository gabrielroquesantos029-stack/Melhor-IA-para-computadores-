// Robô de preços do "Monte seu PC".
// Uma vez por dia abre a página de cada produto que está em precos.json, lê o preço à vista e grava o novo valor.
// Ele se identifica, respeita o robots.txt, vai devagar e desiste da loja que recusar o acesso.
// Mercado Livre e AliExpress entram pela porta oficial (API), só se as chaves estiverem nos "Secrets" do GitHub.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHmac } from 'node:crypto';

const ARQ = new URL('../precos.json', import.meta.url);
const SITE = process.env.SITE_URL || '';
const UA = `MonteSeuPC-PrecoBot/1.0 (consulta diaria de precos${SITE ? '; +' + SITE : ''})`;
const PAUSA = Number(process.env.PAUSA_MS ?? 3500);
const DIAS_VELHO = 10; // depois disso sem confirmar, o site marca "preço antigo"

const espera = ms => new Promise(r => setTimeout(r, ms));
export const numero = t => { // aceita 1.234,56 e 1,234.56
  t = t.replace(/\s/g, ''); const i = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  return i > 0 && t.length - i === 3 ? Number(t.slice(0, i).replace(/[.,]/g, '') + '.' + t.slice(i + 1)) : Number(t.replace(/[.,]/g, ''));
};
export const texto = h => h.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;|&#160;|\u00a0/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&agrave;/g, 'à').replace(/&ccedil;/g, 'ç').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

// preço nos dados que a própria loja publica para buscadores (schema.org)
export function dados(html) {
  const out = []; const ver = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(ver);
    if (/Product/.test(String(o['@type'] || '')) || (o.offers && o.name)) for (const f of [].concat(o.offers || [])) { const p = Number(f.price ?? f.lowPrice); if (p > 0) out.push({ p, esg: /OutOfStock|SoldOut|Discontinued/i.test(f.availability || '') }) }
    if (o['@graph']) ver(o['@graph']) };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) try { ver(JSON.parse(m[1])) } catch {}
  return out[0] || null;
}
const N = '((?:\\d[\\d.,\\s]*?)[.,]\\s*\\d\\s*\\d)';
const LOJAS = {
  'www.kabum.com.br': { nome: 'KaBuM', re: new RegExp('R\\$\\s*' + N + '\\s*(?:-\\s*\\d+\\s*%)?\\s*à vista no PIX', 'i'), vende: /Vendido (?:e entregue )?por:?\s*([^|•]{2,40}?)\s{0,2}(?=Sobre|Estoque|R\$|Ver|$)/i, propria: /kabum/i },
  'www.terabyteshop.com.br': { nome: 'Terabyte', re: new RegExp('R\\$\\s*' + N + '\\s*(?:\\d+\\s*%\\s*OFF)?\\s*(?:\\d+\\s*% de desconto\\s*)?à vista', 'i'), propria: /./, sempre: 1 },
  'www.pichau.com.br': { nome: 'Pichau', re: new RegExp('à vista\\s*R\\$\\s*' + N + '\\s*no PIX', 'i'), propria: /./, sempre: 1 },
  'www.hardwarebarato.com': { re: new RegExp('Menor preço à vista\\s*R\\$\\s*' + N, 'i') },
};
const ESGOTADO = /produto (?:indispon[ií]vel|esgotado)|avise-me quando chegar|tudo vendido/i;

export function ler(host, html) {
  const L = LOJAS[host]; if (!L) return null;
  const t = texto(html), d = dados(html), m = t.match(L.re); let p = m ? numero(m[1]) : 0;
  if (d && p && (p > d.p * 1.02 || p < d.p * .7)) p = d.p; // número da página não combina com os dados da loja
  if (!p && d) p = d.p;
  const esgotado = (d && d.esg) || (!m && ESGOTADO.test(t));
  if (!(p > 5 && p < 200000)) return esgotado ? { esgotado: true } : null;
  const v = L.vende && t.match(L.vende);
  return { p: Math.round(p * 100) / 100, esgotado, conf: L.sempre ? 2 : v ? (L.propria.test(v[1]) ? 2 : 1) : undefined, vendedor: v && !L.propria.test(v[1]) ? v[1].trim() : '' };
}

// robots.txt: vale a regra mais longa que combina com o caminho
export function permitido(txt, url) {
  const g = []; let at = null, regra = false;
  for (let l of txt.split(/\r?\n/)) { l = l.replace(/#.*/, '').trim(); const i = l.indexOf(':'); if (i < 0) continue; const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim();
    if (k === 'user-agent') { if (!at || regra) { at = { ua: [], r: [] }; g.push(at); regra = false } at.ua.push(v.toLowerCase()) } else if (at && (k === 'allow' || k === 'disallow')) { regra = true; if (v) at.r.push([k === 'allow', v]) } }
  const meu = g.filter(x => x.ua.some(u => u !== '*' && 'monteseupc-precobot'.includes(u))), usa = meu.length ? meu : g.filter(x => x.ua.includes('*'));
  const u = new URL(url), c = u.pathname + u.search; let b = [-1, true];
  for (const x of usa) for (const [ok, v] of x.r) { const re = new RegExp('^' + v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$$/, '\u0000').replace(/\$/g, '\\$').replace('\u0000', '$')); if (re.test(c) && (v.length > b[0] || (v.length === b[0] && ok))) b = [v.length, ok] }
  return b[1];
}
const hojeBR = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const idade = v => { const [d, m, a] = String(v).split('/').map(Number); return (Date.now() - Date.UTC(a, m - 1, d)) / 864e5 };
const pegar = u => fetch(u, { headers: { 'user-agent': UA, accept: 'text/html', 'accept-language': 'pt-BR,pt;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });

export async function rodar(base, { buscar = pegar, pausa = PAUSA, hoje = hojeBR() } = {}) {
  const filas = {}; const r = { novos: 0, iguais: 0, esgotados: 0, sem: 0, paradas: {} };
  for (const k in base.ofertas) for (const n in base.ofertas[k]) for (const a of base.ofertas[k][n]) { let h; try { h = new URL(a[2]).host } catch { continue } if (LOJAS[h]) ((filas[h] ||= new Map()).get(a[2]) || filas[h].set(a[2], []).get(a[2])).push(a) }
  await Promise.all(Object.entries(filas).map(async ([h, urls]) => {
    let robots = ''; try { const q = await buscar(`https://${h}/robots.txt`); if (q.ok) robots = await q.text(); else if (q.status >= 500 || q.status === 403 || q.status === 429) { r.paradas[h] = 'robots.txt respondeu ' + q.status; return } } catch (e) { r.paradas[h] = 'sem resposta'; return }
    let ruins = 0;
    for (const [u, as] of urls) {
      if (!permitido(robots, u)) { r.sem++; continue }
      await espera(pausa); let q, html;
      try { q = await buscar(u); if (q.status === 403 || q.status === 429 || q.status === 503) { r.paradas[h] = 'recusou o acesso (' + q.status + ')'; return } html = q.ok ? await q.text() : '' } catch { if (++ruins > 4) { r.paradas[h] = 'muitas falhas seguidas'; return } continue }
      if (q.status === 404 || q.status === 410) { as.forEach(a => a[6] = 3); r.esgotados++; continue }
      const x = ler(h, html); if (!x) { r.sem++; if (++ruins > 7) { r.paradas[h] = 'não reconheci o preço em várias páginas'; return } continue } ruins = 0;
      for (const a of as) {
        if (x.esgotado) { a[6] = 3; a[4] = hoje; r.esgotados++; continue }
        const mult = a[8] || 1, novo = Math.round(x.p * mult * 100) / 100, raz = novo / a[1];
        novo === a[1] ? r.iguais++ : r.novos++;
        a[1] = novo; a[4] = hoje; a[6] = raz < .5 || raz > 2 ? 1 : 0; // mudou demais de um dia para o outro: fica marcado até confirmar no dia seguinte
        if (x.conf !== undefined) a[3] = x.conf;
        a[5] = mult > 1 ? `${mult} unidades de R$ ${x.p.toFixed(2).replace('.', ',')}` : x.vendedor ? `vendido por ${x.vendedor}` : a[5].replace(/;?\s*(vendedor|estoque|pre[çc]o)[^;]*/gi, '').replace(/;?\s*(e )?com cupom.*$/i, '').replace(/[.;\s]+$/, '').trim();
      }
    }
  }));
  for (const k in base.ofertas) for (const n in base.ofertas[k]) for (const a of base.ofertas[k][n]) if (!a[6] && idade(a[4]) > DIAS_VELHO) a[6] = 2;
  if (r.novos + r.iguais + r.esgotados) base.atualizado = new Date().toISOString();
  return r;
}

/* ---------- Mercado Livre e AliExpress ---------- */
const MODELOS = {"case": ["SQUAD QG200 (mATX, sem ventoinhas)", "Rise Mode X1 (mATX, sem ventoinhas)", "Montech X3 Glass (6 ventoinhas)", "NZXT H5 Flow", "NZXT H6 Flow", "NZXT H7 Flow", "NZXT H9 Flow", "Corsair 3000D Airflow", "Corsair 4000D Airflow", "Corsair 5000D Airflow", "Corsair 2000D Airflow (ITX)", "Lian Li O11 Dynamic EVO", "Lian Li O11 Air Mini", "Lian Li Lancool 216", "Lian Li Lancool 207", "Lian Li A4-H2O (ITX)", "Fractal Design North", "Fractal Design Pop Air", "Fractal Design Meshify 2 Compact", "Fractal Design Terra (ITX)", "Cooler Master NR200P (ITX)", "Cooler Master TD500 Mesh V2", "Cooler Master MasterBox Q300L", "Montech AIR 903 MAX", "Montech King 95 Pro", "Montech XR", "Phanteks NV7", "DeepCool CH560", "DeepCool CC560", "DeepCool CH370 (mATX)", "be quiet! Pure Base 500DX"],
 "fans": ["Kit Rise Mode Energy ARGB (3 fans)"],
 "mobo": ["ASUS Prime H610M-E D4", "MSI A520M-A PRO", "ASUS Prime B550M-A AC", "MSI PRO B760M-P DDR4", "MSI PRO A620AM-B EVO", "Biostar B650MT", "Gigabyte B650M H", "Gigabyte H610M K DDR4", "MSI PRO H610M-E DDR4", "MSI PRO B760M-A DDR4", "Gigabyte B760M DS3H DDR4", "ASUS Prime B760M-A WiFi (DDR5)", "MSI MAG B760 Tomahawk WiFi (DDR5)", "ASUS ROG Strix B760-I (DDR5)", "ASUS Prime Z790-P (DDR5)", "MSI MAG Z790 Tomahawk WiFi DDR4", "Gigabyte Z790 Aorus Elite AX (DDR5)", "MSI PRO B860M-A WiFi", "ASUS TUF Gaming Z890-Plus WiFi", "Gigabyte Z890 Aorus Elite WiFi7", "ASUS Prime A520M-E", "Gigabyte A520M K V2", "MSI B450M Pro-VDH Max", "MSI B550M Pro-VDH WiFi", "Gigabyte B550M DS3H", "ASUS TUF Gaming B550-Plus", "MSI MAG B550 Tomahawk", "ASUS ROG Strix B550-I Gaming", "ASUS TUF Gaming X570-Plus", "ASRock A620M-HDV/M.2+", "Gigabyte A620M Gaming X", "MSI PRO B650M-A WiFi", "MSI B650M Gaming Plus WiFi", "Gigabyte B650 Eagle AX", "ASUS TUF Gaming B650-Plus", "ASUS ROG Strix B650E-I Gaming", "Gigabyte B850 Aorus Elite WiFi7", "MSI MAG X670E Tomahawk WiFi", "ASUS ROG Strix X870E-E Gaming WiFi", "Gigabyte H410M H", "ASUS Prime B560M-A", "MSI MAG B560 Tomahawk WiFi"],
 "cpu": ["Intel Core i5-13400", "AMD Ryzen 3 3200G", "AMD Ryzen 5 5600GT", "Intel Core i3-12100", "Intel Core i3-12100F", "Intel Core i3-13100", "Intel Core i5-12400F", "Intel Core i5-12400", "Intel Core i5-13400F", "Intel Core i5-14400F", "Intel Core i5-14400", "Intel Core i5-12600K", "Intel Core i5-13600K", "Intel Core i5-14600K", "Intel Core i5-14600KF", "Intel Core i7-12700F", "Intel Core i7-13700K", "Intel Core i7-14700F", "Intel Core i7-14700K", "Intel Core i9-13900K", "Intel Core i9-14900K", "Intel Core Ultra 5 225", "Intel Core Ultra 5 245K", "Intel Core Ultra 7 265K", "Intel Core Ultra 9 285K", "Intel Core i3-10100F", "Intel Core i5-10400F", "Intel Core i5-11400F", "Intel Core i7-10700F", "AMD Ryzen 5 5500", "AMD Ryzen 5 5600", "AMD Ryzen 5 5600X", "AMD Ryzen 5 5600G", "AMD Ryzen 7 5700X", "AMD Ryzen 7 5700G", "AMD Ryzen 7 5700X3D", "AMD Ryzen 7 5800X3D", "AMD Ryzen 9 5900X", "AMD Ryzen 9 5950X", "AMD Ryzen 5 7500F", "AMD Ryzen 5 7600", "AMD Ryzen 5 7600X", "AMD Ryzen 7 7700", "AMD Ryzen 7 7700X", "AMD Ryzen 7 7800X3D", "AMD Ryzen 9 7900X", "AMD Ryzen 9 7950X", "AMD Ryzen 5 8500G", "AMD Ryzen 5 8600G", "AMD Ryzen 7 8700G", "AMD Ryzen 5 9600X", "AMD Ryzen 7 9700X", "AMD Ryzen 7 9800X3D", "AMD Ryzen 9 9900X", "AMD Ryzen 9 9950X3D"],
 "cooler": ["Thermalright Assassin X 120 R SE", "Thermalright Assassin X 120 R SE Plus (2 fans)", "Thermalright Peerless Assassin 120 SE", "Thermalright Phantom Spirit 120 SE", "Thermalright Frost Commander 140", "DeepCool AG400", "DeepCool AK400", "DeepCool AG620", "DeepCool AK620", "DeepCool Assassin IV", "Cooler Master Hyper 212 Black", "Cooler Master Hyper 622 Halo", "Noctua NH-L9i (baixo perfil)", "Noctua NH-U12S", "Noctua NH-D15", "be quiet! Pure Rock 2", "be quiet! Dark Rock 4", "Arctic Freezer 7 X", "Arctic Freezer 36", "Gamdias Boreas E1-410", "Rise Mode Gamer G4", "Rise Mode Aura Ice 240", "Cooler Master MasterLiquid ML240L V2", "DeepCool LE520", "MSI MAG CoreLiquid 240R V2", "Corsair iCUE H100i Elite", "NZXT Kraken 240", "Arctic Liquid Freezer III 240", "Arctic Liquid Freezer III 280", "DeepCool LT720 (360)", "Corsair iCUE H150i Elite (360)", "Lian Li Galahad II Trinity 360", "Arctic Liquid Freezer III 360", "NZXT Kraken Elite 360"],
 "ram": ["16 GB DDR4 3200 (2×8 GB)", "8 GB DDR4 3200 Kingston Fury Beast (1×8)", "16 GB DDR4 3200 Kingston Fury Beast (1×16)", "16 GB DDR4 3600 XPG Spectrix D35G RGB (2×8)", "32 GB DDR4 3200 Corsair Vengeance LPX (2×16)", "32 GB DDR4 3600 G.Skill Ripjaws V (2×16)", "32 GB DDR4 3600 TeamGroup T-Force Delta RGB (2×16)", "64 GB DDR4 3200 Corsair Vengeance LPX (2×32)", "64 GB DDR4 3600 Kingston Fury Beast (4×16)", "16 GB DDR5 5600 Kingston Fury Beast (1×16)", "32 GB DDR5 5600 Kingston Fury Beast (2×16)", "32 GB DDR5 6000 Corsair Vengeance RGB (2×16)", "32 GB DDR5 6000 XPG Lancer RGB (2×16)", "48 GB DDR5 6000 G.Skill Trident Z5 RGB (2×24)", "64 GB DDR5 6000 G.Skill Flare X5 (2×32)", "64 GB DDR5 5600 Kingston Fury Beast (4×16)", "96 GB DDR5 6400 G.Skill Trident Z5 (2×48)", "128 GB DDR5 5600 Corsair Vengeance (4×32)"],
 "gpu": ["GTX 1660 Super 6 GB (nova)", "GTX 1050 Ti 4 GB", "GTX 1650 4 GB", "GTX 1660 Ti 6 GB", "GTX 1070 8 GB", "GTX 1080 Ti 11 GB", "RTX 2060 6 GB", "RTX 2060 Super 8 GB", "RTX 2070 Super 8 GB", "RTX 2080 Ti 11 GB", "RTX 3050 6 GB", "RTX 3050 8 GB", "RTX 3060 12 GB", "RTX 3060 Ti 8 GB", "RTX 3070 8 GB", "RTX 3070 Ti 8 GB", "RTX 3080 10 GB", "RTX 3090 24 GB", "RTX 4060 8 GB", "RTX 4060 Ti 8 GB", "RTX 4070 12 GB", "RTX 4070 Super 12 GB", "RTX 4070 Ti Super 16 GB", "RTX 4080 Super 16 GB", "RTX 4090 24 GB", "RTX 5050 8 GB", "RTX 5060 8 GB", "RTX 5060 Ti 16 GB", "RTX 5060 Ti 8 GB", "RTX 5070 12 GB", "RTX 5070 Ti 16 GB", "RTX 5080 16 GB", "RTX 5090 32 GB", "RX 570 8 GB", "RX 580 8 GB", "RX 5500 XT 8 GB", "RX 5600 XT 6 GB", "RX 5700 XT 8 GB", "RX 6500 XT 4 GB", "RX 6600 8 GB", "RX 6650 XT 8 GB", "RX 6700 XT 12 GB", "RX 6750 XT 12 GB", "RX 6800 16 GB", "RX 6800 XT 16 GB", "RX 6900 XT 16 GB", "RX 7600 8 GB", "RX 7600 XT 16 GB", "RX 7700 XT 12 GB", "RX 7800 XT 16 GB", "RX 7900 GRE 16 GB", "RX 7900 XT 20 GB", "RX 7900 XTX 24 GB", "RX 9050 8 GB", "RX 9060 XT 16 GB", "RX 9070 16 GB", "RX 9070 XT 16 GB", "Intel Arc A750 8 GB", "Intel Arc A770 16 GB", "Intel Arc B570 10 GB", "Intel Arc B580 12 GB"],
 "storage": ["Redragon Spark 480 GB (SATA 2,5\")", "Kingston NV3 2 TB (M.2 NVMe)", "Kingston NV3 1 TB (M.2 NVMe)", "Crucial P3 Plus 1 TB (M.2 NVMe)", "WD Black SN770 1 TB (M.2 NVMe)", "Samsung 990 Pro 2 TB (M.2 NVMe)", "WD Black SN850X 2 TB (M.2 NVMe)", "Kingston KC3000 4 TB (M.2 NVMe)", "Kingston A400 480 GB (SATA 2,5\")"],
 "psu": ["PCYES Electra 600W (PFC ativo)", "Gigabyte P650G PG5", "Cougar Atlas 650W", "Thermalright TR-KG650", "Cooler Master MWE Gold 650 V3", "MSI MAG GN65A", "PCYES Shocker Modular 500W", "GameMax GS600 600W", "Husky Sledger 650W", "Thermalright SG-750S 750W", "Husky Sledger 850W", "Corsair RM850e", "Corsair RM1000e", "PCYES Electro V2 600W", "Redragon RGPS 500W", "Redragon RGPS 650W", "MSI MAG A550BN", "MSI MAG A650BN", "MSI MAG A750GL", "MSI MAG A850GL", "MSI MPG A1000G", "Corsair CX550", "Corsair CX650", "Corsair RM750e", "Corsair RM850x", "Corsair RM1000x", "Corsair HX1500i", "Corsair SF750 (SFX)", "Cooler Master MWE Bronze 550 V2", "Cooler Master MWE Gold 750 V2", "Cooler Master V850 Gold", "Cooler Master V750 SFX Gold", "Gigabyte UD750GM PG5", "Gigabyte UD850GM PG5", "Gigabyte UD1000GM PG5", "XPG Core Reactor II 650", "XPG Core Reactor II 750", "Pichau Stardust 650W", "Thermalright TR-TB650S", "Seasonic Focus GX-750", "Seasonic Focus GX-850", "be quiet! Pure Power 12 M 750", "Montech Century II 850", "NZXT C850 Gold", "Super Flower Leadex III 850", "Lian Li SP750 (SFX)", "ASUS ROG Thor 1200P2"]};
const O_QUE = { case: 'gabinete', fans: 'kit cooler fan 120mm', mobo: 'placa mãe', cpu: 'processador', cooler: 'cooler processador', ram: 'memória', gpu: 'placa de vídeo', storage: 'ssd', psu: 'fonte' };
const VARIA = ['ti', 'super', 'xt', 'xtx', 'gre', 'plus', 'pro', 'max', 'evo', 'elite', 'wifi', 'wi', 'v2', 'v3', 'ii', 'iii', 'mini', 'compact', 'argb', 'usado', 'usada', 'recondicionado', 'recondicionada'];
const FORA = ['notebook', 'sodimm', 'pc', 'computador', 'combo', 'desktop', 'cpu', 'setup', 'suporte', 'cabo', 'adaptador', 'waterblock', 'backplate', 'capa', 'adesivo', 'bracket', 'riser', 'defeito', 'sucata', 'carcaça'];
export const palavras = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d)[.,](\d)/g, '$1.$2').replace(/(\d+)\s*(gb|tb|w|mm)\b/g, '$1$2').replace(/(\d+)\s*(mhz|mt\/s|mts)\b/g, '$1')
  .replace(/\b(rtx|gtx|rx|ddr|ryzen)(\d)/g, '$1 $2').replace(/(\d{4})(ti|xtx|xt|super)\b/g, '$1 $2').replace(/wi-?fi/g, 'wifi').replace(/[^a-z0-9.]+/g, ' ').trim().split(' ');
export const limpo = n => n.replace(/ \+ a atual/, '').replace(/\((\d+) fans\)/, '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
// só aceita o anúncio que tem todas as palavras do modelo e nenhuma variação a mais ("5060" não vale "5060 Ti")
export function combina(k, nome, titulo) {
  const n = palavras(limpo(nome)), t = new Set(palavras(titulo)), solto = new Set(['amd', 'intel', 'core', 'kit', 'de', 'water', 'gold', 'white', 'fans', 'nvidia', 'geforce', 'radeon', 'gaming', 'gamer', 'mhz']);
  for (const p of n) if (!solto.has(p) && !t.has(p) && !(/^\d+w$/.test(p) && [...t].some(x => x.endsWith(p)))) return false;
  const tem = new Set(n); for (const v of VARIA) if (t.has(v) && !tem.has(v) && !(v === 'argb' && (k === 'fans' || k === 'cooler' || k === 'case')) && !(k !== 'mobo' && v === 'wifi') && !(k === 'cpu' && ['pro', 'max', 'plus', 'elite', 'mini'].includes(v))) return false;
  for (const f of FORA) if (t.has(f) && !tem.has(f) && !(f === 'pc' && ['case', 'psu', 'cooler', 'fans', 'ram', 'storage'].includes(k)) && !(f === 'cpu' && (k === 'cooler' || k === 'cpu')) && !(f === 'desktop' && ['ram', 'cpu', 'storage'].includes(k)) && !(f === 'suporte' && k === 'case')) return false;
  if (k !== 'cpu' && k !== 'cooler' && k !== 'mobo' && t.has('processador')) return false;
  if (k === 'cpu' && (t.has('placa') || t.has('memoria'))) return false;
  const gb = L => Math.max(0, ...[...L].map(x => /^\d+gb$/.test(x) ? parseInt(x) : 0)); if (['ram', 'gpu', 'storage'].includes(k) && gb(n) && gb(t) > gb(n)) return false;
  if (k === 'gpu' && !n.some(p => /gb$/.test(p)) ) return false;
  return true;
}
const refPreco = L => { const v = (L || []).filter(a => !a[6] && !/^(Mercado Livre|AliExpress)/.test(a[0])).map(a => a[1]).sort((x, y) => x - y); return v.length ? v[0] : 0 };
const coerente = (p, ref) => !ref || (p >= ref * .55 && p <= ref * 1.8);
function trocar(base, k, n, loja, oferta) { const g = base.ofertas[k] ||= {}, L = (g[n] || []).filter(a => !a[0].startsWith(loja)); if (oferta) L.push(oferta); if (L.length) g[n] = L; else delete g[n] }

export async function mercadoLivre(base, { id, segredo, buscar = fetch, pausa = 350, hoje = hojeBR() }) {
  const r = { achados: 0, sem: 0, erro: '' }, api = 'https://api.mercadolibre.com';
  const q = await buscar(api + '/oauth/token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: segredo }) });
  if (!q.ok) { r.erro = `a chave não foi aceita (${q.status})`; return r }
  const h = { authorization: 'Bearer ' + (await q.json()).access_token, accept: 'application/json' };
  const ler = async u => { await espera(pausa); const x = await buscar(api + u, { headers: h, signal: AbortSignal.timeout?.(20000) }); if (x.status === 401 || x.status === 429) throw new Error('parou com ' + x.status); return x.ok ? x.json() : null };
  let proibidos = 0;
  for (const k in MODELOS) for (const n of MODELOS[k]) {
    try {
      const s = await ler(`/products/search?status=active&site_id=MLB&limit=10&q=${encodeURIComponent(O_QUE[k] + ' ' + limpo(n))}`);
      if (!s) { if (++proibidos > 5) { r.erro = 'o Mercado Livre não liberou a busca no catálogo'; return r } continue } proibidos = 0;
      const ref = refPreco(base.ofertas[k]?.[n]); let melhor = null;
      for (const p of (s.results || []).filter(p => combina(k, n, p.name || '')).slice(0, 3)) {
        const it = await ler(`/products/${encodeURIComponent(p.id)}/items`);
        for (const a of it?.results || []) { const v = Number(a.price); if (a.currency_id && a.currency_id !== 'BRL' || a.condition && a.condition !== 'new' || !(v > 5) || !coerente(v, ref)) continue;
          const c = a.official_store_id ? 2 : 1; if (!melhor || v < melhor.v * (c > melhor.c ? 1.1 : c < melhor.c ? .9 : 1)) melhor = { v, c, id: p.id } }
      }
      if (melhor) { trocar(base, k, n, 'Mercado Livre', ['Mercado Livre', Math.round(melhor.v * 100) / 100, 'https://www.mercadolivre.com.br/p/' + melhor.id, melhor.c, hoje, melhor.c === 2 ? 'loja oficial' : 'confira a reputação do vendedor', 0, 0]); r.achados++ } else r.sem++;
    } catch (e) { r.erro = e.message; return r }
  }
  return r;
}

export function assinar(p, segredo) { return createHmac('sha256', segredo).update(Object.keys(p).sort().map(k => k + p[k]).join('')).digest('hex').toUpperCase() }
export async function aliexpress(base, { chave, segredo, rastreio = '', buscar = fetch, pausa = 900, hoje = hojeBR() }) {
  const r = { achados: 0, sem: 0, erro: '' };
  for (const k of ['cooler', 'fans', 'cpu', 'gpu', 'mobo', 'ram', 'storage']) for (const n of MODELOS[k] || []) {
    try {
      await espera(pausa);
      const p = { app_key: chave, method: 'aliexpress.affiliate.product.query', sign_method: 'sha256', timestamp: String(Date.now()), format: 'json', v: '2.0', keywords: limpo(n), page_no: '1', page_size: '20', target_currency: 'BRL', target_language: 'PT', ship_to_country: 'BR', ...(rastreio ? { tracking_id: rastreio } : {}) };
      p.sign = assinar(p, segredo);
      const x = await buscar('https://api-sg.aliexpress.com/sync', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams(p), signal: AbortSignal.timeout?.(20000) }), j = await x.json();
      if (j.error_response) { r.erro = `resposta do AliExpress: ${String(j.error_response.msg || j.error_response.code).slice(0, 120)}`; return r }
      const L = j.aliexpress_affiliate_product_query_response?.resp_result?.result?.products?.product || [], ref = refPreco(base.ofertas[k]?.[n]); let m = null;
      for (const a of L) { const v = Number(a.target_sale_price), nota = parseFloat(a.evaluate_rate) || 0; if (a.target_sale_price_currency !== 'BRL' || !(v > 5) || !coerente(v, ref) || (nota && nota < 90) || !combina(k, n, a.product_title || '')) continue; if (!m || v < m.v) m = { v, u: String((rastreio && a.promotion_link) || a.product_detail_url || '').replace(/^http:/, 'https:'), af: !!(rastreio && a.promotion_link) } }
      if (m && /^https:\/\/([a-z]+\.)*aliexpress\.com\//.test(m.u)) { trocar(base, k, n, 'AliExpress', ['AliExpress', Math.round(m.v * 100) / 100, m.u, 0, hoje, 'importado: pode ter imposto e demorar' + (m.af ? '; link de afiliado' : ''), 0, 0]); r.achados++ } else r.sem++;
    } catch (e) { r.erro = e.message; return r }
  }
  return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = JSON.parse(await readFile(ARQ, 'utf8')), r = await rodar(base), E = process.env, extra = [];
  const tenta = async (nome, tem, f) => { if (!tem) { extra.push(`${nome}: sem chave, pulei`); return } try { const x = await f(); extra.push(`${nome}: ${x.achados} modelos com preço, ${x.sem} sem anúncio igual${x.erro ? '; ' + x.erro : ''}`); if (x.achados) base.atualizado = new Date().toISOString() } catch (e) { extra.push(`${nome}: falhou (${e.message})`) } };
  await tenta('Mercado Livre', E.ML_CLIENT_ID && E.ML_CLIENT_SECRET, () => mercadoLivre(base, { id: E.ML_CLIENT_ID.trim(), segredo: E.ML_CLIENT_SECRET.trim() }));
  await tenta('AliExpress', E.ALI_APP_KEY && E.ALI_APP_SECRET, () => aliexpress(base, { chave: E.ALI_APP_KEY.trim(), segredo: E.ALI_APP_SECRET.trim(), rastreio: (E.ALI_TRACKING_ID || '').trim() }));
  await writeFile(ARQ, JSON.stringify(base, null, 1) + '\n');
  const linhas = [`Preços que mudaram: ${r.novos}`, `Preços confirmados iguais: ${r.iguais}`, `Esgotados: ${r.esgotados}`, `Páginas sem preço reconhecido: ${r.sem}`, ...Object.entries(r.paradas).map(([h, m]) => `Parei em ${h}: ${m}`), ...extra];
  console.log(linhas.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, '### Robô de preços\n' + linhas.map(l => '- ' + l).join('\n') + '\n', { flag: 'a' });
  if (!(r.novos + r.iguais + r.esgotados)) { console.log('::warning::Nenhuma loja respondeu hoje; o site continua com os preços de antes.') }
}
