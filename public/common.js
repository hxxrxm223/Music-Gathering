// 공개 페이지 공통: 헤더 그리기, 포스터 그리기
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function textColorFor(hex) {
  const n = parseInt((hex || '#7aa0c8').slice(1), 16);
  const r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1a1a1a' : '#ffffff';
}

function formatDate(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  if (isNaN(d)) return s;
  const w = '일월화수목금토'[d.getDay()];
  const hm = s.includes(':') ? ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '';
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} (${w})${hm}`;
}

function posterHTML(p) {
  const badge = p.status === 'open'
    ? (p.remaining !== null ? `<span class="badge open">잔여 ${p.remaining}석</span>` : `<span class="badge open">신청중</span>`)
    : `<span class="badge">${p.status === 'full' ? '정원마감' : '신청마감'}</span>`;
  const inner = p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.title)}">`
    : `<div class="ph" style="color:${textColorFor(p.color)}"><strong>${esc(p.title)}</strong><span>${esc(p.summary)}</span></div>`;
  return `<div class="poster" style="background:${esc(p.color)}">${inner}${badge}</div>`;
}

async function renderHeader(pageTitle) {
  const site = await fetch('/api/site').then((r) => r.json());
  document.title = pageTitle ? `${pageTitle} · ${site.title}` : (site.title || '신청');
  document.getElementById('header').innerHTML = `
    <a class="logo" href="/">${esc(site.logo)}</a>
    <h1 class="page-title">${esc(pageTitle || site.title)}</h1>
    <nav class="nav">${site.links.map((n) => `<a href="${esc(n.url)}" ${n.external ? 'target="_blank" rel="noopener"' : ''} ${location.pathname === n.url ? 'class="on"' : ''}>${esc(n.label)}</a>`).join('')}</nav>
    ${site.notice ? `<p class="notice">${esc(site.notice)}</p>` : ''}`;
  return site;
}
