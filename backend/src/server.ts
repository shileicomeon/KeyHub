import crypto from 'node:crypto'

import bcrypt from 'bcryptjs'
import cors from 'cors'
import dayjs from 'dayjs'
import express, { type NextFunction, type Request, type Response } from 'express'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import { customAlphabet } from 'nanoid'
import { parse } from 'csv-parse/sync'
import { z } from 'zod'

import { db, getDbPath, getNow } from './db.js'

const app = express()
const upload = multer()
const port = Number(process.env.PORT || 3001)
const jwtSecret = process.env.KEYHUB_JWT_SECRET || 'keyhub-admin-secret'
const orderNano = customAlphabet('0123456789ABCDEFGHJKLMNPQRSTUVWXYZ', 14)
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const errorCatalog: Record<number, { error: string; message: string; hint: string }> = {
  4000001: { error: 'INVALID_PARAMS', message: '请求参数格式不正确', hint: '检查必填字段、字段类型和 JSON 结构' },
  4000002: { error: 'MISSING_REQUIRED_FIELD', message: '缺少必填字段', hint: '补齐接口文档要求的字段后重试' },
  4000003: { error: 'INVALID_SIGN', message: '签名校验失败', hint: '确认签名串顺序、时间戳、nonce 和 body 原文完全一致' },
  4000004: { error: 'INVALID_TIMESTAMP', message: '时间戳无效或已过期', hint: '使用当前 Unix 秒级时间戳，误差控制在 5 分钟内' },
  4000005: { error: 'DUPLICATE_NONCE', message: 'nonce 已被使用', hint: '每次请求使用新的随机 nonce' },
  4000006: { error: 'NO_PERMISSION', message: '没有权限访问该资源', hint: '检查 API Client 状态、角色权限或接口授权范围' },
  4000007: { error: 'IP_NOT_ALLOWED', message: '请求 IP 不在白名单内', hint: '将当前请求 IP 加入白名单后再调用' },
  4101001: { error: 'CODE_NOT_FOUND', message: '激活码不存在', hint: '确认激活码是否输入正确，是否属于当前项目' },
  4101003: { error: 'CODE_EXPIRED', message: '激活码已过期', hint: '更换新的激活码或检查产品有效期规则' },
  4101004: { error: 'CODE_FROZEN', message: '激活码已被冻结', hint: '联系平台管理员解冻后再使用' },
  4101005: { error: 'CODE_INVALIDATED', message: '激活码已作废', hint: '该激活码已不可用，请更换其他激活码' },
  4101006: { error: 'PROJECT_OR_PRODUCT_MISMATCH', message: '激活码不属于当前项目或产品', hint: '确认 project_code、product_code 与激活码归属一致' },
  4101007: { error: 'USE_COUNT_EXCEEDED', message: '激活码使用次数已达上限', hint: '更换新的激活码或确认产品是否支持多次使用' },
  4101008: { error: 'DEVICE_NOT_MATCH', message: '绑定设备不匹配', hint: '使用首次激活绑定的设备继续操作' },
  4101009: { error: 'USER_NOT_MATCH', message: '绑定账号不匹配', hint: '使用首次激活绑定的账号继续操作' },
  4201001: { error: 'ORDER_NOT_FOUND', message: '订单不存在', hint: '确认 order_no 或 external_order_no 是否正确' },
  4201003: { error: 'NO_AVAILABLE_INVENTORY', message: '当前没有可分配的激活码库存', hint: '先生成或导入激活码，再重新发码' },
  4201004: { error: 'ALLOCATE_FAILED', message: '分配激活码失败', hint: '稍后重试，如持续失败请检查库存和订单状态' },
}

type JwtUser = {
  id: number
  account: string
  role: string
  merchantId: number | null
}

type RequestWithAuth = Request & {
  auth?: JwtUser
  requestId?: string
  apiClient?: { id: number; merchant_id: number; api_key: string; api_secret: string; rate_limit: number; ip_whitelist: string | null }
}

const rateBucket = new Map<string, { minute: string; count: number }>()

app.use(cors())
app.use(express.json({ limit: '2mb' }))

function signAdminToken(user: JwtUser) {
  return jwt.sign(user, jwtSecret, { expiresIn: '7d' })
}

function generateRequestId() {
  return `req_${crypto.randomBytes(6).toString('hex')}`
}

function generateOrderNo() {
  return `KH${dayjs().format('YYYYMMDDHHmmss')}${orderNano().slice(0, 4)}`
}

function generateBatchNo() {
  return `BATCH${dayjs().format('YYYYMMDDHHmmss')}${orderNano().slice(0, 4)}`
}

function generateCode(prefix = 'VIP', length = 12, segments = [4, 4]) {
  const raw = Array.from({ length }, () => codeAlphabet[Math.floor(Math.random() * codeAlphabet.length)]).join('')
  const parts: string[] = []
  let cursor = 0
  segments.forEach((size) => {
    parts.push(raw.slice(cursor, cursor + size))
    cursor += size
  })
  if (cursor < raw.length) parts.push(raw.slice(cursor))
  return [prefix, ...parts.filter(Boolean)].join('-')
}

function safeJson(value: unknown) {
  return JSON.stringify(value ?? null)
}

function parseJson<T>(value: string | null) {
  if (!value) return null as T | null
  return JSON.parse(value) as T
}

function audit(operatorId: number | null, operatorRole: string, action: string, targetType: string, targetId: string, beforeData: unknown, afterData: unknown, ip?: string) {
  db.prepare(`
    INSERT INTO audit_logs (operator_id, operator_role, action, target_type, target_id, before_data, after_data, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(operatorId, operatorRole, action, targetType, targetId, safeJson(beforeData), safeJson(afterData), ip, getNow())
}

function issueApiLog(req: RequestWithAuth, statusCode: number, durationMs: number, responseBody: unknown) {
  db.prepare(`
    INSERT INTO api_logs (merchant_id, api_client_id, request_id, path, method, request_body, response_body, ip, status_code, duration_ms, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    req.apiClient?.merchant_id ?? null,
    req.apiClient?.id ?? null,
    req.requestId ?? generateRequestId(),
    req.path,
    req.method,
    safeJson(req.body),
    safeJson(responseBody),
    req.ip,
    statusCode,
    durationMs,
    getNow(),
  )
}

function formatError(code: number, fallbackMessage?: string, requestId?: string, details?: unknown) {
  const meta = errorCatalog[code]
  const payload: Record<string, unknown> = {
    code,
    message: fallbackMessage || meta?.message || '请求失败',
  }
  if (requestId) payload.request_id = requestId
  if (meta?.error) payload.error = meta.error
  if (meta?.hint) payload.hint = meta.hint
  if (details !== undefined) payload.details = details
  return payload
}

function getMerchantByProjectCode(projectCode: string) {
  return db.prepare(`
    SELECT p.*, m.merchant_no, m.merchant_name
    FROM projects p
    JOIN merchants m ON m.id = p.merchant_id
    WHERE p.project_code = ?
  `).get(projectCode) as Record<string, unknown> | undefined
}

function getProductByCode(projectId: number, productCode: string) {
  return db.prepare(`
    SELECT * FROM products WHERE project_id = ? AND product_code = ?
  `).get(projectId, productCode) as Record<string, unknown> | undefined
}

function authAdmin(req: RequestWithAuth, res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
  if (!token) {
    return res.status(401).json({ code: 4010001, message: 'unauthorized' })
  }

  try {
    req.auth = jwt.verify(token, jwtSecret) as JwtUser
    return next()
  } catch {
    return res.status(401).json({ code: 4010002, message: 'token invalid' })
  }
}

function requireRoles(...roles: string[]) {
  return (req: RequestWithAuth, res: Response, next: NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({ code: 4010001, message: 'unauthorized' })
    }
    if (!roles.includes(req.auth.role)) {
      return res.status(403).json({ code: 4000006, message: 'permission denied' })
    }
    return next()
  }
}

function authOpenApi(req: RequestWithAuth, res: Response, next: NextFunction) {
  const startedAt = Date.now()
  req.requestId = generateRequestId()
  const requestIp = req.ip ?? ''

  const apiKey = String(req.headers['x-api-key'] || '')
  const timestamp = String(req.headers['x-timestamp'] || '')
  const nonce = String(req.headers['x-nonce'] || '')
  const sign = String(req.headers['x-sign'] || '')

  const fail = (statusCode: number, code: number, message: string) => {
    const responseBody = formatError(code, message, req.requestId)
    issueApiLog(req, statusCode, Date.now() - startedAt, responseBody)
    return res.status(statusCode).json(responseBody)
  }

  if (!apiKey || !timestamp || !nonce || !sign) {
    return fail(400, 4000002, 'missing required headers')
  }

  const apiClient = db.prepare('SELECT * FROM api_clients WHERE api_key = ? AND status = ?').get(apiKey, 'active') as RequestWithAuth['apiClient'] | undefined
  if (!apiClient) {
    return fail(401, 4000006, 'api client not found')
  }

  const tsNumber = Number(timestamp)
  if (!Number.isFinite(tsNumber) || Math.abs(Date.now() - tsNumber * 1000) > 5 * 60 * 1000) {
    return fail(400, 4000004, 'timestamp invalid')
  }

  const whitelist = (apiClient.ip_whitelist || '').split(',').map((item) => item.trim()).filter(Boolean)
  if (whitelist.length > 0 && !whitelist.includes(requestIp)) {
    return fail(403, 4000007, 'ip not allowed')
  }

  try {
    db.prepare('INSERT INTO api_nonces (api_client_id, nonce, created_at) VALUES (?, ?, ?)').run(apiClient.id, nonce, getNow())
  } catch {
    return fail(400, 4000005, 'nonce duplicated')
  }

  const bucketKey = `${apiClient.id}:${dayjs().format('YYYYMMDDHHmm')}`
  const bucket = rateBucket.get(bucketKey) || { minute: dayjs().format('YYYYMMDDHHmm'), count: 0 }
  bucket.count += 1
  rateBucket.set(bucketKey, bucket)
  if (bucket.count > apiClient.rate_limit) {
    return fail(429, 4000006, 'rate limit exceeded')
  }

  const rawBody = JSON.stringify(req.body ?? {})
  const signString = `${req.method.toUpperCase()}${req.path}${timestamp}${nonce}${rawBody}`
  const expectedSign = crypto.createHmac('sha256', apiClient.api_secret).update(signString).digest('hex')
  if (expectedSign !== sign) {
    return fail(401, 4000003, 'invalid sign')
  }

  req.apiClient = apiClient

  res.on('finish', () => {
    if (res.headersSent) {
      return
    }
  })

  const originalJson = res.json.bind(res)
  res.json = ((body: unknown) => {
    issueApiLog(req, res.statusCode, Date.now() - startedAt, body)
    return originalJson(body)
  }) as typeof res.json

  return next()
}

function getDashboardSummary() {
  const today = dayjs().format('YYYY-MM-DD')
  const todayOrders = db.prepare("SELECT COUNT(*) AS count FROM orders WHERE created_at LIKE ?").get(`${today}%`) as { count: number }
  const todayRedeems = db.prepare("SELECT COUNT(*) AS count FROM code_usages WHERE action_type = 'redeem' AND created_at LIKE ?").get(`${today}%`) as { count: number }
  const available = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE status = 'available'").get() as { count: number }
  const apiCount = db.prepare("SELECT COUNT(*) AS count FROM api_logs WHERE created_at LIKE ?").get(`${today}%`) as { count: number }
  return [
    { label: '今日发码', value: String(todayOrders.count), delta: '实时' },
    { label: '今日核销', value: String(todayRedeems.count), delta: '实时' },
    { label: '可用库存', value: String(available.count), delta: 'available' },
    { label: 'API 请求量', value: String(apiCount.count), delta: 'today' },
  ]
}

function listCodes(where = '', params: unknown[] = []) {
  return db.prepare(`
    SELECT c.*, b.batch_no, p.project_name, pd.product_name
    FROM activation_codes c
    JOIN code_batches b ON b.id = c.batch_id
    JOIN projects p ON p.id = c.project_id
    JOIN products pd ON pd.id = c.product_id
    ${where}
    ORDER BY c.id DESC
  `).all(...params) as Record<string, unknown>[]
}

function computeExpireAt(product: Record<string, unknown>) {
  if (product.valid_mode === 'fixed') {
    return String(product.fixed_expire_at || '')
  }
  if (product.valid_days) {
    return dayjs().add(Number(product.valid_days), 'day').format('YYYY-MM-DD HH:mm:ss')
  }
  return null
}

function verifyCode(projectCode: string, activationCode: string, userId?: string, deviceId?: string) {
  const project = getMerchantByProjectCode(projectCode)
  if (!project) return { ok: false, code: 4101006, message: 'project not found' }

  const codeRow = db.prepare(`
    SELECT c.*, p.product_name, p.product_code, p.entitlement_type, p.entitlement_value,
           p.valid_mode, p.valid_days, p.fixed_expire_at, p.bind_user_required, p.bind_device_required
    FROM activation_codes c
    JOIN products p ON p.id = c.product_id
    WHERE c.code = ? AND c.project_id = ?
  `).get(activationCode, project.id) as Record<string, unknown> | undefined

  if (!codeRow) return { ok: false, code: 4101001, message: 'activation code not found' }
  if (codeRow.status === 'frozen') return { ok: false, code: 4101004, message: 'activation code frozen' }
  if (codeRow.status === 'invalidated') return { ok: false, code: 4101005, message: 'activation code invalidated' }
  if (codeRow.expire_at && dayjs(String(codeRow.expire_at)).isBefore(dayjs())) return { ok: false, code: 4101003, message: 'activation code expired' }
  if (Number(codeRow.use_count) >= Number(codeRow.max_use_count)) return { ok: false, code: 4101007, message: 'exceed max use count' }
  if (codeRow.redeemed_user_id && userId && String(codeRow.redeemed_user_id) !== userId) return { ok: false, code: 4101009, message: 'user not match' }
  if (codeRow.redeemed_device_id && deviceId && String(codeRow.redeemed_device_id) !== deviceId) return { ok: false, code: 4101008, message: 'device not match' }
  if (Number(codeRow.bind_user_required) === 1 && !userId) return { ok: false, code: 4000002, message: 'user_id required' }
  if (Number(codeRow.bind_device_required) === 1 && !deviceId) return { ok: false, code: 4000002, message: 'device_id required' }
  return { ok: true, project, codeRow }
}

function redeemCodeCore(codeRow: Record<string, unknown>, userId?: string, deviceId?: string, metadata?: unknown, requestIp?: string) {
  const currentUse = Number(codeRow.use_count)
  const maxUse = Number(codeRow.max_use_count)
  const newUseCount = currentUse + 1
  const finalStatus = newUseCount >= maxUse ? 'redeemed' : 'verified'
  const expireAt = codeRow.expire_at || computeExpireAt(codeRow)
  db.prepare(`
    UPDATE activation_codes
    SET status = ?, redeemed_at = ?, redeemed_user_id = COALESCE(redeemed_user_id, ?), redeemed_device_id = COALESCE(redeemed_device_id, ?), use_count = ?, expire_at = ?, updated_at = ?
    WHERE id = ?
  `).run(finalStatus, getNow(), userId ?? null, deviceId ?? null, newUseCount, expireAt, getNow(), codeRow.id)
  db.prepare(`
    INSERT INTO code_usages (code_id, order_id, user_id, device_id, action_type, result, request_ip, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(codeRow.id, null, userId ?? null, deviceId ?? null, 'redeem', 'success', requestIp ?? null, safeJson(metadata), getNow())
  return {
    success: true,
    status: finalStatus,
    expire_at: expireAt,
    remain_use_count: Math.max(maxUse - newUseCount, 0),
    entitlement: {
      product_name: codeRow.product_name,
      entitlement_type: codeRow.entitlement_type,
      entitlement_value: codeRow.entitlement_value,
    },
  }
}

function allocateCodesForOrder(req: RequestWithAuth, merchant: Record<string, unknown>, project: Record<string, unknown>, product: Record<string, unknown>, payload: { external_order_no: string; user_id?: string; quantity: number; total_amount?: number }) {
  const existingOrder = db.prepare('SELECT * FROM orders WHERE external_order_no = ? AND merchant_id = ?').get(payload.external_order_no, merchant.id) as Record<string, unknown> | undefined
  if (existingOrder) {
    const codes = db.prepare(`
      SELECT c.code FROM order_codes oc
      JOIN activation_codes c ON c.id = oc.code_id
      WHERE oc.order_id = ?
    `).all(existingOrder.id).map((item: any) => item.code)
    return {
      orderNo: String(existingOrder.order_no),
      codes,
      status: String(existingOrder.status),
      existing: true,
    }
  }

  const tx = db.transaction(() => {
    const availableCodes = db.prepare(`
      SELECT * FROM activation_codes
      WHERE project_id = ? AND product_id = ? AND status = 'available'
      ORDER BY id ASC
      LIMIT ?
    `).all(project.id, product.id, payload.quantity) as Record<string, unknown>[]

    if (availableCodes.length < payload.quantity) {
      throw new Error('NO_INVENTORY')
    }

    const createdAt = getNow()
    const orderNo = generateOrderNo()
    const order = db.prepare(`
      INSERT INTO orders (order_no, external_order_no, merchant_id, project_id, product_id, user_id, quantity, allocated_code_count, status, total_amount, callback_status, request_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(orderNo, payload.external_order_no, merchant.id, project.id, product.id, payload.user_id ?? null, payload.quantity, payload.quantity, 'code_allocated', payload.total_amount ?? 0, 'pending', req.requestId, createdAt, createdAt)
    const orderId = Number(order.lastInsertRowid)

    const linkStmt = db.prepare('INSERT INTO order_codes (order_id, code_id, created_at) VALUES (?, ?, ?)')
    const updateCode = db.prepare("UPDATE activation_codes SET status = 'allocated', assigned_order_no = ?, updated_at = ? WHERE id = ?")
    availableCodes.forEach((code) => {
      updateCode.run(orderNo, createdAt, code.id)
      linkStmt.run(orderId, code.id, createdAt)
    })
    audit(null, 'open_api', 'allocate_codes', 'order', String(orderId), null, { orderNo, quantity: payload.quantity }, req.ip)
    return { orderNo, codes: availableCodes.map((item) => item.code), status: 'code_allocated', existing: false }
  })

  return tx()
}

app.get('/api/health', (_req, res) => {
  res.json({ code: 0, message: 'success', data: { dbPath: getDbPath() } })
})

app.post('/api/admin/auth/login', (req, res) => {
  const schema = z.object({ account: z.string().min(1), password: z.string().min(1) })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  }

  const user = db.prepare('SELECT * FROM users WHERE account = ? AND status = ?').get(parsed.data.account, 'active') as Record<string, unknown> | undefined
  if (!user || !bcrypt.compareSync(parsed.data.password, String(user.password_hash))) {
    return res.status(401).json({ code: 4010003, message: 'account or password invalid' })
  }

  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(getNow(), getNow(), user.id)
  const payload = { id: Number(user.id), account: String(user.account), role: String(user.role), merchantId: user.merchant_id ? Number(user.merchant_id) : null }
  const token = signAdminToken(payload)

  return res.json({ code: 0, message: 'success', data: { token, user: payload } })
})

app.get('/api/admin/auth/me', authAdmin, (req: RequestWithAuth, res) => {
  res.json({ code: 0, message: 'success', data: req.auth })
})

app.get('/api/admin/dashboard', authAdmin, (_req, res) => {
  res.json({ code: 0, message: 'success', data: getDashboardSummary() })
})

app.get('/api/admin/users', authAdmin, requireRoles('super_admin'), (_req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.account, u.role, u.status, u.last_login_at, u.created_at, m.merchant_name
    FROM users u
    LEFT JOIN merchants m ON m.id = u.merchant_id
    ORDER BY u.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/users', authAdmin, requireRoles('super_admin'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    account: z.string().min(3),
    password: z.string().min(6),
    role: z.enum(['super_admin', 'operator', 'viewer']),
    merchantId: z.number().int().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const createdAt = getNow()
  const passwordHash = bcrypt.hashSync(parsed.data.password, 10)
  const merchantId = parsed.data.merchantId ?? req.auth?.merchantId ?? 1
  const result = db.prepare(`
    INSERT INTO users (account, password_hash, role, merchant_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(parsed.data.account, passwordHash, parsed.data.role, merchantId, 'active', createdAt, createdAt)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_user', 'user', String(result.lastInsertRowid), null, { ...parsed.data, password: '***' }, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid) } })
})

app.get('/api/admin/merchants', authAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM merchants ORDER BY id DESC').all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/projects', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT p.*, m.merchant_name,
      (SELECT COUNT(*) FROM activation_codes c WHERE c.project_id = p.id AND c.status = 'available') AS inventory
    FROM projects p
    JOIN merchants m ON m.id = p.merchant_id
    ORDER BY p.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/projects', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    merchantId: z.number().int().optional(),
    projectName: z.string().min(2),
    projectCode: z.string().min(2),
    projectType: z.string().min(2),
    description: z.string().optional().default(''),
    redeemMode: z.string().optional().default('one_time'),
    verifyMode: z.string().optional().default('strict'),
    callbackUrl: z.string().optional().default(''),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const createdAt = getNow()
  const merchantId = parsed.data.merchantId ?? req.auth?.merchantId ?? 1
  const result = db.prepare(`
    INSERT INTO projects (merchant_id, project_name, project_code, project_type, status, callback_url, description, redeem_mode, verify_mode, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(merchantId, parsed.data.projectName, parsed.data.projectCode, parsed.data.projectType, 'active', parsed.data.callbackUrl, parsed.data.description, parsed.data.redeemMode, parsed.data.verifyMode, createdAt, createdAt)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_project', 'project', String(result.lastInsertRowid), null, parsed.data, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid) } })
})

app.put('/api/admin/projects/:id', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const projectId = String(req.params.id)
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId)
  if (!row) return res.status(404).json({ code: 4040001, message: 'project not found' })
  const schema = z.object({
    projectName: z.string().min(2),
    projectType: z.string().min(2),
    status: z.string().min(2),
    description: z.string().default(''),
    callbackUrl: z.string().default(''),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  db.prepare(`
    UPDATE projects SET project_name = ?, project_type = ?, status = ?, description = ?, callback_url = ?, updated_at = ? WHERE id = ?
  `).run(parsed.data.projectName, parsed.data.projectType, parsed.data.status, parsed.data.description, parsed.data.callbackUrl, getNow(), projectId)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'update_project', 'project', projectId, row, parsed.data, req.ip)
  res.json({ code: 0, message: 'success' })
})

app.get('/api/admin/products', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT pd.*, p.project_name, p.project_code
    FROM products pd
    JOIN projects p ON p.id = pd.project_id
    ORDER BY pd.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/products', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    projectId: z.number().int(),
    productName: z.string().min(2),
    productCode: z.string().min(2),
    entitlementType: z.string().min(2),
    entitlementValue: z.string().default(''),
    validMode: z.enum(['relative_days', 'fixed']).default('relative_days'),
    validDays: z.number().int().nullable().optional(),
    fixedExpireAt: z.string().nullable().optional(),
    maxUseCount: z.number().int().default(1),
    maxDeviceCount: z.number().int().default(1),
    bindUserRequired: z.boolean().default(false),
    bindDeviceRequired: z.boolean().default(false),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const createdAt = getNow()
  const result = db.prepare(`
    INSERT INTO products (project_id, product_name, product_code, entitlement_type, entitlement_value, valid_mode, valid_days, fixed_expire_at, max_use_count, max_device_count, bind_user_required, bind_device_required, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    parsed.data.projectId,
    parsed.data.productName,
    parsed.data.productCode,
    parsed.data.entitlementType,
    parsed.data.entitlementValue,
    parsed.data.validMode,
    parsed.data.validDays ?? null,
    parsed.data.fixedExpireAt ?? null,
    parsed.data.maxUseCount,
    parsed.data.maxDeviceCount,
    parsed.data.bindUserRequired ? 1 : 0,
    parsed.data.bindDeviceRequired ? 1 : 0,
    createdAt,
    createdAt,
  )
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_product', 'product', String(result.lastInsertRowid), null, parsed.data, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid) } })
})

app.post('/api/admin/codes/generate', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    projectId: z.number().int(),
    productId: z.number().int(),
    count: z.number().int().min(1).max(5000),
    prefix: z.string().default('VIP'),
    batchName: z.string().default('手动生成批次'),
    length: z.number().int().min(4).max(20).default(8),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(parsed.data.projectId) as Record<string, unknown> | undefined
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(parsed.data.productId) as Record<string, unknown> | undefined
  if (!project || !product) return res.status(404).json({ code: 4040001, message: 'project or product not found' })

  const createdAt = getNow()
  const batchNo = generateBatchNo()
  const batch = db.prepare(`
    INSERT INTO code_batches (batch_no, merchant_id, project_id, product_id, batch_name, source_type, total_count, available_count, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(batchNo, project.merchant_id, parsed.data.projectId, parsed.data.productId, parsed.data.batchName, 'generated', parsed.data.count, parsed.data.count, 'active', req.auth?.id ?? null, createdAt)
  const batchId = Number(batch.lastInsertRowid)

  const tx = db.transaction(() => {
    const insertCode = db.prepare(`
      INSERT INTO activation_codes (code, batch_id, merchant_id, project_id, product_id, status, source_type, expire_at, max_use_count, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const codes: string[] = []
    while (codes.length < parsed.data.count) {
      const code = generateCode(parsed.data.prefix, parsed.data.length)
      try {
        insertCode.run(code, batchId, project.merchant_id, parsed.data.projectId, parsed.data.productId, 'available', 'generated', product.fixed_expire_at || null, product.max_use_count, safeJson({ prefix: parsed.data.prefix }), createdAt, createdAt)
        codes.push(code)
      } catch {
        continue
      }
    }
    return codes
  })

  const codes = tx()
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'generate_codes', 'batch', String(batchId), null, { ...parsed.data, batchNo, count: codes.length }, req.ip)
  res.json({ code: 0, message: 'success', data: { batchId, batchNo, codes } })
})

app.post('/api/admin/codes/import', authAdmin, requireRoles('super_admin', 'operator'), upload.single('file'), (req: RequestWithAuth, res) => {
  const projectId = Number(req.body.projectId)
  const productId = Number(req.body.productId)
  const batchName = String(req.body.batchName || '导入批次')
  let codes: string[] = []
  if (req.file?.buffer) {
    const records = parse(req.file.buffer, { columns: true, skip_empty_lines: true }) as Array<Record<string, string>>
    codes = records.map((item) => item.code || item.activation_code || '').filter(Boolean)
  } else if (Array.isArray(req.body.codes)) {
    codes = req.body.codes
  } else if (typeof req.body.codes === 'string') {
    codes = req.body.codes.split(/\r?\n|,/).map((item: string) => item.trim()).filter(Boolean)
  }
  if (!projectId || !productId || codes.length === 0) {
    return res.status(400).json({ code: 4000002, message: 'projectId, productId and codes are required' })
  }
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as Record<string, unknown> | undefined
  if (!project || !product) return res.status(404).json({ code: 4040001, message: 'project or product not found' })

  const createdAt = getNow()
  const uniqueCodes = Array.from(new Set(codes))
  const batchNo = generateBatchNo()
  const batch = db.prepare(`
    INSERT INTO code_batches (batch_no, merchant_id, project_id, product_id, batch_name, source_type, total_count, available_count, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(batchNo, project.merchant_id, projectId, productId, batchName, 'imported', uniqueCodes.length, 0, 'active', req.auth?.id ?? null, createdAt)
  const batchId = Number(batch.lastInsertRowid)

  const insertCode = db.prepare(`
    INSERT INTO activation_codes (code, batch_id, merchant_id, project_id, product_id, status, source_type, expire_at, max_use_count, metadata, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  let successCount = 0
  uniqueCodes.forEach((code) => {
    try {
      insertCode.run(code, batchId, project.merchant_id, projectId, productId, 'available', 'imported', product.fixed_expire_at || null, product.max_use_count, safeJson({ imported: true }), createdAt, createdAt)
      successCount += 1
    } catch {
      // ignore duplicate
    }
  })
  db.prepare('UPDATE code_batches SET available_count = ?, total_count = ? WHERE id = ?').run(successCount, successCount, batchId)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'import_codes', 'batch', String(batchId), null, { projectId, productId, successCount }, req.ip)
  res.json({ code: 0, message: 'success', data: { batchId, batchNo, successCount } })
})

app.get('/api/admin/codes', authAdmin, (req, res) => {
  const conditions: string[] = []
  const params: unknown[] = []
  if (req.query.projectId) {
    conditions.push('c.project_id = ?')
    params.push(Number(req.query.projectId))
  }
  if (req.query.productId) {
    conditions.push('c.product_id = ?')
    params.push(Number(req.query.productId))
  }
  if (req.query.status) {
    conditions.push('c.status = ?')
    params.push(String(req.query.status))
  }
  if (req.query.code) {
    conditions.push('c.code LIKE ?')
    params.push(`%${String(req.query.code)}%`)
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  res.json({ code: 0, message: 'success', data: listCodes(where, params) })
})

app.get('/api/admin/codes/export', authAdmin, (req, res) => {
  const batchIdQuery = Array.isArray(req.query.batchId) ? req.query.batchId[0] : req.query.batchId
  const rows = listCodes(batchIdQuery ? 'WHERE c.batch_id = ?' : '', batchIdQuery ? [Number(batchIdQuery)] : [])
  const header = 'code,status,project_name,product_name,batch_no,expire_at,redeemed_at'
  const body = rows.map((row) => [row.code, row.status, row.project_name, row.product_name, row.batch_no, row.expire_at ?? '', row.redeemed_at ?? ''].join(',')).join('\n')
  res.header('Content-Type', 'text/csv; charset=utf-8')
  res.send(`${header}\n${body}`)
})

function mutateCodeStatus(action: 'freeze' | 'unfreeze' | 'invalidate') {
  return (req: RequestWithAuth, res: Response) => {
    const codeId = String(req.params.id)
    const row = db.prepare('SELECT * FROM activation_codes WHERE id = ?').get(codeId) as Record<string, unknown> | undefined
    if (!row) return res.status(404).json({ code: 4040001, message: 'code not found' })
    const status = action === 'freeze' ? 'frozen' : action === 'unfreeze' ? 'available' : 'invalidated'
    db.prepare('UPDATE activation_codes SET status = ?, updated_at = ? WHERE id = ?').run(status, getNow(), codeId)
    audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', `${action}_code`, 'activation_code', codeId, row, { status }, req.ip)
    res.json({ code: 0, message: 'success' })
  }
}

app.patch('/api/admin/codes/:id/freeze', authAdmin, mutateCodeStatus('freeze'))
app.patch('/api/admin/codes/:id/unfreeze', authAdmin, mutateCodeStatus('unfreeze'))
app.patch('/api/admin/codes/:id/invalidate', authAdmin, mutateCodeStatus('invalidate'))

app.get('/api/admin/batches', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT b.*, p.project_name, pd.product_name
    FROM code_batches b
    JOIN projects p ON p.id = b.project_id
    JOIN products pd ON pd.id = b.product_id
    ORDER BY b.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/orders', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT o.*, m.merchant_name, p.project_name, pd.product_name
    FROM orders o
    JOIN merchants m ON m.id = o.merchant_id
    JOIN projects p ON p.id = o.project_id
    JOIN products pd ON pd.id = o.product_id
    ORDER BY o.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/logs/api', authAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM api_logs ORDER BY id DESC LIMIT 200').all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/logs/audit', authAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200').all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/logs/webhooks', authAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM webhook_logs ORDER BY id DESC LIMIT 200').all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.get('/api/admin/developers/clients', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT ac.*, m.merchant_name
    FROM api_clients ac
    JOIN merchants m ON m.id = ac.merchant_id
    ORDER BY ac.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/developers/clients', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    appName: z.string().min(2),
    rateLimit: z.number().int().min(1).max(10000).default(120),
    ipWhitelist: z.string().optional().default(''),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const merchantId = req.auth?.merchantId ?? 1
  const createdAt = getNow()
  const apiKey = `kh_${crypto.randomBytes(8).toString('hex')}`
  const apiSecret = `ks_${crypto.randomBytes(16).toString('hex')}`
  const result = db.prepare(`
    INSERT INTO api_clients (merchant_id, app_name, api_key, api_secret, status, rate_limit, ip_whitelist, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(merchantId, parsed.data.appName, apiKey, apiSecret, 'active', parsed.data.rateLimit, parsed.data.ipWhitelist, createdAt, createdAt)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_api_client', 'api_client', String(result.lastInsertRowid), null, { ...parsed.data, apiKey }, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid), apiKey, apiSecret } })
})

app.post('/api/admin/developers/clients/:id/reset-secret', authAdmin, (req: RequestWithAuth, res) => {
  const apiSecret = `kh_${crypto.randomBytes(18).toString('hex')}`
  const clientId = String(req.params.id)
  db.prepare('UPDATE api_clients SET api_secret = ?, updated_at = ? WHERE id = ?').run(apiSecret, getNow(), clientId)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'reset_api_secret', 'api_client', clientId, null, { apiSecret }, req.ip)
  res.json({ code: 0, message: 'success', data: { apiSecret } })
})

app.get('/api/admin/webhooks', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT w.*, m.merchant_name
    FROM webhooks w
    JOIN merchants m ON m.id = w.merchant_id
    ORDER BY w.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/webhooks', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    eventType: z.string().min(3),
    callbackUrl: z.string().url(),
    signSecret: z.string().min(8),
    status: z.enum(['active', 'disabled']).default('active'),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const merchantId = req.auth?.merchantId ?? 1
  const createdAt = getNow()
  const result = db.prepare(`
    INSERT INTO webhooks (merchant_id, event_type, callback_url, sign_secret, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(merchantId, parsed.data.eventType, parsed.data.callbackUrl, parsed.data.signSecret, parsed.data.status, createdAt, createdAt)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_webhook', 'webhook', String(result.lastInsertRowid), null, { ...parsed.data, signSecret: '***' }, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid) } })
})

app.post('/api/admin/webhooks/:id/test', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const webhookId = String(req.params.id)
  const webhook = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(webhookId) as Record<string, unknown> | undefined
  if (!webhook) return res.status(404).json({ code: 4040001, message: 'webhook not found' })
  db.prepare(`
    INSERT INTO webhook_logs (merchant_id, event_type, callback_url, payload, status, retry_count, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(webhook.merchant_id, webhook.event_type, webhook.callback_url, safeJson({ test: true, id: webhook.id }), 'queued', 0, getNow())
  res.json({ code: 0, message: 'success', data: { queued: true } })
})

app.get('/api/admin/channels', authAdmin, (_req, res) => {
  const rows = db.prepare(`
    SELECT c.*, m.merchant_name
    FROM channels c
    JOIN merchants m ON m.id = c.merchant_id
    ORDER BY c.id DESC
  `).all()
  res.json({ code: 0, message: 'success', data: rows })
})

app.post('/api/admin/channels', authAdmin, requireRoles('super_admin', 'operator'), (req: RequestWithAuth, res) => {
  const schema = z.object({
    channelName: z.string().min(2),
    channelCode: z.string().min(2),
    contactName: z.string().optional().default(''),
    inventoryLimit: z.number().int().min(0).default(0),
    priceConfig: z.string().optional().default(''),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten() })
  const merchantId = req.auth?.merchantId ?? 1
  const createdAt = getNow()
  const result = db.prepare(`
    INSERT INTO channels (merchant_id, channel_name, channel_code, contact_name, status, inventory_limit, price_config, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(merchantId, parsed.data.channelName, parsed.data.channelCode, parsed.data.contactName, 'active', parsed.data.inventoryLimit, parsed.data.priceConfig, createdAt, createdAt)
  audit(req.auth?.id ?? null, req.auth?.role ?? 'admin', 'create_channel', 'channel', String(result.lastInsertRowid), null, parsed.data, req.ip)
  res.json({ code: 0, message: 'success', data: { id: Number(result.lastInsertRowid) } })
})

app.get('/api/admin/reports/overview', authAdmin, (_req, res) => {
  const totalMerchants = db.prepare('SELECT COUNT(*) AS count FROM merchants').get() as { count: number }
  const totalProjects = db.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }
  const totalCodes = db.prepare('SELECT COUNT(*) AS count FROM activation_codes').get() as { count: number }
  const availableCodes = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE status = 'available'").get() as { count: number }
  const redeemedCodes = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE status = 'redeemed'").get() as { count: number }
  const failedReasons = db.prepare(`
    SELECT message AS reason, COUNT(*) AS count
    FROM (
      SELECT json_extract(response_body, '$.message') AS message
      FROM api_logs
      WHERE path IN ('/api/open/codes/verify', '/api/open/codes/redeem') AND status_code >= 400
    )
    WHERE reason IS NOT NULL
    GROUP BY reason
    ORDER BY count DESC
    LIMIT 10
  `).all()
  res.json({
    code: 0,
    message: 'success',
    data: {
      totals: {
        merchants: totalMerchants.count,
        projects: totalProjects.count,
        codes: totalCodes.count,
        available: availableCodes.count,
        redeemed: redeemedCodes.count,
      },
      failedReasons,
    },
  })
})

app.get('/api/public/overview', (_req, res) => {
  const totalMerchants = db.prepare('SELECT COUNT(*) AS count FROM merchants').get() as { count: number }
  const totalProjects = db.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }
  const availableCodes = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE status = 'available'").get() as { count: number }
  const redeemedCodes = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE status = 'redeemed'").get() as { count: number }
  const apiCount = db.prepare('SELECT COUNT(*) AS count FROM api_logs').get() as { count: number }
  res.json({
    code: 0,
    message: 'success',
    data: [
      { label: '商户数', value: String(totalMerchants.count), delta: 'active' },
      { label: '项目数', value: String(totalProjects.count), delta: 'configured' },
      { label: '可用库存', value: String(availableCodes.count), delta: 'available' },
      { label: '已核销量', value: String(redeemedCodes.count), delta: 'redeemed' },
      { label: 'API 日志', value: String(apiCount.count), delta: 'requests' },
    ],
  })
})

app.post('/api/open/orders/create', authOpenApi, (req: RequestWithAuth, res) => {
  const schema = z.object({
    merchant_no: z.string().min(1),
    project_code: z.string().min(1),
    product_code: z.string().min(1),
    external_order_no: z.string().min(1),
    user_id: z.string().optional(),
    quantity: z.number().int().min(1).max(100).default(1),
    total_amount: z.number().optional().default(0),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ code: 4000001, message: parsed.error.flatten(), request_id: req.requestId })

  const merchant = db.prepare('SELECT * FROM merchants WHERE merchant_no = ? AND status = ?').get(parsed.data.merchant_no, 'active') as Record<string, unknown> | undefined
  if (!merchant) return res.status(404).json({ code: 4000006, message: 'merchant not found', request_id: req.requestId })

  const project = db.prepare('SELECT * FROM projects WHERE merchant_id = ? AND project_code = ? AND status = ?').get(merchant.id, parsed.data.project_code, 'active') as Record<string, unknown> | undefined
  const product = project ? getProductByCode(Number(project.id), parsed.data.product_code) : undefined
  if (!project || !product) return res.status(404).json({ code: 4101006, message: 'project/product not found', request_id: req.requestId })

  try {
    const result = allocateCodesForOrder(req, merchant, project, product, parsed.data)
    return res.json({ code: 0, message: 'success', request_id: req.requestId, data: { order_no: result.orderNo, activation_codes: result.codes, status: result.status, existing: result.existing } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ALLOCATE_FAILED'
    if (message === 'NO_INVENTORY') {
      return res.status(409).json(formatError(4201003, undefined, req.requestId))
    }
    return res.status(500).json(formatError(4201004, undefined, req.requestId))
  }
})

app.post('/api/open/codes/allocate', authOpenApi, (req: RequestWithAuth, res) => {
  const schema = z.object({
    merchant_no: z.string().min(1),
    project_code: z.string().min(1),
    product_code: z.string().min(1),
    external_order_no: z.string().min(1),
    user_id: z.string().optional(),
    quantity: z.number().int().min(1).max(100).default(1),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, req.requestId, parsed.error.flatten()))
  const merchant = db.prepare('SELECT * FROM merchants WHERE merchant_no = ? AND status = ?').get(parsed.data.merchant_no, 'active') as Record<string, unknown> | undefined
  if (!merchant) return res.status(404).json(formatError(4000006, '商户不存在或已禁用', req.requestId))
  const project = db.prepare('SELECT * FROM projects WHERE merchant_id = ? AND project_code = ? AND status = ?').get(merchant.id, parsed.data.project_code, 'active') as Record<string, unknown> | undefined
  const product = project ? getProductByCode(Number(project.id), parsed.data.product_code) : undefined
  if (!project || !product) return res.status(404).json(formatError(4101006, '项目或产品不存在', req.requestId))
  try {
    const result = allocateCodesForOrder(req, merchant, project, product, parsed.data)
    return res.json({
      code: 0,
      message: 'success',
      request_id: req.requestId,
      data: {
        order_no: result.orderNo,
        allocated_count: result.codes.length,
        activation_codes: result.codes,
        status: result.status,
        existing: result.existing,
      },
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ALLOCATE_FAILED'
    if (message === 'NO_INVENTORY') {
      return res.status(409).json(formatError(4201003, undefined, req.requestId))
    }
    return res.status(500).json(formatError(4201004, undefined, req.requestId))
  }
})

app.get('/api/open/orders/detail', authOpenApi, (req: RequestWithAuth, res) => {
  const orderNo = String(Array.isArray(req.query.order_no) ? req.query.order_no[0] : (req.query.order_no || ''))
  const externalOrderNo = String(Array.isArray(req.query.external_order_no) ? req.query.external_order_no[0] : (req.query.external_order_no || ''))
  const row = orderNo
    ? db.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo)
    : db.prepare('SELECT * FROM orders WHERE external_order_no = ? AND merchant_id = ?').get(externalOrderNo, req.apiClient?.merchant_id)
  if (!row) return res.status(404).json({ code: 4201001, message: 'order not found', request_id: req.requestId })
  const codes = db.prepare(`
    SELECT c.code, c.status FROM order_codes oc
    JOIN activation_codes c ON c.id = oc.code_id
    WHERE oc.order_id = ?
  `).all((row as any).id)
  res.json({ code: 0, message: 'success', request_id: req.requestId, data: { ...row, activation_codes: codes } })
})

app.post('/api/open/codes/verify', authOpenApi, (req: RequestWithAuth, res) => {
  const schema = z.object({
    project_code: z.string().min(1),
    activation_code: z.string().min(1),
    user_id: z.string().optional(),
    device_id: z.string().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, req.requestId, parsed.error.flatten()))

  const result = verifyCode(parsed.data.project_code, parsed.data.activation_code, parsed.data.user_id, parsed.data.device_id)
  if (!result.ok) {
    db.prepare(`
      INSERT INTO code_usages (code_id, order_id, user_id, device_id, action_type, result, request_ip, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(null, null, parsed.data.user_id ?? null, parsed.data.device_id ?? null, 'verify', 'failed', req.ip, safeJson(result), getNow())
    return res.status(400).json({ ...formatError(result.code, result.message, req.requestId), data: { valid: false } })
  }

  db.prepare(`
    INSERT INTO code_usages (code_id, order_id, user_id, device_id, action_type, result, request_ip, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(result.codeRow?.id ?? null, null, parsed.data.user_id ?? null, parsed.data.device_id ?? null, 'verify', 'success', req.ip, safeJson({ project_code: parsed.data.project_code }), getNow())

  res.json({
    code: 0,
    message: 'success',
    request_id: req.requestId,
    data: {
      valid: true,
      status: result.codeRow?.status,
      reason: 'ok',
      product_info: {
        product_name: result.codeRow?.product_name,
        product_code: result.codeRow?.product_code,
        entitlement_type: result.codeRow?.entitlement_type,
        entitlement_value: result.codeRow?.entitlement_value,
      },
      expire_at: result.codeRow?.expire_at,
    },
  })
})

app.post('/api/open/codes/redeem', authOpenApi, (req: RequestWithAuth, res) => {
  const schema = z.object({
    project_code: z.string().min(1),
    activation_code: z.string().min(1),
    user_id: z.string().optional(),
    device_id: z.string().optional(),
    extra_data: z.record(z.string(), z.any()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, req.requestId, parsed.error.flatten()))
  const result = verifyCode(parsed.data.project_code, parsed.data.activation_code, parsed.data.user_id, parsed.data.device_id)
  if (!result.ok || !result.codeRow) {
    return res.status(400).json(formatError(result.code, result.message, req.requestId))
  }
  const redeemed = redeemCodeCore(result.codeRow, parsed.data.user_id, parsed.data.device_id, parsed.data.extra_data, req.ip)
  res.json({
    code: 0,
    message: 'success',
    request_id: req.requestId,
    data: {
      ...redeemed,
    },
  })
})

app.post('/api/open/codes/auto-activate', authOpenApi, (req: RequestWithAuth, res) => {
  const schema = z.object({
    project_code: z.string().min(1),
    activation_code: z.string().min(1),
    user_id: z.string().optional(),
    device_id: z.string().optional(),
    extra_data: z.record(z.string(), z.any()).optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, req.requestId, parsed.error.flatten()))
  const result = verifyCode(parsed.data.project_code, parsed.data.activation_code, parsed.data.user_id, parsed.data.device_id)
  if (!result.ok || !result.codeRow) {
    return res.status(400).json(formatError(result.code, result.message, req.requestId))
  }
  const redeemed = redeemCodeCore(result.codeRow, parsed.data.user_id, parsed.data.device_id, { source: 'auto_activate', ...parsed.data.extra_data }, req.ip)
  res.json({
    code: 0,
    message: 'success',
    request_id: req.requestId,
    data: {
      activated: true,
      activation_code: parsed.data.activation_code,
      project_code: parsed.data.project_code,
      ...redeemed,
    },
  })
})

app.get('/api/open/codes/status', authOpenApi, (req: RequestWithAuth, res) => {
  const activationCode = String(Array.isArray(req.query.activation_code) ? req.query.activation_code[0] : (req.query.activation_code || ''))
  const projectCode = String(Array.isArray(req.query.project_code) ? req.query.project_code[0] : (req.query.project_code || ''))
  const result = verifyCode(projectCode, activationCode)
  if (!result.ok || !result.codeRow) {
    return res.status(400).json(formatError(result.code, result.message, req.requestId))
  }
  res.json({
    code: 0,
    message: 'success',
    request_id: req.requestId,
    data: {
      current_status: result.codeRow.status,
      product_code: result.codeRow.product_code,
      product_name: result.codeRow.product_name,
      expire_at: result.codeRow.expire_at,
      bind_user: result.codeRow.redeemed_user_id,
      bind_device: result.codeRow.redeemed_device_id,
      use_count: result.codeRow.use_count,
      max_use_count: result.codeRow.max_use_count,
    },
  })
})

app.get('/api/open/inventory', authOpenApi, (req: RequestWithAuth, res) => {
  const projectCode = String(Array.isArray(req.query.project_code) ? req.query.project_code[0] : (req.query.project_code || ''))
  const productCode = String(Array.isArray(req.query.product_code) ? req.query.product_code[0] : (req.query.product_code || ''))
  const project = getMerchantByProjectCode(projectCode)
  if (!project) return res.status(404).json({ code: 4101006, message: 'project not found', request_id: req.requestId })
  const product = getProductByCode(Number(project.id), productCode)
  if (!product) return res.status(404).json({ code: 4101006, message: 'product not found', request_id: req.requestId })
  const total = db.prepare('SELECT COUNT(*) AS count FROM activation_codes WHERE project_id = ? AND product_id = ?').get(project.id, product.id) as { count: number }
  const available = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE project_id = ? AND product_id = ? AND status = 'available'").get(project.id, product.id) as { count: number }
  const frozen = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE project_id = ? AND product_id = ? AND status = 'frozen'").get(project.id, product.id) as { count: number }
  const redeemed = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE project_id = ? AND product_id = ? AND status = 'redeemed'").get(project.id, product.id) as { count: number }
  const expired = db.prepare("SELECT COUNT(*) AS count FROM activation_codes WHERE project_id = ? AND product_id = ? AND expire_at IS NOT NULL AND expire_at < ?").get(project.id, product.id, getNow()) as { count: number }
  res.json({
    code: 0,
    message: 'success',
    request_id: req.requestId,
    data: {
      total: total.count,
      available: available.count,
      frozen: frozen.count,
      redeemed: redeemed.count,
      expired: expired.count,
    },
  })
})

app.post('/api/public/codes/verify', (req: RequestWithAuth, res) => {
  const schema = z.object({
    project_code: z.string().min(1),
    activation_code: z.string().min(1),
    user_id: z.string().optional(),
    device_id: z.string().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, undefined, parsed.error.flatten()))
  const result = verifyCode(parsed.data.project_code, parsed.data.activation_code, parsed.data.user_id, parsed.data.device_id)
  if (!result.ok || !result.codeRow) {
    return res.status(400).json({ ...formatError(result.code, result.message), data: { valid: false } })
  }
  res.json({
    code: 0,
    message: 'success',
    data: {
      valid: true,
      status: result.codeRow.status,
      product_name: result.codeRow.product_name,
      expire_at: result.codeRow.expire_at,
      use_count: result.codeRow.use_count,
      max_use_count: result.codeRow.max_use_count,
    },
  })
})

app.post('/api/public/codes/redeem', (req: RequestWithAuth, res) => {
  const schema = z.object({
    project_code: z.string().min(1),
    activation_code: z.string().min(1),
    user_id: z.string().optional(),
    device_id: z.string().optional(),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json(formatError(4000001, undefined, undefined, parsed.error.flatten()))
  const result = verifyCode(parsed.data.project_code, parsed.data.activation_code, parsed.data.user_id, parsed.data.device_id)
  if (!result.ok || !result.codeRow) {
    return res.status(400).json(formatError(result.code, result.message))
  }
  const redeemed = redeemCodeCore(result.codeRow, parsed.data.user_id, parsed.data.device_id, { source: 'public' }, req.ip)
  res.json({
    code: 0,
    message: 'success',
    data: {
      success: true,
      status: redeemed.status,
      remain_use_count: redeemed.remain_use_count,
      expire_at: redeemed.expire_at,
      product_name: redeemed.entitlement.product_name,
      entitlement_type: redeemed.entitlement.entitlement_type,
      entitlement_value: redeemed.entitlement.entitlement_value,
    },
  })
})

app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  res.status(500).json({ code: 5000001, message: error.message })
})

app.listen(port, () => {
  console.log(`KeyHub backend running on http://127.0.0.1:${port}`)
})
