// Robô de preços do "Monte seu PC".
// Uma vez por dia abre a página de cada produto que está em precos.json, lê o preço à vista e grava o novo valor.
// Ele se identifica, respeita o robots.txt, vai devagar e desiste da loja que recusar o acesso.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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
        a[5] = mult > 1 ? `${mult} unidades de R$ ${x.p.toFixed(2).replace('.', ',')}` : x.vendedor ? `vendido por ${x.vendedor}` : a[5].replace(/;?\s*(vendedor|estoque|pre[çc]o)[^;]*/gi, '').trim();
      }
    }
  }));
  for (const k in base.ofertas) for (const n in base.ofertas[k]) for (const a of base.ofertas[k][n]) if (!a[6] && idade(a[4]) > DIAS_VELHO) a[6] = 2;
  if (r.novos + r.iguais + r.esgotados) base.atualizado = new Date().toISOString();
  return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = JSON.parse(await readFile(ARQ, 'utf8')), r = await rodar(base);
  await writeFile(ARQ, JSON.stringify(base, null, 1) + '\n');
  const linhas = [`Preços que mudaram: ${r.novos}`, `Preços confirmados iguais: ${r.iguais}`, `Esgotados: ${r.esgotados}`, `Páginas sem preço reconhecido: ${r.sem}`, ...Object.entries(r.paradas).map(([h, m]) => `Parei em ${h}: ${m}`)];
  console.log(linhas.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, '### Robô de preços\n' + linhas.map(l => '- ' + l).join('\n') + '\n', { flag: 'a' });
  if (!(r.novos + r.iguais + r.esgotados)) { console.log('::warning::Nenhuma loja respondeu hoje; o site continua com os preços de antes.') }
}
