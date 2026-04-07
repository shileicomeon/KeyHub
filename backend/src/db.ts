import fs from 'node:fs'
import path from 'node:path'

import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'
import dayjs from 'dayjs'
import { customAlphabet } from 'nanoid'

const dataDir = path.join(process.cwd(), 'data')
const dbPath = path.join(dataDir, 'keyhub.sqlite')

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true })
}

export const db = new Database(dbPath)
db.pragma('journal_mode = WAL')

const now = () => dayjs().format('YYYY-MM-DD HH:mm:ss')
const codeNano = customAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 16)

function createSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      merchant_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS merchants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_no TEXT NOT NULL UNIQUE,
      merchant_name TEXT NOT NULL,
      status TEXT NOT NULL,
      plan_type TEXT NOT NULL,
      contact_name TEXT,
      contact_phone TEXT,
      contact_email TEXT,
      ip_whitelist TEXT,
      callback_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      project_name TEXT NOT NULL,
      project_code TEXT NOT NULL,
      project_type TEXT NOT NULL,
      status TEXT NOT NULL,
      callback_url TEXT,
      description TEXT,
      redeem_mode TEXT NOT NULL DEFAULT 'one_time',
      verify_mode TEXT NOT NULL DEFAULT 'strict',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(merchant_id, project_code)
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      product_code TEXT NOT NULL,
      entitlement_type TEXT NOT NULL,
      entitlement_value TEXT,
      valid_mode TEXT NOT NULL DEFAULT 'relative_days',
      valid_days INTEGER,
      fixed_expire_at TEXT,
      max_use_count INTEGER NOT NULL DEFAULT 1,
      max_device_count INTEGER NOT NULL DEFAULT 1,
      bind_user_required INTEGER NOT NULL DEFAULT 0,
      bind_device_required INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(project_id, product_code)
    );

    CREATE TABLE IF NOT EXISTS code_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_no TEXT NOT NULL UNIQUE,
      merchant_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      batch_name TEXT NOT NULL,
      source_type TEXT NOT NULL,
      total_count INTEGER NOT NULL,
      available_count INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activation_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      batch_id INTEGER NOT NULL,
      merchant_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      source_type TEXT NOT NULL,
      assigned_order_no TEXT,
      assigned_channel_id TEXT,
      expire_at TEXT,
      redeemed_at TEXT,
      redeemed_user_id TEXT,
      redeemed_device_id TEXT,
      use_count INTEGER NOT NULL DEFAULT 0,
      max_use_count INTEGER NOT NULL DEFAULT 1,
      metadata TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      external_order_no TEXT NOT NULL,
      merchant_id INTEGER NOT NULL,
      project_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      user_id TEXT,
      quantity INTEGER NOT NULL,
      allocated_code_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      total_amount REAL DEFAULT 0,
      callback_status TEXT NOT NULL DEFAULT 'pending',
      callback_retry_count INTEGER NOT NULL DEFAULT 0,
      request_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(external_order_no, merchant_id)
    );

    CREATE TABLE IF NOT EXISTS order_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      code_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(order_id, code_id)
    );

    CREATE TABLE IF NOT EXISTS code_usages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_id INTEGER NOT NULL,
      order_id INTEGER,
      user_id TEXT,
      device_id TEXT,
      action_type TEXT NOT NULL,
      result TEXT NOT NULL,
      request_ip TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      app_name TEXT NOT NULL,
      api_key TEXT NOT NULL UNIQUE,
      api_secret TEXT NOT NULL,
      status TEXT NOT NULL,
      rate_limit INTEGER NOT NULL DEFAULT 60,
      ip_whitelist TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      channel_name TEXT NOT NULL,
      channel_code TEXT NOT NULL,
      contact_name TEXT,
      status TEXT NOT NULL,
      inventory_limit INTEGER NOT NULL DEFAULT 0,
      price_config TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(merchant_id, channel_code)
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      callback_url TEXT NOT NULL,
      sign_secret TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER,
      api_client_id INTEGER,
      request_id TEXT NOT NULL,
      path TEXT NOT NULL,
      method TEXT NOT NULL,
      request_body TEXT,
      response_body TEXT,
      ip TEXT,
      status_code INTEGER,
      duration_ms INTEGER,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER,
      operator_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      before_data TEXT,
      after_data TEXT,
      ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhook_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      callback_url TEXT,
      payload TEXT,
      status TEXT NOT NULL,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_nonces (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      api_client_id INTEGER NOT NULL,
      nonce TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(api_client_id, nonce)
    );

    CREATE INDEX IF NOT EXISTS idx_codes_status ON activation_codes(project_id, product_id, status);
    CREATE INDEX IF NOT EXISTS idx_codes_batch ON activation_codes(batch_id);
    CREATE INDEX IF NOT EXISTS idx_codes_redeemed_user ON activation_codes(redeemed_user_id);
    CREATE INDEX IF NOT EXISTS idx_codes_redeemed_device ON activation_codes(redeemed_device_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(project_id, product_id, status);
    CREATE INDEX IF NOT EXISTS idx_api_logs_path ON api_logs(path);
    CREATE INDEX IF NOT EXISTS idx_api_logs_request_id ON api_logs(request_id);
    CREATE INDEX IF NOT EXISTS idx_api_logs_merchant_created ON api_logs(merchant_id, created_at);
  `)
}

function seedData() {
  const existingUser = db.prepare('SELECT id FROM users WHERE account = ?').get('admin') as { id: number } | undefined
  if (existingUser) return

  const createdAt = now()
  const passwordHash = bcrypt.hashSync('KeyHub@2026', 10)

  const merchant = db.prepare(`
    INSERT INTO merchants (merchant_no, merchant_name, status, plan_type, contact_name, contact_phone, contact_email, ip_whitelist, callback_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run('M100001', 'KeyHub 官方商户', 'active', 'enterprise', 'Admin', '13800000000', 'admin@keyhub.local', '', '', createdAt, createdAt)

  const merchantId = Number(merchant.lastInsertRowid)

  db.prepare(`
    INSERT INTO users (account, password_hash, role, merchant_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run('admin', passwordHash, 'super_admin', merchantId, 'active', createdAt, createdAt)
}

createSchema()
seedData()

export function getDbPath() {
  return dbPath
}

export function getNow() {
  return now()
}
