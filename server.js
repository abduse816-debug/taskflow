require('dotenv').config();

const express = require('express');
const mysql = require('mysql2/promise');
const session = require('express-session');
const { rateLimit } = require('express-rate-limit');
const { promisify } = require('node:util');
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const path = require('node:path');

const app = express();
app.set('trust proxy', 1);
const port = Number(process.env.PORT) || 3000;
const dbHost = String(process.env.DB_HOST || 'localhost').trim();
const dbPort = dbHost === 'mysql-3371711c-abduse816-d8d1.l.aivencloud.com'
  ? 26713
  : Number(process.env.DB_PORT) || 3306;
const dbOptions = {
  host: dbHost,
  port: dbPort,
  database: String(process.env.DB_NAME || 'taskflow').trim(),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  ssl: process.env.DB_SSL_CA
    ? { ca: process.env.DB_SSL_CA }
    : undefined,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
};
console.log('Database target:', {
  host: dbOptions.host,
  port: dbOptions.port,
  database: dbOptions.database,
  sslConfigured: Boolean(dbOptions.ssl?.ca),
});
const db = mysql.createPool(dbOptions);
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || Buffer.byteLength(sessionSecret) < 32) {
  throw new Error('SESSION_SECRET must be at least 32 characters. Add a random secret to your .env file.');
}

class MysqlSessionStore extends session.Store {
  get(sessionId, callback) {
    db.execute('SELECT expires, data FROM sessions WHERE session_id=?', [sessionId])
      .then(([rows]) => {
        if (!rows.length) return callback(null, null);
        if (Number(rows[0].expires) * 1000 <= Date.now()) {
          this.destroy(sessionId, () => callback(null, null));
          return;
        }
        callback(null, JSON.parse(rows[0].data));
      })
      .catch(callback);
  }

  set(sessionId, value, callback = () => {}) {
    const expires = value.cookie?.expires ? Math.floor(new Date(value.cookie.expires).getTime() / 1000) : Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
    db.execute(
      `INSERT INTO sessions (session_id,expires,data) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE expires=VALUES(expires),data=VALUES(data)`,
      [sessionId, expires, JSON.stringify(value)],
    ).then(() => callback()).catch(callback);
  }

  touch(sessionId, value, callback = () => {}) {
    const expires = value.cookie?.expires ? Math.floor(new Date(value.cookie.expires).getTime() / 1000) : Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
    db.execute('UPDATE sessions SET expires=? WHERE session_id=?', [expires, sessionId])
      .then(() => callback()).catch(callback);
  }

  destroy(sessionId, callback = () => {}) {
    db.execute('DELETE FROM sessions WHERE session_id=?', [sessionId])
      .then(() => callback()).catch(callback);
  }
}
const sessionStore = new MysqlSessionStore();
const sessionCleanup = setInterval(() => {
  db.execute('DELETE FROM sessions WHERE expires <= ?', [Math.floor(Date.now() / 1000)]).catch(error => console.error('Session cleanup failed:', error.message));
}, 60 * 60 * 1000);
sessionCleanup.unref();

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(session({
  name: 'taskflow.sid',
  secret: sessionSecret,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));

app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/styles.css', (_req, res) => res.sendFile(path.join(__dirname, 'styles.css')));
app.get('/app.js', (_req, res) => res.sendFile(path.join(__dirname, 'app.js')));

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const parseJson = value => Array.isArray(value) ? value : JSON.parse(value || '[]');
const toDateTime = value => value ? new Date(value).toISOString().slice(0, 23).replace('T', ' ') : null;
const userFromEmail = email => {
  const local = email.split('@')[0].split('+')[0];
  const words = local.replace(/[._-]+/g, ' ').trim();
  return (words || local).replace(/\b\p{L}/gu, letter => letter.toUpperCase()).slice(0, 60);
};
const publicUser = user => ({ id: user.id, email: user.email, name: user.display_name, color: user.color });

function mapTask(row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    completed: Boolean(row.completed),
    completedAt: row.completed_at,
    dueDate: row.due_date || '',
    dueTime: row.due_time ? row.due_time.slice(0, 5) : '',
    priority: row.priority,
    projectId: row.project_id || '',
    tags: parseJson(row.tags),
    subtasks: parseJson(row.subtasks),
    reminder: Boolean(row.reminder),
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
  };
}

function cleanTask(body = {}) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 140) throw Object.assign(new Error('Task title must be 1 to 140 characters.'), { status: 400 });
  if (!['low', 'medium', 'high'].includes(body.priority)) throw Object.assign(new Error('Invalid task priority.'), { status: 400 });
  return {
    title,
    description: typeof body.description === 'string' ? body.description.trim() : '',
    completed: Boolean(body.completed),
    completedAt: toDateTime(body.completedAt),
    dueDate: body.dueDate || null,
    dueTime: body.dueTime || null,
    priority: body.priority,
    projectId: body.projectId || null,
    tags: JSON.stringify(Array.isArray(body.tags) ? body.tags : []),
    subtasks: JSON.stringify(Array.isArray(body.subtasks) ? body.subtasks : []),
    reminder: Boolean(body.reminder),
    createdAt: toDateTime(body.createdAt) || new Date().toISOString().slice(0, 23).replace('T', ' '),
    deletedAt: toDateTime(body.deletedAt),
  };
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Sign in to use your TaskFlow account.' });
  next();
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
}

function setSessionUser(req, user) {
  return new Promise((resolve, reject) => {
    req.session.user = publicUser(user);
    req.session.save(error => error ? reject(error) : resolve());
  });
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt}$${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  try {
    const [algorithm, n, r, p, salt, hex] = stored.split('$');
    if (algorithm !== 'scrypt' || !salt || !hex) return false;
    const expected = Buffer.from(hex, 'hex');
    const actual = await scryptAsync(password, salt, expected.length, {
      N: Number(n), r: Number(r), p: Number(p), maxmem: 256 * 1024 * 1024,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a little before trying again.' },
});
app.use('/api/auth/signup', authLimiter);
app.use('/api/auth/signin', authLimiter);

app.get('/api/auth/me', (req, res) => res.json({ user: req.session.user || null }));

app.post('/api/auth/signup', async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (email.length > 254 || !emailPattern.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 12 || password.length > 128) return res.status(400).json({ error: 'Use a password between 12 and 128 characters.' });

  let connection;
  try {
    const passwordHash = await hashPassword(password);
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [result] = await connection.execute(
      'INSERT INTO users (email, display_name, password_hash, color) VALUES (?, ?, ?, ?)',
      [email, userFromEmail(email), passwordHash, '#4F46E5'],
    );
    const [[{ totalUsers }]] = await connection.query('SELECT COUNT(*) AS totalUsers FROM users');
    if (Number(totalUsers) === 1) {
      await connection.execute('UPDATE tasks SET owner_id=? WHERE owner_id IS NULL', [result.insertId]);
    }
    await connection.commit();
    const user = { id: result.insertId, email, display_name: userFromEmail(email), color: '#4F46E5' };
    await regenerateSession(req);
    await setSessionUser(req, user);
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    if (connection) await connection.rollback().catch(() => {});
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    next(error);
  } finally { connection?.release(); }
});

app.post('/api/auth/signin', async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!emailPattern.test(email) || !password || password.length > 128) return res.status(401).json({ error: 'Email or password is incorrect.' });
  try {
    const [[user]] = await db.execute('SELECT id,email,display_name,color,password_hash FROM users WHERE email=?', [email]);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }
    await regenerateSession(req);
    await setSessionUser(req, user);
    res.json({ user: publicUser(user) });
  } catch (error) { next(error); }
});

app.post('/api/auth/signout', requireAuth, (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie('taskflow.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.json({ ok: true });
  });
});

function dateOffset(amount) {
  const date = new Date();
  date.setDate(date.getDate() + amount);
  return date.toLocaleDateString('en-CA');
}

function previewTasks() {
  const now = new Date();
  return [
    { id: 'preview-1', title: 'Plan this week', description: 'Add your priorities and deadlines.', completed: false, completedAt: null, dueDate: dateOffset(0), dueTime: '', priority: 'high', projectId: 'work', tags: ['planning'], subtasks: [], reminder: false, createdAt: now.toISOString(), deletedAt: null },
    { id: 'preview-2', title: 'Read a chapter', description: 'Make a little progress on your current book.', completed: false, completedAt: null, dueDate: dateOffset(2), dueTime: '', priority: 'low', projectId: 'learning', tags: ['reading'], subtasks: [], reminder: false, createdAt: now.toISOString(), deletedAt: null },
    { id: 'preview-3', title: 'Take a short walk', description: '', completed: true, completedAt: now.toISOString(), dueDate: '', dueTime: '', priority: 'medium', projectId: 'health', tags: ['wellbeing'], subtasks: [], reminder: false, createdAt: now.toISOString(), deletedAt: null },
  ];
}

app.get('/api/bootstrap', async (req, res, next) => {
  try {
    const [projects] = await db.query('SELECT id, name, color FROM projects ORDER BY name');
    if (!req.session.user) {
      return res.json({ isAuthenticated: false, user: null, tasks: previewTasks(), projects });
    }
    const [taskRows] = await db.execute('SELECT * FROM tasks WHERE owner_id=? ORDER BY created_at DESC', [req.session.user.id]);
    res.json({ isAuthenticated: true, user: req.session.user, tasks: taskRows.map(mapTask), projects });
  } catch (error) { next(error); }
});

app.post('/api/tasks', requireAuth, async (req, res, next) => {
  try {
    const task = cleanTask(req.body);
    if (!req.body.id) return res.status(400).json({ error: 'Task id is required.' });
    await db.execute(
      `INSERT INTO tasks (id,owner_id,title,description,completed,completed_at,due_date,due_time,priority,project_id,tags,subtasks,reminder,created_at,deleted_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [req.body.id, req.session.user.id, task.title, task.description, task.completed, task.completedAt, task.dueDate, task.dueTime, task.priority, task.projectId, task.tags, task.subtasks, task.reminder, task.createdAt, task.deletedAt],
    );
    const [[row]] = await db.execute('SELECT * FROM tasks WHERE id=? AND owner_id=?', [req.body.id, req.session.user.id]);
    res.status(201).json(mapTask(row));
  } catch (error) { next(error); }
});

app.put('/api/tasks/:id', requireAuth, async (req, res, next) => {
  try {
    const task = cleanTask(req.body);
    const [result] = await db.execute(
      `UPDATE tasks SET title=?,description=?,completed=?,completed_at=?,due_date=?,due_time=?,priority=?,project_id=?,tags=?,subtasks=?,reminder=?,deleted_at=? WHERE id=? AND owner_id=?`,
      [task.title, task.description, task.completed, task.completedAt, task.dueDate, task.dueTime, task.priority, task.projectId, task.tags, task.subtasks, task.reminder, task.deletedAt, req.params.id, req.session.user.id],
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Task not found.' });
    const [[row]] = await db.execute('SELECT * FROM tasks WHERE id=? AND owner_id=?', [req.params.id, req.session.user.id]);
    res.json(mapTask(row));
  } catch (error) { next(error); }
});

app.delete('/api/tasks/:id', requireAuth, async (req, res, next) => {
  try {
    const [result] = await db.execute('DELETE FROM tasks WHERE id=? AND owner_id=?', [req.params.id, req.session.user.id]);
    if (!result.affectedRows) return res.status(404).json({ error: 'Task not found.' });
    res.status(204).end();
  } catch (error) { next(error); }
});

app.put('/api/profile', requireAuth, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const color = String(req.body.color || '#4F46E5');
    if (!name || name.length > 60) return res.status(400).json({ error: 'Name must be 1 to 60 characters.' });
    if (!/^#[0-9a-f]{6}$/i.test(color)) return res.status(400).json({ error: 'Choose a valid avatar color.' });
    await db.execute('UPDATE users SET display_name=?, color=? WHERE id=?', [name, color, req.session.user.id]);
    req.session.user = { ...req.session.user, name, color };
    res.json(req.session.user);
  } catch (error) { next(error); }
});

app.post('/api/reset', requireAuth, async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute('DELETE FROM tasks WHERE owner_id=?', [req.session.user.id]);
    const name = userFromEmail(req.session.user.email);
    await connection.execute('UPDATE users SET display_name=?, color=? WHERE id=?', [name, '#4F46E5', req.session.user.id]);
    req.session.user = { ...req.session.user, name, color: '#4F46E5' };
    await connection.commit();
    res.json({ ok: true });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use((error, _req, res, _next) => {
  console.error('TaskFlow request error:', {
    message: error.message,
    code: error.code,
    errno: error.errno,
    syscall: error.syscall,
    address: error.address,
    port: error.port,
  });
  const status = error.status || (error.code === 'ER_NO_REFERENCED_ROW_2' ? 400 : 500);
  res.status(status).json({ error: status === 500 ? 'Server error. Check the server terminal.' : error.message });
});

const server = app.listen(port, () => console.log(`TaskFlow is running at http://localhost:${port}`));
process.on('SIGINT', () => server.close(async () => {
  clearInterval(sessionCleanup);
  await db.end();
  process.exit(0);
}));
