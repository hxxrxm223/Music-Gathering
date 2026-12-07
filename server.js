// 가벼운 프로그램 신청 사이트 서버 (Express + 내장 SQLite)
// 실행: npm install && npm start  → http://localhost:3000  (관리자: /admin)
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const { DatabaseSync } = require('node:sqlite');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- DB ----------
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    summary TEXT DEFAULT '',
    event_date TEXT DEFAULT '',
    location TEXT DEFAULT '',
    description TEXT DEFAULT '',
    image TEXT DEFAULT '',
    color TEXT DEFAULT '#7aa0c8',
    capacity INTEGER DEFAULT 0,
    is_open INTEGER DEFAULT 1,
    is_visible INTEGER DEFAULT 1,
    extra_question TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    headcount INTEGER DEFAULT 1,
    answer TEXT DEFAULT '',
    memo TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);
db.exec('PRAGMA foreign_keys = ON;');

const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value;
const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  const test = crypto.scryptSync(pw, salt, 32);
  const real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

// 기본 설정 / 샘플 데이터 (최초 1회)
if (!getSetting('site')) {
  setSetting('site', JSON.stringify({ logo: 'our place', title: 'gathering', notice: '', nav: [] }));
}

// ----- 사이트 설정 (상단 메뉴 포함) -----
const DEFAULT_MENU = {
  about: { label: '운영진 소개', show: true },
  intro: { label: '프로그램 소개', show: true },
  instagram: { label: 'Instagram', url: 'https://instagram.com', show: true },
  youtube: { label: 'Youtube', url: 'https://youtube.com', show: true },
};
const FIXED_LABELS = ['운영진 소개', '프로그램 소개', 'Instagram', 'Youtube'];
function getSite() {
  const site = JSON.parse(getSetting('site'));
  if (!site.menu) {
    // 이전 버전 설정을 새 형식으로 옮기기
    const old = site.nav || [];
    const find = (l) => old.find((n) => n.label.toLowerCase() === l.toLowerCase());
    site.menu = JSON.parse(JSON.stringify(DEFAULT_MENU));
    if (find('Instagram')) site.menu.instagram.url = find('Instagram').url;
    if (find('Youtube')) site.menu.youtube.url = find('Youtube').url;
    site.nav = old.filter((n) => !FIXED_LABELS.includes(n.label));
  }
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

// ----- 소개 페이지 (운영진 소개 / 프로그램 소개) -----
const PAGE_KEYS = ['about'];
const DEFAULT_PAGES = {
  about: { title: 'about us', intro: '함께 모이고, 이야기하고, 배우는 작은 공간을 만듭니다.', blocks: [
    { image: '', color: '#7aa0c8', heading: '우리는 이런 사람들이에요', text: '관리자 페이지 > 소개 페이지에서 이 내용을 바꿀 수 있어요.\n사진, 제목, 설명, 버튼 링크를 블록 단위로 추가해 보세요.', link_label: '', link_url: '' },
    { image: '', color: '#f2c4a8', heading: '운영진', text: '이름 · 역할\n이름 · 역할', link_label: '', link_url: '' },
    { image: '', color: '#2f5d50', heading: '문의 및 협업', text: '모임 제안, 공간 대관, 협업 문의는 언제든 편하게 연락 주세요.', link_label: '문의하기', link_url: 'mailto:hello@example.com' },
  ] },
  intro: { title: 'program', intro: '우리가 여는 모임들을 소개합니다.', blocks: [
    { image: '', color: '#e6d36b', heading: 'gathering', text: '주제가 있는 작은 모임. 매달 새로운 프로그램이 열려요.', link_label: '진행 중인 프로그램 보기', link_url: '/' },
    { image: '', color: '#7aa0c8', heading: '클래스', text: '함께 배우고 만드는 시간입니다.', link_label: '', link_url: '' },
  ] },
};
const getPage = (k) => JSON.parse(getSetting('page_' + k) || 'null') || DEFAULT_PAGES[k];
const str = (v, n) => String(v ?? '').slice(0, n);

if (!getSetting('admin_password')) {
  const initial = process.env.ADMIN_PASSWORD || 'admin1234';
  setSetting('admin_password', hashPassword(initial));
  console.log(`[안내] 관리자 초기 비밀번호: ${initial}  (로그인 후 꼭 변경하세요)`);
}
if (db.prepare('SELECT COUNT(*) c FROM programs').get().c === 0) {
  const ins = db.prepare(`INSERT INTO programs (title, summary, event_date, location, description, color, capacity, is_open, extra_question)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  ins.run('아침 7시 조찬모임', '새로운 사람들과 여는 아침', '2026-12-20 07:00', '시내 작은 카페',
    '따뜻한 아침을 먹으며 이야기를 나누는 모임입니다.\n편하게 오세요.', '#7aa0c8', 12, 1, '모임에서 나누고 싶은 이야기가 있나요?');
  ins.run('연말 회고 워크숍', '한 해를 정리하는 커뮤니티 프로그램', '2026-12-27 16:00', '라운지 2층',
    '올해를 정리하고 새해를 준비하는 커뮤니티 프로그램입니다.', '#f2c4a8', 20, 1, '');
  ins.run('겨울 필사 클럽', '매주 한 권, 함께 쓰는 시간', '2027-01-08 19:30', '온라인 (Zoom)',
    '좋아하는 문장을 함께 필사합니다.', '#2f5d50', 15, 1, '최근 읽은 책을 알려주세요.');
  ins.run('연말 보드게임 나잇', '마감된 프로그램 예시', '2026-12-13 19:00', '라운지 1층',
    '보드게임과 함께하는 연말 저녁.', '#e6d36b', 8, 0, '');
}

// ---------- 앱 ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/uploads', express.static(UPLOAD_DIR));

// 간단한 세션 (메모리, 서버 재시작 시 다시 로그인)
const sessions = new Map();
const SESSION_MS = 1000 * 60 * 60 * 12;
function readCookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function requireAdmin(req, res, next) {
  const token = readCookie(req, 'sid');
  const exp = token && sessions.get(token);
  if (!exp || exp < Date.now()) return res.status(401).json({ error: '로그인이 필요합니다.' });
  next();
}

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, Date.now() + '-' + crypto.randomBytes(4).toString('hex') + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|gif|webp)$/.test(file.mimetype)),
});

const PROGRAM_SELECT = `
  SELECT p.*, COALESCE(SUM(a.headcount),0) AS applied, COUNT(a.id) AS application_count
  FROM programs p LEFT JOIN applications a ON a.program_id = p.id`;

function publicProgram(p) {
  const remaining = p.capacity > 0 ? Math.max(0, p.capacity - p.applied) : null;
  const status = !p.is_open ? 'closed' : remaining === 0 ? 'full' : 'open';
  return {
    id: p.id, title: p.title, summary: p.summary, event_date: p.event_date, location: p.location,
    description: p.description, image: p.image, color: p.color, capacity: p.capacity,
    remaining, status, extra_question: p.extra_question, updated_at: p.updated_at,
  };
}

// ----- 공개 API -----
app.get('/api/site', (_req, res) => { const site = getSite(); res.json({ ...site, links: siteLinks(site) }); });

app.get('/intro', (_req, res) => res.redirect('/'));
app.get('/about', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'page.html')));
app.get('/api/pages/:key', (req, res) => {
  if (!PAGE_KEYS.includes(req.params.key)) return res.status(404).json({ error: '없는 페이지입니다.' });
  res.json(getPage(req.params.key));
});

app.get('/api/programs', (_req, res) => {
  const rows = db.prepare(`${PROGRAM_SELECT} WHERE p.is_visible = 1 GROUP BY p.id ORDER BY p.updated_at DESC`).all();
  res.json(rows.map(publicProgram));
});

app.get('/api/programs/:id', (req, res) => {
  const p = db.prepare(`${PROGRAM_SELECT} WHERE p.id = ? AND p.is_visible = 1 GROUP BY p.id`).get(req.params.id);
  if (!p) return res.status(404).json({ error: '프로그램을 찾을 수 없습니다.' });
  res.json(publicProgram(p));
});

app.post('/api/programs/:id/apply', (req, res) => {
  const p = db.prepare(`${PROGRAM_SELECT} WHERE p.id = ? AND p.is_visible = 1 GROUP BY p.id`).get(req.params.id);
  if (!p) return res.status(404).json({ error: '프로그램을 찾을 수 없습니다.' });
  const info = publicProgram(p);
  if (info.status === 'closed') return res.status(400).json({ error: '신청이 마감된 프로그램입니다.' });

  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 50);
  const phone = String(b.phone || '').trim().slice(0, 30);
  const email = String(b.email || '').trim().slice(0, 100);
  const headcount = Math.min(Math.max(parseInt(b.headcount, 10) || 1, 1), 10);
  if (!name || !phone) return res.status(400).json({ error: '이름과 연락처는 필수입니다.' });
  if (!b.agree) return res.status(400).json({ error: '개인정보 수집에 동의해 주세요.' });
  if (info.remaining !== null && headcount > info.remaining)
    return res.status(400).json({ error: `남은 자리가 ${info.remaining}명입니다.` });

  db.prepare(`INSERT INTO applications (program_id, name, phone, email, headcount, answer, memo) VALUES (?,?,?,?,?,?,?)`)
    .run(p.id, name, phone, email, headcount, String(b.answer || '').slice(0, 1000), String(b.memo || '').slice(0, 1000));
  res.json({ ok: true });
});

// ----- 관리자 API -----
app.post('/api/admin/login', (req, res) => {
  if (!checkPassword(String(req.body?.password || ''), getSetting('admin_password')))
    return res.status(401).json({ error: '비밀번호가 올바르지 않습니다.' });
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => {
  sessions.delete(readCookie(req, 'sid'));
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/admin/me', requireAdmin, (_req, res) => res.json({ ok: true }));

app.put('/api/admin/password', requireAdmin, (req, res) => {
  const { current, next } = req.body || {};
  if (!checkPassword(String(current || ''), getSetting('admin_password')))
    return res.status(400).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
  if (!next || String(next).length < 6) return res.status(400).json({ error: '새 비밀번호는 6자 이상이어야 합니다.' });
  setSetting('admin_password', hashPassword(String(next)));
  res.json({ ok: true });
});

app.put('/api/admin/site', requireAdmin, (req, res) => {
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
  setSetting('site', JSON.stringify(site));
  res.json({ ...site, links: siteLinks(site) });
});

app.put('/api/admin/pages/:key', requireAdmin, (req, res) => {
  if (!PAGE_KEYS.includes(req.params.key)) return res.status(404).json({ error: '없는 페이지입니다.' });
  const b = req.body || {};
  const page = {
    title: str(b.title, 80), intro: str(b.intro, 2000),
    blocks: (Array.isArray(b.blocks) ? b.blocks : []).slice(0, 30).map((x) => ({
      image: /^\/uploads\/[\w.-]+$/.test(x.image || '') ? x.image : '',
      color: /^#[0-9a-fA-F]{6}$/.test(x.color || '') ? x.color : '',
      heading: str(x.heading, 120), text: str(x.text, 5000),
      link_label: str(x.link_label, 40), link_url: str(x.link_url, 300),
    })),
  };
  setSetting('page_' + req.params.key, JSON.stringify(page));
  res.json(page);
});

app.post('/api/admin/upload', requireAdmin, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '이미지 파일(png, jpg, gif, webp)만 올릴 수 있어요.' });
  res.json({ url: '/uploads/' + req.file.filename });
});

app.get('/api/admin/programs', requireAdmin, (_req, res) => {
  res.json(db.prepare(`${PROGRAM_SELECT} GROUP BY p.id ORDER BY p.updated_at DESC`).all());
});

function programFields(body, file) {
  const f = {
    title: String(body.title || '').trim().slice(0, 100),
    summary: String(body.summary || '').slice(0, 200),
    event_date: String(body.event_date || '').slice(0, 40),
    location: String(body.location || '').slice(0, 100),
    description: String(body.description || '').slice(0, 5000),
    color: /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : '#7aa0c8',
    capacity: Math.max(0, parseInt(body.capacity, 10) || 0),
    is_open: body.is_open === '1' || body.is_open === 'true' || body.is_open === true ? 1 : 0,
    is_visible: body.is_visible === '0' || body.is_visible === 'false' || body.is_visible === false ? 0 : 1,
    extra_question: String(body.extra_question || '').slice(0, 200),
  };
  if (file) f.image = '/uploads/' + file.filename;
  else if (body.remove_image === '1') f.image = '';
  return f;
}

app.post('/api/admin/programs', requireAdmin, upload.single('image'), (req, res) => {
  const f = programFields(req.body, req.file);
  if (!f.title) return res.status(400).json({ error: '제목을 입력해 주세요.' });
  const keys = Object.keys(f);
  const r = db.prepare(`INSERT INTO programs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => f[k]));
  res.json({ id: Number(r.lastInsertRowid) });
});

app.put('/api/admin/programs/:id', requireAdmin, upload.single('image'), (req, res) => {
  const f = programFields(req.body, req.file);
  if (!f.title) return res.status(400).json({ error: '제목을 입력해 주세요.' });
  const keys = Object.keys(f);
  const r = db.prepare(`UPDATE programs SET ${keys.map((k) => k + '=?').join(',')}, updated_at=datetime('now','localtime') WHERE id=?`)
    .run(...keys.map((k) => f[k]), req.params.id);
  if (!r.changes) return res.status(404).json({ error: '없는 프로그램입니다.' });
  res.json({ ok: true });
});

app.patch('/api/admin/programs/:id/toggle', requireAdmin, (req, res) => {
  db.prepare(`UPDATE programs SET is_open = 1 - is_open WHERE id=?`).run(req.params.id);
  res.json({ ok: true });
});

app.delete('/api/admin/programs/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM applications WHERE program_id=?').run(req.params.id);
  db.prepare('DELETE FROM programs WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/programs/:id/applications', requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM applications WHERE program_id=? ORDER BY id DESC').all(req.params.id));
});

app.delete('/api/admin/applications/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM applications WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// CSV 내보내기 (엑셀에서 한글이 깨지지 않도록 BOM 포함)
app.get('/api/admin/programs/:id/applications.csv', requireAdmin, (req, res) => {
  const p = db.prepare('SELECT * FROM programs WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).end();
  const rows = db.prepare('SELECT * FROM applications WHERE program_id=? ORDER BY id').all(req.params.id);
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // 엑셀 수식 주입 방지
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const header = ['번호', '이름', '연락처', '이메일', '인원', p.extra_question || '추가 답변', '메모', '신청일시'];
  const lines = [header.map(esc).join(',')].concat(
    rows.map((r, i) => [i + 1, r.name, r.phone, r.email, r.headcount, r.answer, r.memo, r.created_at].map(esc).join(','))
  );
  const fname = encodeURIComponent(`신청자_${p.title}.csv`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="applications.csv"; filename*=UTF-8''${fname}`);
  res.send('﻿' + lines.join('\r\n'));
});

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '서버 오류' });
});

app.listen(PORT, () => console.log(`신청 사이트 실행 중: http://localhost:${PORT}  (관리자: http://localhost:${PORT}/admin)`));
