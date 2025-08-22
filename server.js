// server.js  (ESM)
// package.json'da: { "type": "module" }

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { nanoid } from 'nanoid';
import validUrl from 'valid-url';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

const app = express();

// ---- Middlewares ----
app.use(express.json());
app.use(helmet());               // Helmet v7: CSP default kapalı, CDN engel yok
app.use(cors());                 // Lokal geliştirme için açık
const limiter = rateLimit({ windowMs: 60_000, max: 120 });
app.use(limiter);

app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// Statik dashboard (public/)
app.use(express.static(path.join(__dirname, 'public')));

// (Opsiyonel) Admin token
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const protect = (req, res, next) => {
  if (!ADMIN_TOKEN) return next(); // dev mod: korumasız
  if (req.get('x-admin-token') === ADMIN_TOKEN) return next();
  return res.status(401).json({ error: 'unauthorized' });
};

// ---- DB ----
const db = await open({
  filename: path.join(__dirname, 'db.sqlite'),
  driver: sqlite3.Database
});

await db.exec(`
CREATE TABLE IF NOT EXISTS links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT UNIQUE NOT NULL,
  url        TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  hits       INTEGER NOT NULL DEFAULT 0
);
`);

// ---- Health ----
app.get('/health', (_req, res) => res.json({ ok: true }));

// ---- API (önce bunlar) ----

// Kısalt (customCode destekli)
app.post('/shorten', protect, async (req, res) => {
  try {
    const { url, customCode } = req.body || {};
    if (!url || !validUrl.isWebUri(url)) {
      return res.status(400).json({ error: 'Geçersiz URL' });
    }

    // Custom code verilmemişse aynı URL için mevcut kısa kodu döndür
    if (!customCode) {
      const exists = await db.get('SELECT code FROM links WHERE url = ?', url);
      if (exists) {
        return res.json({ code: exists.code, short: `${req.protocol}://${req.get('host')}/${exists.code}` });
      }
    }

    // Custom code validasyon
    if (customCode) {
      if (!/^[A-Za-z0-9_-]{3,30}$/.test(customCode)) {
        return res.status(400).json({ error: 'Geçersiz custom code' });
      }
      const existCode = await db.get('SELECT 1 FROM links WHERE code = ?', customCode);
      if (existCode) return res.status(409).json({ error: 'Code zaten kullanılıyor' });
    }

    const code = (customCode || nanoid(7)).toLowerCase();
    await db.run('INSERT INTO links (code, url) VALUES (?, ?)', code, url);

    return res.status(201).json({ code, short: `${req.protocol}://${req.get('host')}/${code}` });
  } catch (err) {
    console.error('POST /shorten error:', err);
    return res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// Liste (son 50)
app.get('/api/list', protect, async (_req, res) => {
  try {
    const rows = await db.all(
      'SELECT code, url, hits, created_at FROM links ORDER BY id DESC LIMIT 50'
    );
    res.json(rows);
  } catch (err) {
    console.error('GET /api/list error:', err);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// Sil
app.delete('/api/links/:code', protect, async (req, res) => {
  try {
    const { code } = req.params;
    const row = await db.get('SELECT id FROM links WHERE code = ?', code);
    if (!row) return res.status(404).json({ error: 'Bulunamadı' });
    await db.run('DELETE FROM links WHERE code = ?', code);
    res.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/links/:code error:', err);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
});

// ---- Redirect (en sonda) ----
app.get('/:code', async (req, res, next) => {
  try {
    const { code } = req.params;

    // '/api/...' isteklerini bu rota yutmasın
    if (code === 'api') return next();

    const row = await db.get('SELECT url FROM links WHERE code = ?', code);
    if (!row) return res.status(404).send('Bulunamadı');

    // hit sayısını atomik artır
    await db.run('UPDATE links SET hits = hits + 1 WHERE code = ?', code);
    return res.redirect(row.url);
  } catch (err) {
    console.error('GET /:code error:', err);
    return res.status(500).send('Sunucu hatası');
  }
});

// ---- 404 ----
app.use((req, res) => {
  console.warn('404:', req.method, req.url);
  res.status(404).json({ error: 'Not found', path: req.url });
});

// ---- START ----
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`URL shortener http://localhost:${PORT}`));
