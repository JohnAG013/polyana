const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

// ═══════════════════════════════════════════════════════════
//  Поляна — единый сервер (v0.2.0)
// ═══════════════════════════════════════════════════════════

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'polyana_secret_change_me_in_production';
const ROOT = __dirname;
const DB_DIR = path.join(ROOT, 'database');
const DB_PATH = path.join(DB_DIR, 'polyana.db');
const UPLOADS_DIR = path.join(ROOT, 'uploads');

for (const dir of [DB_DIR, UPLOADS_DIR]) {
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir, { recursive: true }); }
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

// ═══════ Таблицы ═══════

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    nickname TEXT DEFAULT '',
    avatar_url TEXT DEFAULT '',
    status_text TEXT DEFAULT '',
    is_private INTEGER DEFAULT 0,
    last_seen DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
for (const [col, def] of [['role', "'user'"], ['nickname', "''"], ['avatar_url', "''"], ['status_text', "''"], ['is_private', '0'], ['last_seen', 'NULL']]) {
  if (!userCols.includes(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} TEXT DEFAULT ${def}`);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    user_email TEXT NOT NULL,
    user_nickname TEXT DEFAULT '',
    user_avatar_url TEXT DEFAULT '',
    text TEXT,
    media_url TEXT,
    media_type TEXT DEFAULT 'text',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

const postCols = db.prepare("PRAGMA table_info(posts)").all().map(c => c.name);
for (const [col, def] of [['user_nickname', "''"], ['user_avatar_url', "''"]]) {
  if (!postCols.includes(col)) db.exec(`ALTER TABLE posts ADD COLUMN ${col} TEXT DEFAULT ${def}`);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    user_email TEXT NOT NULL,
    user_nickname TEXT DEFAULT '',
    user_avatar_url TEXT DEFAULT '',
    text TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES posts(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

const commentCols = db.prepare("PRAGMA table_info(comments)").all().map(c => c.name);
for (const [col, def] of [['user_nickname', "''"], ['user_avatar_url', "''"]]) {
  if (!commentCols.includes(col)) db.exec(`ALTER TABLE comments ADD COLUMN ${col} TEXT DEFAULT ${def}`);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS friends (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    friend_id INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (friend_id) REFERENCES users(id)
  )
`);

// UNIQUE index для предотвращения дублей заявок в друзья
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_friends_pair ON friends(user_id, friend_id)`);

db.exec(`
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    from_user_id INTEGER,
    text TEXT NOT NULL,
    type TEXT DEFAULT 'info',
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

console.log('[db] Все таблицы готовы');

// Сид-аккаунт
(async () => {
  const count = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (count === 0) {
    const hash = await bcrypt.hash('12345', 10);
    db.prepare('INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)').run('admin@admin', hash, 'admin');
    console.log('[seed] admin@admin / 12345');
  }
})();

// ═══════ Фильтр мата (серверный) ═══════

function loadWordList(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf-8')
      .split('\n')
      .map(w => w.trim().toLowerCase())
      .filter(w => w.length > 0);
  } catch (e) {
    console.warn('[censor] Не удалось загрузить', filePath, e.message);
    return [];
  }
}

const MAT_ROOTS = [
  'хуй','хуя','хуе','хуи','хуё','хую','хуйн','хуек',
  'пизд','пиздь','пиздец','пизда','пиздюл',
  'ебл','еба','ебу','ебёт','ебаш','ебан','ебач','ебись','ебнут',
  'бля','блят','бляд','бляц','бляч','блять','бляха',
  'сука','суки','сукен','сучк','сучий',
  'пидор','пидорас','пидорок','пидр','пидрил',
  'ганд','гандон','гандин',
  'мудак','мудач','мудил','мудень',
  'дерьмо','дермо','дрисня','дрюч',
  'жопа','жопу','жопе','жопой','жопищ',
  'шлюх','шлюш','шлюха','шлюшка',
  'нах','наху','нахе','нахи','нахер',
  'говн','говно','говна','говнищ',
  'чмо','чмок','чмыр','чмош',
  'выблядок','выблядк',
  'дроч','дрочь','дрочк',
  'дебил','дебилк','дебилищ',
  'кретин','кретинк',
  'придурок','придурк',
  'манда','мандав','мандить',
  'ебал','ебаль','ебло','ебли',
  'заеб','заеби','заеба',
  'уеби','уеба','уебы',
  'обоср','обосс','заср','наср','выср','поср',
  'выперд','бздун','бздюх','пердун'
];

const CURSE_WORDS = loadWordList(path.join(ROOT, 'bad_ru_words', 'ru_curse_words.txt'));
const ABUSIVE_WORDS = loadWordList(path.join(ROOT, 'bad_ru_words', 'ru_abusive_words.txt'));
const EXCEPTION_WORDS = loadWordList(path.join(ROOT, 'bad_ru_words', 'ru_exception_words.txt'));

const ROOT_SET = MAT_ROOTS.filter(w => w.length >= 2);
const FULL_WORD_SET = new Set([...CURSE_WORDS, ...ABUSIVE_WORDS]);
const EXCEPTION_SET = new Set(EXCEPTION_WORDS);

console.log(`[censor] Загружено ${ROOT_SET.length} корней, ${FULL_WORD_SET.size} слов, ${EXCEPTION_SET.size} исключений`);

function censorText(text) {
  if (!text) return text;
  return text.replace(/[а-яА-ЯёЁa-zA-Z0-9_]+/g, (word) => {
    const lower = word.toLowerCase();
    if (EXCEPTION_SET.has(lower)) return word;
    if (FULL_WORD_SET.has(lower)) return `<span class="spoiler-mat">${word}</span>`;
    for (let i = 0; i < ROOT_SET.length; i++) {
      const root = ROOT_SET[i];
      if (lower === root || (root.length >= 3 && lower.startsWith(root))) {
        return `<span class="spoiler-mat">${word}</span>`;
      }
    }
    return word;
  });
}

// ═══════ Express ═══════

const app = express();

// Helmet — безопасные HTTP-заголовки
app.use(helmet({
  contentSecurityPolicy: false, // отключаем CSP чтобы не ломать inline-стили Google Fonts
  crossOriginEmbedderPolicy: false
}));

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

// ═══════ Rate Limiting ═══════

const generalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 минута
  max: 100,
  message: { error: 'Слишком много запросов. Подождите минуту.' },
  standardHeaders: true,
  legacyHeaders: false
});

const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Слишком много попыток. Подождите минуту.' },
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api/', generalLimiter);
app.use('/api/login', authLimiter);
app.use('/api/register', authLimiter);

// ═══════ JWT Middleware ═══════

function generateToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role || 'user' },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Не авторизован' });
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    // Обновляем last_seen
    db.prepare('UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?').run(decoded.id);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Токен недействителен' });
  }
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Доступ запрещён' });
    }
    next();
  });
}

// ═══════ Multer (с валидацией файлов) ═══════

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4', '.webm', '.mov']);
const ALLOWED_MIMETYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime'
]);

function sanitizeFilename(originalname) {
  // Убираем спецсимволы, оставляем буквы, цифры, дефис, точку
  const ext = path.extname(originalname).toLowerCase();
  const name = Date.now() + '-' + Math.random().toString(16).slice(2, 8);
  return name + ext;
}

function validateFile(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(new Error('Недопустимый тип файла: ' + ext), false);
  }
  if (!ALLOWED_MIMETYPES.has(file.mimetype)) {
    return cb(new Error('Недопустимый mimetype: ' + file.mimetype), false);
  }
  cb(null, true);
}

function makeStorage() {
  return multer.diskStorage({
    destination: (_r, _f, cb) => cb(null, UPLOADS_DIR),
    filename: (_r, file, cb) => cb(null, sanitizeFilename(file.originalname))
  });
}

const uploadMedia = multer({
  storage: makeStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: validateFile
});

const uploadAvatar = multer({
  storage: makeStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: validateFile
});

// Обработка ошибок multer
function handleMulterError(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Файл слишком большой' });
    }
    return res.status(400).json({ error: 'Ошибка загрузки файла' });
  }
  if (err) {
    return res.status(400).json({ error: err.message });
  }
  next();
}

// ═══════ Утилиты ═══════

function userObj(u) {
  const isOnline = u.last_seen && (Date.now() - new Date(u.last_seen + 'Z').getTime()) < 2 * 60 * 1000;
  return {
    id: u.id,
    email: u.email,
    role: u.role,
    nickname: u.nickname || '',
    avatar_url: u.avatar_url || '',
    status_text: u.status_text || '',
    is_private: u.is_private || 0,
    is_online: !!isOnline,
    created_at: u.created_at
  };
}

function addNotification(userId, fromUserId, text, type) {
  db.prepare('INSERT INTO notifications (user_id, from_user_id, text, type) VALUES (?, ?, ?, ?)').run(userId, fromUserId, text, type || 'info');
}

// ═══════ Авторизация ═══════

app.post('/api/register', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email и пароль обязательны' });
    if (password.length < 6) return res.status(400).json({ error: 'Минимум 6 символов' });
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'Email уже зарегистрирован' });
    const hash = await bcrypt.hash(password, 10);
    const r = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)').run(email, hash);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
    const token = generateToken(user);
    res.status(201).json({ message: 'OK', token, user: userObj(user) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email и пароль обязательны' });
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Неверный email или пароль' });
    db.prepare('UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);
    const token = generateToken(user);
    res.json({ message: 'OK', token, user: userObj(user) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/change-password', requireAuth, async (req, res) => {
  try {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) return res.status(400).json({ error: 'Все поля обязательны' });
    if (new_password.length < 6) return res.status(400).json({ error: 'Минимум 6 символов' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'Не найден' });
    if (!(await bcrypt.compare(old_password, user.password_hash))) return res.status(401).json({ error: 'Неверный пароль' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(new_password, 10), user.id);
    res.json({ message: 'Пароль обновлён' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Профиль ═══════

app.post('/api/profile/update', requireAuth, uploadAvatar.single('avatar'), handleMulterError, (req, res) => {
  try {
    const { nickname, status_text } = req.body;
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'Не найден' });
    const nn = (nickname !== undefined ? nickname : user.nickname) || '';
    const st = (status_text !== undefined ? censorText(status_text.trim()) : user.status_text) || '';
    let avUrl = user.avatar_url || '';
    if (req.file) {
      if (user.avatar_url) { const p = path.join(ROOT, user.avatar_url); if (fs.existsSync(p)) fs.unlinkSync(p); }
      avUrl = '/uploads/' + req.file.filename;
    }
    db.prepare('UPDATE users SET nickname = ?, status_text = ?, avatar_url = ? WHERE id = ?').run(nn, st, avUrl, user.id);
    res.json({ message: 'OK', user: userObj(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/profile/privacy', requireAuth, (req, res) => {
  try {
    const { is_private } = req.body;
    db.prepare('UPDATE users SET is_private = ? WHERE id = ?').run(is_private ? 1 : 0, req.user.id);
    res.json({ message: 'OK', is_private: is_private ? 1 : 0 });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.get('/api/users/:id', (req, res) => {
  try {
    const userId = Number(req.params.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!user) return res.status(404).json({ error: 'Не найден' });

    // Проверяем приватность: если профиль приватный и смотрит не владелец
    let requesterId = null;
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try { requesterId = jwt.verify(authHeader.slice(7), JWT_SECRET).id; } catch (_) {}
    }

    const isOwner = requesterId === userId;
    const isPrivate = user.is_private === 1;

    let posts = [];
    if (!isPrivate || isOwner) {
      posts = db.prepare('SELECT * FROM posts WHERE user_id = ? ORDER BY created_at DESC').all(userId);
      const gc = db.prepare('SELECT * FROM comments WHERE post_id = ? ORDER BY created_at ASC');
      for (const p of posts) p.comments = gc.all(p.id);
    }

    res.json({ user: userObj(user), posts, count: posts.length, is_private_hidden: isPrivate && !isOwner });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Посты ═══════

app.post('/api/posts/create', requireAuth, uploadMedia.single('media'), handleMulterError, (req, res) => {
  try {
    const { text } = req.body;
    if (!text && !req.file) return res.status(400).json({ error: 'Текст или файл' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'Не найден' });
    let mt = 'text', mu = null;
    if (req.file) { mt = req.file.mimetype.startsWith('image/') ? 'image' : req.file.mimetype.startsWith('video/') ? 'video' : 'text'; mu = '/uploads/' + req.file.filename; }
    const filteredText = text ? censorText(text) : null;
    const r = db.prepare('INSERT INTO posts (user_id, user_email, user_nickname, user_avatar_url, text, media_url, media_type) VALUES (?,?,?,?,?,?,?)')
      .run(user.id, user.email, user.nickname || '', user.avatar_url || '', filteredText, mu, mt);
    res.status(201).json({ message: 'OK', postId: r.lastInsertRowid });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.patch('/api/posts/:id', requireAuth, (req, res) => {
  try {
    const { text } = req.body;
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Не найден' });
    if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Нет прав' });
    const filteredText = censorText(text.trim()) || null;
    db.prepare('UPDATE posts SET text = ? WHERE id = ?').run(filteredText, post.id);
    res.json({ message: 'OK', post: db.prepare('SELECT * FROM posts WHERE id = ?').get(post.id) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  try {
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
    if (!post) return res.status(404).json({ error: 'Не найден' });
    if (post.user_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Нет прав' });
    if (post.media_url) { const fp = path.join(ROOT, post.media_url); if (fs.existsSync(fp)) fs.unlinkSync(fp); }
    db.prepare('DELETE FROM comments WHERE post_id = ?').run(post.id);
    db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
    res.json({ message: 'OK' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.get('/api/posts/feed', (_req, res) => {
  try {
    // Хронологическая лента — не показывать посты приватных пользователей
    const posts = db.prepare(`
      SELECT p.* FROM posts p
      JOIN users u ON p.user_id = u.id
      WHERE (u.is_private = 0 OR u.is_private = '0' OR u.is_private IS NULL OR u.is_private = '0.0')
      ORDER BY p.created_at DESC
      LIMIT 100
    `).all();
    const gc = db.prepare('SELECT * FROM comments WHERE post_id = ? ORDER BY created_at ASC');
    for (const p of posts) p.comments = gc.all(p.id);
    res.json({ posts, count: posts.length });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Комментарии ═══════

app.post('/api/comments/create', requireAuth, (req, res) => {
  try {
    const { post_id, text } = req.body;
    if (!post_id || !text || !text.trim()) return res.status(400).json({ error: 'Обязательны' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!user) return res.status(404).json({ error: 'Не найден' });
    if (!db.prepare('SELECT id FROM posts WHERE id = ?').get(Number(post_id))) return res.status(404).json({ error: 'Пост не найден' });
    const filteredText = censorText(text.trim());
    const r = db.prepare('INSERT INTO comments (post_id, user_id, user_email, user_nickname, user_avatar_url, text) VALUES (?,?,?,?,?,?)')
      .run(Number(post_id), user.id, user.email, user.nickname || '', user.avatar_url || '', filteredText);
    const comment = db.prepare('SELECT * FROM comments WHERE id = ?').get(r.lastInsertRowid);
    // Уведомление автору поста
    const post = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(Number(post_id));
    if (post && post.user_id !== user.id) {
      addNotification(post.user_id, user.id, (user.nickname || user.email) + ' прокомментировал ваш пост', 'comment');
    }
    res.status(201).json({ message: 'OK', comment });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.patch('/api/comments/:id', requireAuth, (req, res) => {
  try {
    const { text } = req.body;
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Не найден' });
    if (c.user_id !== req.user.id) return res.status(403).json({ error: 'Нет прав' });
    const filteredText = censorText(text.trim());
    db.prepare('UPDATE comments SET text = ? WHERE id = ?').run(filteredText, c.id);
    res.json({ message: 'OK', comment: db.prepare('SELECT * FROM comments WHERE id = ?').get(c.id) });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.delete('/api/comments/:id', requireAuth, (req, res) => {
  try {
    const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Не найден' });
    if (c.user_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Нет прав' });
    db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
    res.json({ message: 'OK' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.get('/api/comments/post/:id', (req, res) => {
  try {
    const comments = db.prepare('SELECT * FROM comments WHERE post_id = ? ORDER BY created_at ASC').all(Number(req.params.id));
    res.json({ comments, count: comments.length });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Друзья ═══════

// Отправить заявку
app.post('/api/friends/request', requireAuth, (req, res) => {
  try {
    const { friend_id } = req.body;
    if (!friend_id) return res.status(400).json({ error: 'friend_id обязателен' });
    if (req.user.id === Number(friend_id)) return res.status(400).json({ error: 'Нельзя добавить себя' });

    const existing = db.prepare('SELECT * FROM friends WHERE ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?))')
      .get(req.user.id, Number(friend_id), Number(friend_id), req.user.id);
    if (existing) return res.status(409).json({ error: 'Заявка уже есть', status: existing.status });

    db.prepare('INSERT INTO friends (user_id, friend_id, status) VALUES (?, ?, ?)').run(req.user.id, Number(friend_id), 'pending');
    const from = db.prepare('SELECT nickname, email FROM users WHERE id = ?').get(req.user.id);
    addNotification(Number(friend_id), req.user.id, (from.nickname || from.email) + ' хочет подружиться', 'friend_request');
    res.status(201).json({ message: 'Заявка отправлена' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// Принять заявку
app.post('/api/friends/accept', requireAuth, (req, res) => {
  try {
    const { friend_id } = req.body;
    const f = db.prepare('SELECT * FROM friends WHERE user_id = ? AND friend_id = ? AND status = ?')
      .get(Number(friend_id), req.user.id, 'pending');
    if (!f) return res.status(404).json({ error: 'Заявка не найдена' });
    db.prepare('UPDATE friends SET status = ? WHERE id = ?').run('accepted', f.id);
    const from = db.prepare('SELECT nickname, email FROM users WHERE id = ?').get(req.user.id);
    addNotification(Number(friend_id), req.user.id, (from.nickname || from.email) + ' принял вашу заявку', 'friend_accept');
    res.json({ message: 'Вы друзья!' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// Отклонить заявку
app.post('/api/friends/reject', requireAuth, (req, res) => {
  try {
    const { friend_id } = req.body;
    const f = db.prepare('SELECT * FROM friends WHERE user_id = ? AND friend_id = ? AND status = ?')
      .get(Number(friend_id), req.user.id, 'pending');
    if (!f) return res.status(404).json({ error: 'Заявка не найдена' });
    db.prepare('DELETE FROM friends WHERE id = ?').run(f.id);
    res.json({ message: 'Заявка отклонена' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// Удалить из друзей
app.post('/api/friends/remove', requireAuth, (req, res) => {
  try {
    const { friend_id } = req.body;
    db.prepare('DELETE FROM friends WHERE ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)) AND status = ?')
      .run(req.user.id, Number(friend_id), Number(friend_id), req.user.id, 'accepted');
    res.json({ message: 'OK' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// Статус дружбы между двумя юзерами
app.get('/api/friends/status', requireAuth, (req, res) => {
  try {
    const b = Number(req.query.friend_id);
    const f = db.prepare('SELECT * FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)').get(req.user.id, b, b, req.user.id);
    res.json({ status: f ? f.status : null, friendship_id: f ? f.id : null });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// Список друзей
app.get('/api/friends/list/:id', (req, res) => {
  try {
    const uid = Number(req.params.id);
    const rows = db.prepare(`
      SELECT f.*, 
        CASE WHEN f.user_id = ? THEN u2.id ELSE u1.id END as friend_uid,
        CASE WHEN f.user_id = ? THEN u2.email ELSE u1.email END as friend_email,
        CASE WHEN f.user_id = ? THEN u2.nickname ELSE u1.nickname END as friend_nickname,
        CASE WHEN f.user_id = ? THEN u2.avatar_url ELSE u1.avatar_url END as friend_avatar_url
      FROM friends f
      JOIN users u1 ON f.user_id = u1.id
      JOIN users u2 ON f.friend_id = u2.id
      WHERE (f.user_id = ? OR f.friend_id = ?) AND f.status = 'accepted'
    `).all(uid, uid, uid, uid, uid, uid);
    res.json({ friends: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Уведомления ═══════

app.get('/api/notifications/:userId', requireAuth, (req, res) => {
  try {
    if (req.user.id !== Number(req.params.userId)) return res.status(403).json({ error: 'Нет прав' });
    const notifs = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user.id);
    const unread = db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
    res.json({ notifications: notifs, unread });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

app.post('/api/notifications/read', requireAuth, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ message: 'OK' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Ошибка' }); }
});

// ═══════ Админ ═══════

app.get('/api/admin/users', requireAdmin, (_req, res) => {
  res.json({ users: db.prepare('SELECT id, email, role, nickname, avatar_url, created_at FROM users ORDER BY id').all() });
});

app.get('/api/admin/posts', requireAdmin, (_req, res) => {
  res.json({ posts: db.prepare('SELECT * FROM posts ORDER BY id DESC').all() });
});

app.delete('/api/admin/posts/:id', requireAdmin, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(Number(req.params.id));
  if (!post) return res.status(404).json({ error: 'Не найден' });
  if (post.media_url) { const fp = path.join(ROOT, post.media_url); if (fs.existsSync(fp)) fs.unlinkSync(fp); }
  db.prepare('DELETE FROM comments WHERE post_id = ?').run(post.id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
  res.json({ message: 'OK' });
});

app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'Не найден' });
  if (user.role === 'admin') return res.status(400).json({ error: 'Нельзя удалить админа' });
  const posts = db.prepare('SELECT media_url FROM posts WHERE user_id = ?').all(id);
  for (const p of posts) { if (p.media_url) { const fp = path.join(ROOT, p.media_url); if (fs.existsSync(fp)) fs.unlinkSync(fp); } }
  if (user.avatar_url) { const fp = path.join(ROOT, user.avatar_url); if (fs.existsSync(fp)) fs.unlinkSync(fp); }
  db.prepare('DELETE FROM comments WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM posts WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM friends WHERE user_id = ? OR friend_id = ?').run(id, id);
  db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ message: 'OK' });
});

// ═══════ Запуск ═══════

app.listen(PORT, () => {
  console.log('');
  console.log('  🌿 Поляна v0.2.0 запущена!');
  console.log(`  → http://localhost:${PORT}`);
  console.log('');
});

process.on('SIGINT', () => { db.close(); process.exit(0); });
