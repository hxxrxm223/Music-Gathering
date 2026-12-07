// 프로그램 신청 사이트 서버 (Express + Supabase)
// 로컬 실행: .env 작성 후 npm install && npm start  → http://localhost:3000  (관리자: /admin)
// Vercel: 이 파일이 Express 앱으로 자동 인식됩니다. 정적 파일은 public/ 에서 서빙됩니다.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

// 환경변수 정리 (앞뒤 공백, 따옴표, 끝의 /rest/v1 같은 경로를 잘라 실수를 줄임)
const env = (k) => String(process.env[k] || '').trim().replace(/^["']|["']$/g, '');
// Supabase 프로젝트 주소 (공개돼도 괜찮은 값). 환경변수 SUPABASE_URL이 있으면 그 값을 우선 사용.
const DEFAULT_SUPABASE_URL = 'https://ijlmpigqloevyibflivl.supabase.co';
const SUPABASE_URL = (() => {
  let u = env('SUPABASE_URL') || DEFAULT_SUPABASE_URL;
  if (u && !/^https?:\/\//.test(u)) u = 'https://' + u;
  try { return u ? new URL(u).origin : ''; } catch { return ''; }
})();
const SUPABASE_SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const SESSION_SECRET = env('SESSION_SECRET');
const ADMIN_PASSWORD = env('ADMIN_PASSWORD');
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SESSION_SECRET) {
  console.error('[설정 필요] SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SESSION_SECRET 환경변수를 넣어 주세요. (README 참고)');
}
const sb = createClient(SUPABASE_URL || 'http://localhost', SUPABASE_SERVICE_ROLE_KEY || 'missing', {
  auth: { persistSession: false, autoRefreshToken: false },
});
const BUCKET = 'uploads';
const STORAGE_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;

// Supabase 결과에서 에러면 throw
const q = async (promise) => {
  const { data, error } = await promise;
  if (error) throw new Error(explain(error.message));
  return data;
};
function explain(msg) {
  if (/fetch failed/i.test(msg)) return `Supabase에 접속할 수 없어요. SUPABASE_URL 값을 확인해 주세요. (지금 값: ${SUPABASE_URL || '비어 있음'})`;
  if (/Invalid API key|JWT|apikey/i.test(msg)) return 'Supabase 키가 맞지 않아요. SUPABASE_SERVICE_ROLE_KEY에 Secret key(sb_secret_...)를 넣었는지 확인해 주세요.';
  if (/relation .* does not exist|Could not find the table|schema cache/i.test(msg)) return 'Supabase에 테이블이 없어요. supabase/schema.sql을 SQL Editor에서 실행해 주세요.';
  return msg;
}
const str = (v, n) => String(v ?? '').slice(0, n);
const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000); // 한국 시간
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

// ---------- 설정 (settings 테이블) ----------
async function getSetting(key) {
  const row = await q(sb.from('settings').select('value').eq('key', key).maybeSingle());
  return row ? row.value : null;
}
const setSetting = (key, value) => q(sb.from('settings').upsert({ key, value }));

const DEFAULT_SITE = { logo: 'our place', title: 'gathering', notice: '', nav: [] };
const DEFAULT_MENU = {
  about: { label: '운영진 소개', show: true },
  intro: { label: '프로그램 소개', show: true },
  instagram: { label: 'Instagram', url: 'https://instagram.com', show: true },
  youtube: { label: 'Youtube', url: 'https://youtube.com', show: true },
};
async function getSite() {
  const site = { ...DEFAULT_SITE, ...((await getSetting('site')) || {}) };
  site.menu = site.menu || {};
  for (const k of Object.keys(DEFAULT_MENU)) site.menu[k] = { ...DEFAULT_MENU[k], ...site.menu[k] };
  return site;
}
function siteLinks(site) {
  const m = site.menu, links = [];
  if (m.about.show) links.push({ label: m.about.label, url: '/about' });
  if (m.intro.show) links.push({ label: m.intro.label, url: '/' }); // 프로그램 목록(메인)
  if (m.instagram.show && m.instagram.url) links.push({ label: m.instagram.label, url: m.instagram.url, external: true });
  if (m.youtube.show && m.youtube.url) links.push({ label: m.youtube.label, url: m.youtube.url, external: true });
  for (const n of site.nav || []) links.push({ label: n.label, url: n.url, external: /^https?:/.test(n.url) });
  return links;
}

const PAGE_KEYS = ['about'];
const DEFAULT_PAGES = {
  about: { title: 'about us', intro: '함께 모이고, 이야기하고, 배우는 작은 공간을 만듭니다.', blocks: [
    { image: '', color: '#7aa0c8', heading: '우리는 이런 사람들이에요', text: '관리자 페이지 > 운영진 소개에서 이 내용을 바꿀 수 있어요.\n사진, 제목, 설명, 버튼 링크를 블록 단위로 추가해 보세요.', link_label: '', link_url: '' },
    { image: '', color: '#f2c4a8', heading: '운영진', text: '이름 · 역할\n이름 · 역할', link_label: '', link_url: '' },
    { image: '', color: '#2f5d50', heading: '문의 및 협업', text: '모임 제안, 공간 대관, 협업 문의는 언제든 편하게 연락 주세요.', link_label: '문의하기', link_url: 'mailto:hello@example.com' },
  ] },
};
const getPage = async (k) => (await getSetting('page_' + k)) || DEFAULT_PAGES[k];

// ---------- 관리자 인증 (서명된 쿠키, 서버리스에서도 동작) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 32), real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
async function verifyAdminPassword(pw) {
  const stored = await getSetting('admin_password');
  if (stored) return checkPassword(pw, stored);
  return !!ADMIN_PASSWORD && safeEqual(pw, ADMIN_PASSWORD); // 비밀번호를 바꾸기 전에는 환경변수 값 사용
}
const SESSION_MS = 1000 * 60 * 60 * 12;
const sign = (v) => crypto.createHmac('sha256', SESSION_SECRET || 'missing').update(v).digest('hex');
function makeToken() {
  const exp = String(Date.now() + SESSION_MS);
  return exp + '.' + sign(exp);
}
function readCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function isAdmin(req) {
  const [exp, mac] = String(readCookie(req, 'sid') || '').split('.');
  return !!exp && !!mac && safeEqual(mac, sign(exp)) && Number(exp) > Date.now();
}
function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(401).json({ error: '로그인이 필요합니다.' });
  next();
}
const cookieFlags = () => `HttpOnly; Path=/; SameSite=Lax${process.env.VERCEL ? '; Secure' : ''}`;

// ---------- 이미지 업로드 (Supabase Storage) ----------
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // Vercel 요청 크기 제한(4.5MB) 때문에 4MB
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)),
});
async function storeImage(file) {
  const ext = (path.extname(file.originalname) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  await q(sb.storage.from(BUCKET).upload(name, file.buffer, { contentType: file.mimetype, upsert: false }));
  return STORAGE_PREFIX + name;
}
const isOurImage = (u) => typeof u === 'string' && u.startsWith(STORAGE_PREFIX) && /^[\w.-]+$/.test(u.slice(STORAGE_PREFIX.length));

// ---------- 프로그램 조회 ----------
async function loadPrograms({ onlyVisible = false, id = null } = {}) {
  let query = sb.from('programs').select('*').order('updated_at', { ascending: false });
  if (onlyVisible) query = query.eq('is_visible', true);
  if (id !== null) query = query.eq('id', id);
  const programs = await q(query);
  if (!programs.length) return [];
  const apps = await q(sb.from('applications').select('program_id, headcount').in('program_id', programs.map((p) => p.id)));
  return programs.map((p) => {
    const mine = apps.filter((a) => a.program_id === p.id);
    return {
      ...p, is_open: p.is_open ? 1 : 0, is_visible: p.is_visible ? 1 : 0,
      applied: mine.reduce((s, a) => s + a.headcount, 0), application_count: mine.length,
    };
  });
}
function publicProgram(p) {
  const remaining = p.capacity > 0 ? Math.max(0, p.capacity - p.applied) : null;
  const status = !p.is_open ? 'closed' : remaining === 0 ? 'full' : 'open';
  return {
    id: p.id, title: p.title, summary: p.summary, event_date: p.event_date, location: p.location,
    description: p.description, image: p.image, color: p.color, capacity: p.capacity,
    remaining, status, extra_question: p.extra_question, form_url: p.form_url || '', updated_at: p.updated_at,
  };
}
const toId = (v) => (/^\d+$/.test(String(v)) ? Number(v) : -1);

// ---------- 앱 ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
// 로컬 실행용 정적 파일 (Vercel에서는 public/ 이 CDN으로 서빙됨)
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('/intro', (_req, res) => res.redirect('/'));
app.get('/about', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'page.html')));

// ----- 설정 점검: /api/health 를 열면 무엇이 잘못됐는지 알려줌 (비밀값은 보여주지 않음) -----
app.get('/api/health', async (_req, res) => {
  const out = {
    SUPABASE_URL: SUPABASE_URL || '(비어 있거나 형식이 잘못됨)',
    SUPABASE_URL_looks_ok: /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: SUPABASE_SERVICE_ROLE_KEY ? SUPABASE_SERVICE_ROLE_KEY.slice(0, 10) + '…' : '(비어 있음)',
    SESSION_SECRET: SESSION_SECRET ? '있음' : '(비어 있음)',
    ADMIN_PASSWORD: ADMIN_PASSWORD ? '있음' : '(비어 있음)',
  };
  try { await q(sb.from('programs').select('id').limit(1)); out.database = 'OK'; }
  catch (e) { out.database = e.message; }
  try { await q(sb.storage.getBucket(BUCKET)); out.storage = 'OK'; }
  catch (e) { out.storage = e.message; }
  res.json(out);
});

// ----- 공개 API -----
app.get('/api/site', async (_req, res) => {
  const site = await getSite();
  res.json({ ...site, links: siteLinks(site) });
});

app.get('/api/pages/:key', async (req, res) => {
  if (!PAGE_KEYS.includes(req.params.key)) return res.status(404).json({ error: '없는 페이지입니다.' });
  res.json(await getPage(req.params.key));
});

app.get('/api/programs', async (_req, res) => {
  res.json((await loadPrograms({ onlyVisible: true })).map(publicProgram));
});

app.get('/api/programs/:id', async (req, res) => {
  const [p] = await loadPrograms({ onlyVisible: true, id: toId(req.params.id) });
  if (!p) return res.status(404).json({ error: '프로그램을 찾을 수 없습니다.' });
  res.json(publicProgram(p));
});

app.post('/api/programs/:id/apply', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 50).trim(), phone = str(b.phone, 30).trim();
  if (!name || !phone) return res.status(400).json({ error: '이름과 연락처는 필수입니다.' });
  if (!b.agree) return res.status(400).json({ error: '개인정보 수집에 동의해 주세요.' });
  const { error } = await sb.rpc('apply_program', {
    p_program_id: toId(req.params.id), p_name: name, p_phone: phone, p_email: str(b.email, 100).trim(),
    p_headcount: Math.min(Math.max(parseInt(b.headcount, 10) || 1, 1), 10),
    p_answer: str(b.answer, 1000), p_memo: str(b.memo, 1000),
  });
  if (error) return res.status(400).json({ error: explain(error.message) });
  res.json({ ok: true });
});

// ----- 관리자 API -----
app.post('/api/admin/login', async (req, res) => {
  if (!(await verifyAdminPassword(String(req.body?.password || ''))))
    return res.status(401).json({ error: '비밀번호가 올바르지 않습니다.' });
  res.setHeader('Set-Cookie', `sid=${makeToken()}; ${cookieFlags()}; Max-Age=${SESSION_MS / 1000}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `sid=; ${cookieFlags()}; Max-Age=0`);
  res.json({ ok: true });
});
app.get('/api/admin/me', requireAdmin, (_req, res) => res.json({ ok: true }));

app.put('/api/admin/password', requireAdmin, async (req, res) => {
  const { current, next } = req.body || {};
  if (!(await verifyAdminPassword(String(current || ''))))
    return res.status(400).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
  if (!next || String(next).length < 6) return res.status(400).json({ error: '새 비밀번호는 6자 이상이어야 합니다.' });
  await setSetting('admin_password', hashPassword(String(next)));
  res.json({ ok: true });
});

app.put('/api/admin/site', requireAdmin, async (req, res) => {
  const b = req.body || {}, m = b.menu || {};
  const item = (k, withUrl) => {
    const x = m[k] || {};
    const o = { label: str(x.label, 30) || DEFAULT_MENU[k].label, show: !!x.show };
    if (withUrl) o.url = str(x.url, 300).trim();
    return o;
  };
  const site = {
    logo: str(b.logo, 60), title: str(b.title, 60), notice: str(b.notice, 300),
    menu: { about: item('about'), intro: item('intro'), instagram: item('instagram', true), youtube: item('youtube', true) },
    nav: (Array.isArray(b.nav) ? b.nav : []).slice(0, 8)
      .map((n) => ({ label: str(n.label, 30), url: str(n.url || '#', 300) })).filter((n) => n.label),
  };
  await setSetting('site', site);
  res.json({ ...site, links: siteLinks(site) });
});

app.put('/api/admin/pages/:key', requireAdmin, async (req, res) => {
  if (!PAGE_KEYS.includes(req.params.key)) return res.status(404).json({ error: '없는 페이지입니다.' });
  const b = req.body || {};
  const page = {
    title: str(b.title, 80), intro: str(b.intro, 2000),
    blocks: (Array.isArray(b.blocks) ? b.blocks : []).slice(0, 30).map((x) => ({
      image: isOurImage(x.image) ? x.image : '',
      color: /^#[0-9a-fA-F]{6}$/.test(x.color || '') ? x.color : '',
      heading: str(x.heading, 120), text: str(x.text, 5000),
      link_label: str(x.link_label, 40), link_url: str(x.link_url, 300),
    })),
  };
  await setSetting('page_' + req.params.key, page);
  res.json(page);
});

app.post('/api/admin/upload', requireAdmin, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: '이미지 파일(png, jpg, gif, webp, 4MB 이하)만 올릴 수 있어요.' });
  res.json({ url: await storeImage(req.file) });
});

app.get('/api/admin/programs', requireAdmin, async (_req, res) => {
  res.json(await loadPrograms());
});

async function programFields(body, file) {
  const f = {
    title: str(body.title, 100).trim(),
    summary: str(body.summary, 200),
    event_date: str(body.event_date, 40),
    location: str(body.location, 100),
    description: str(body.description, 5000),
    color: /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : '#7aa0c8',
    capacity: Math.max(0, parseInt(body.capacity, 10) || 0),
    is_open: body.is_open === '1' || body.is_open === 'true',
    is_visible: !(body.is_visible === '0' || body.is_visible === 'false'),
    extra_question: str(body.extra_question, 200),
    form_url: /^https?:\/\//i.test(str(body.form_url, 500).trim()) ? str(body.form_url, 500).trim() : '',
    updated_at: new Date().toISOString(),
  };
  if (file) f.image = await storeImage(file);
  else if (body.remove_image === '1') f.image = '';
  return f;
}

app.post('/api/admin/programs', requireAdmin, upload.single('image'), async (req, res) => {
  if (!str(req.body?.title, 100).trim()) return res.status(400).json({ error: '제목을 입력해 주세요.' });
  const row = await q(sb.from('programs').insert(await programFields(req.body || {}, req.file)).select('id').single());
  res.json({ id: row.id });
});

app.put('/api/admin/programs/:id', requireAdmin, upload.single('image'), async (req, res) => {
  if (!str(req.body?.title, 100).trim()) return res.status(400).json({ error: '제목을 입력해 주세요.' });
  const rows = await q(sb.from('programs').update(await programFields(req.body || {}, req.file)).eq('id', toId(req.params.id)).select('id'));
  if (!rows.length) return res.status(404).json({ error: '없는 프로그램입니다.' });
  res.json({ ok: true });
});

app.patch('/api/admin/programs/:id/toggle', requireAdmin, async (req, res) => {
  const p = await q(sb.from('programs').select('is_open').eq('id', toId(req.params.id)).maybeSingle());
  if (!p) return res.status(404).json({ error: '없는 프로그램입니다.' });
  await q(sb.from('programs').update({ is_open: !p.is_open }).eq('id', toId(req.params.id)));
  res.json({ ok: true });
});

app.delete('/api/admin/programs/:id', requireAdmin, async (req, res) => {
  await q(sb.from('programs').delete().eq('id', toId(req.params.id))); // 신청자는 함께 삭제됨(cascade)
  res.json({ ok: true });
});

async function listApplications(programId, ascending) {
  const rows = await q(sb.from('applications').select('*').eq('program_id', programId).order('id', { ascending }));
  return rows.map((r) => ({ ...r, created_at: fmtTime(r.created_at) }));
}

app.get('/api/admin/programs/:id/applications', requireAdmin, async (req, res) => {
  res.json(await listApplications(toId(req.params.id), false));
});

app.delete('/api/admin/applications/:id', requireAdmin, async (req, res) => {
  await q(sb.from('applications').delete().eq('id', toId(req.params.id)));
  res.json({ ok: true });
});

// CSV 내보내기 (엑셀에서 한글이 깨지지 않도록 BOM 포함)
app.get('/api/admin/programs/:id/applications.csv', requireAdmin, async (req, res) => {
  const p = await q(sb.from('programs').select('title, extra_question').eq('id', toId(req.params.id)).maybeSingle());
  if (!p) return res.status(404).end();
  const rows = await listApplications(toId(req.params.id), true);
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // 엑셀 수식 주입 방지
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const header = ['번호', '이름', '연락처', '이메일', '인원', p.extra_question || '추가 답변', '메모', '신청일시'];
  const lines = [header.map(esc).join(',')].concat(
    rows.map((r, i) => [i + 1, r.name, r.phone, r.email, r.headcount, r.answer, r.memo, r.created_at].map(esc).join(','))
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="applications.csv"; filename*=UTF-8''${encodeURIComponent(`신청자_${p.title}.csv`)}`);
  res.send('﻿' + lines.join('\r\n'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  if (err instanceof multer.MulterError) return res.status(400).json({ error: '이미지는 4MB 이하만 올릴 수 있어요.' });
  res.status(500).json({ error: explain(err.message || '서버 오류') });
});

module.exports = app;

if (require.main === module && !process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`신청 사이트 실행 중: http://localhost:${PORT}  (관리자: http://localhost:${PORT}/admin)`));
}
