<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { CollectionTag, Connection, Document, FolderOpened, Key, Tickets, User, Share } from '@element-plus/icons-vue'

import { apiRequest, clearToken } from '../api'

const router = useRouter()
const loading = ref(false)
const activeSection = ref<'overview' | 'projects' | 'codes' | 'orders' | 'developers' | 'channels' | 'accounts' | 'logs'>('overview')

const metrics = ref<Array<{ label: string; value: string; delta: string }>>([])
const projects = ref<any[]>([])
const products = ref<any[]>([])
const codes = ref<any[]>([])
const batches = ref<any[]>([])
const orders = ref<any[]>([])
const apiLogs = ref<any[]>([])
const auditLogs = ref<any[]>([])
const apiClients = ref<any[]>([])
const webhooks = ref<any[]>([])
const webhookLogs = ref<any[]>([])
const channels = ref<any[]>([])
const users = ref<any[]>([])
const authMe = ref<any>(null)

const projectDialog = ref(false)
const productDialog = ref(false)
const generateDialog = ref(false)
const userDialog = ref(false)
const clientDialog = ref(false)
const webhookDialog = ref(false)
const channelDialog = ref(false)

const projectForm = reactive({
  projectName: '',
  projectCode: '',
  projectType: 'membership',
  description: '',
})

const productForm = reactive({
  projectId: undefined as number | undefined,
  productName: '',
  productCode: '',
  entitlementType: 'duration',
  entitlementValue: '',
  validMode: 'relative_days',
  validDays: 30,
  maxUseCount: 1,
  maxDeviceCount: 1,
  bindUserRequired: true,
  bindDeviceRequired: false,
})

const generateForm = reactive({
  projectId: undefined as number | undefined,
  productId: undefined as number | undefined,
  count: 20,
  prefix: 'KEY',
  batchName: '默认批次',
  length: 8,
})

const userForm = reactive({
  account: '',
  password: '',
  role: 'viewer',
})

const clientForm = reactive({
  appName: '',
  rateLimit: 120,
  ipWhitelist: '',
})

const webhookForm = reactive({
  eventType: 'code.redeemed',
  callbackUrl: '',
  signSecret: '',
  status: 'active',
})

const channelForm = reactive({
  channelName: '',
  channelCode: '',
  contactName: '',
  inventoryLimit: 0,
  priceConfig: '',
})

const codeStats = computed(() => {
  const total = codes.value.length
  const available = codes.value.filter((item) => item.status === 'available').length
  const redeemed = codes.value.filter((item) => item.status === 'redeemed').length
  const frozen = codes.value.filter((item) => item.status === 'frozen').length
  return [
    { label: '总激活码', value: total },
    { label: '可用库存', value: available },
    { label: '已核销', value: redeemed },
    { label: '冻结码', value: frozen },
  ]
})

const recentCodes = computed(() => codes.value.slice(0, 12))

const navItems = [
  { key: 'overview', label: '概览', icon: CollectionTag },
  { key: 'projects', label: '项目产品', icon: FolderOpened },
  { key: 'codes', label: '激活码', icon: Tickets },
  { key: 'orders', label: '订单', icon: Document },
  { key: 'developers', label: '开发接入', icon: Key },
  { key: 'channels', label: '渠道', icon: Share },
  { key: 'accounts', label: '子账号', icon: User },
  { key: 'logs', label: '日志', icon: Connection },
] as const

async function loadAll() {
  loading.value = true
  try {
    const [me, dashboard, projectRows, productRows, codeRows, batchRows, orderRows, clientRows, webhookRows, webhookLogRows, channelRows, apiLogRows, auditLogRows, userRows] = await Promise.all([
      apiRequest<{ data: any }>('/admin/auth/me'),
      apiRequest<{ data: any[] }>('/admin/dashboard'),
      apiRequest<{ data: any[] }>('/admin/projects'),
      apiRequest<{ data: any[] }>('/admin/products'),
      apiRequest<{ data: any[] }>('/admin/codes'),
      apiRequest<{ data: any[] }>('/admin/batches'),
      apiRequest<{ data: any[] }>('/admin/orders'),
      apiRequest<{ data: any[] }>('/admin/developers/clients'),
      apiRequest<{ data: any[] }>('/admin/webhooks'),
      apiRequest<{ data: any[] }>('/admin/logs/webhooks'),
      apiRequest<{ data: any[] }>('/admin/channels'),
      apiRequest<{ data: any[] }>('/admin/logs/api'),
      apiRequest<{ data: any[] }>('/admin/logs/audit'),
      apiRequest<{ data: any[] }>('/admin/users').catch(() => ({ data: [] })),
    ])
    authMe.value = me.data
    metrics.value = dashboard.data
    projects.value = projectRows.data
    products.value = productRows.data
    codes.value = codeRows.data
    batches.value = batchRows.data
    orders.value = orderRows.data
    apiClients.value = clientRows.data
    webhooks.value = webhookRows.data
    webhookLogs.value = webhookLogRows.data
    channels.value = channelRows.data
    apiLogs.value = apiLogRows.data
    auditLogs.value = auditLogRows.data
    users.value = userRows.data
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '加载失败')
    clearToken()
    router.push('/login')
  } finally {
    loading.value = false
  }
}

async function createProject() {
  try {
    await apiRequest('/admin/projects', { method: 'POST', body: JSON.stringify(projectForm) })
    ElMessage.success('项目已创建')
    projectDialog.value = false
    Object.assign(projectForm, { projectName: '', projectCode: '', projectType: 'membership', description: '' })
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

async function createProduct() {
  try {
    await apiRequest('/admin/products', { method: 'POST', body: JSON.stringify(productForm) })
    ElMessage.success('产品已创建')
    productDialog.value = false
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

async function generateCodes() {
  try {
    await apiRequest('/admin/codes/generate', { method: 'POST', body: JSON.stringify(generateForm) })
    ElMessage.success('激活码已生成')
    generateDialog.value = false
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '生成失败')
  }
}

async function createUser() {
  try {
    await apiRequest('/admin/users', { method: 'POST', body: JSON.stringify(userForm) })
    ElMessage.success('子账号已创建')
    userDialog.value = false
    Object.assign(userForm, { account: '', password: '', role: 'viewer' })
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

async function createClient() {
  try {
    const result = await apiRequest<{ data: { apiKey: string; apiSecret: string } }>('/admin/developers/clients', { method: 'POST', body: JSON.stringify(clientForm) })
    ElMessage.success(`API Client 已创建，Key: ${result.data.apiKey}`)
    clientDialog.value = false
    Object.assign(clientForm, { appName: '', rateLimit: 120, ipWhitelist: '' })
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

async function createWebhook() {
  try {
    await apiRequest('/admin/webhooks', { method: 'POST', body: JSON.stringify(webhookForm) })
    ElMessage.success('Webhook 已创建')
    webhookDialog.value = false
    Object.assign(webhookForm, { eventType: 'code.redeemed', callbackUrl: '', signSecret: '', status: 'active' })
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

async function testWebhook(id: number) {
  try {
    await apiRequest(`/admin/webhooks/${id}/test`, { method: 'POST' })
    ElMessage.success('Webhook 测试任务已入列')
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '测试失败')
  }
}

async function createChannel() {
  try {
    await apiRequest('/admin/channels', { method: 'POST', body: JSON.stringify(channelForm) })
    ElMessage.success('渠道已创建')
    channelDialog.value = false
    Object.assign(channelForm, { channelName: '', channelCode: '', contactName: '', inventoryLimit: 0, priceConfig: '' })
    await loadAll()
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败')
  }
}

function logout() {
  clearToken()
  router.push('/login')
}

onMounted(loadAll)
</script>

<template>
  <div class="workspace-shell">
    <aside class="workspace-sidebar">
      <div class="workspace-brand">
        <div class="brand-mark">K</div>
        <div>
          <div class="brand-title">KeyHub Studio</div>
          <div class="brand-subtitle">运营台</div>
        </div>
      </div>

      <div class="workspace-nav">
        <button
          v-for="item in navItems"
          :key="item.key"
          class="nav-chip"
          :class="{ active: activeSection === item.key }"
          @click="activeSection = item.key"
        >
          <el-icon><component :is="item.icon" /></el-icon>
          <span>{{ item.label }}</span>
        </button>
      </div>

      <div class="workspace-sidecard">
        <div class="sidecard-label">当前角色</div>
        <div class="sidecard-value">{{ authMe?.role || '-' }}</div>
        <div class="sidecard-label">当前账号</div>
        <div class="sidecard-value">{{ authMe?.account || '-' }}</div>
      </div>
    </aside>

    <main class="workspace-main" v-loading="loading">
      <header class="workspace-header">
        <div>
          <div class="eyebrow">KeyHub Platform</div>
          <h1>激活码运营工作台</h1>
          <p>项目、库存、发码、子账号和日志统一在一个后台完成。</p>
        </div>
        <div class="header-actions">
          <RouterLink to="/"><el-button plain>官网</el-button></RouterLink>
          <RouterLink to="/developers"><el-button plain>开发接入</el-button></RouterLink>
          <el-button type="danger" plain @click="logout">退出</el-button>
        </div>
      </header>

      <section v-if="activeSection === 'overview'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">概览</div>
            <h2>全局状态</h2>
          </div>
        </div>
        <div class="hero-metrics">
          <div v-for="item in metrics" :key="item.label" class="hero-metric">
            <span>{{ item.label }}</span>
            <strong>{{ item.value }}</strong>
            <small>{{ item.delta }}</small>
          </div>
        </div>
        <div class="board-grid">
          <section class="board-card">
            <div class="board-title">近期项目</div>
            <el-table :data="projects.slice(0, 6)" stripe>
              <el-table-column prop="project_name" label="项目" min-width="160" />
              <el-table-column prop="project_code" label="编码" min-width="140" />
              <el-table-column prop="status" label="状态" width="100" />
            </el-table>
          </section>
          <section class="board-card">
            <div class="board-title">近期订单</div>
            <el-table :data="orders.slice(0, 6)" stripe>
              <el-table-column prop="order_no" label="订单号" min-width="180" />
              <el-table-column prop="status" label="状态" width="110" />
              <el-table-column prop="created_at" label="时间" min-width="160" />
            </el-table>
          </section>
        </div>
      </section>

      <section v-if="activeSection === 'projects'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">配置</div>
            <h2>项目与产品</h2>
          </div>
          <div class="header-actions">
            <el-button type="primary" @click="projectDialog = true">新建项目</el-button>
            <el-button @click="productDialog = true">新建产品</el-button>
          </div>
        </div>
        <div class="board-grid single">
          <section class="board-card">
            <div class="board-title">项目列表</div>
            <el-table :data="projects" stripe>
              <el-table-column prop="project_name" label="项目名称" min-width="160" />
              <el-table-column prop="project_code" label="项目编码" min-width="140" />
              <el-table-column prop="project_type" label="类型" width="120" />
              <el-table-column prop="status" label="状态" width="100" />
              <el-table-column prop="created_at" label="创建时间" min-width="160" />
            </el-table>
          </section>
          <section class="board-card">
            <div class="board-title">产品列表</div>
            <el-table :data="products" stripe>
              <el-table-column prop="product_name" label="产品名称" min-width="160" />
              <el-table-column prop="product_code" label="产品编码" min-width="140" />
              <el-table-column prop="project_name" label="所属项目" min-width="140" />
              <el-table-column prop="entitlement_type" label="权益类型" width="120" />
              <el-table-column prop="max_use_count" label="次数" width="80" />
            </el-table>
          </section>
        </div>
      </section>

      <section v-if="activeSection === 'codes'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">库存工作台</div>
            <h2>激活码与批次</h2>
          </div>
          <div class="header-actions">
            <el-button type="primary" @click="generateDialog = true">生成激活码</el-button>
          </div>
        </div>
        <div class="code-summary-grid">
          <div v-for="item in codeStats" :key="item.label" class="code-summary-card">
            <span>{{ item.label }}</span>
            <strong>{{ item.value }}</strong>
          </div>
        </div>
        <div class="board-grid">
          <section class="board-card">
            <div class="board-title">最新激活码</div>
            <div class="code-stack">
              <div v-for="item in recentCodes" :key="item.id" class="code-row">
                <div>
                  <div class="code-code">{{ item.code }}</div>
                  <div class="code-meta">{{ item.project_name }} / {{ item.product_name }}</div>
                </div>
                <el-tag :type="item.status === 'available' ? 'success' : item.status === 'redeemed' ? 'info' : 'warning'">{{ item.status }}</el-tag>
              </div>
              <el-empty v-if="recentCodes.length === 0" description="暂无激活码" />
            </div>
          </section>
          <section class="board-card">
            <div class="board-title">批次清单</div>
            <el-table :data="batches" stripe>
              <el-table-column prop="batch_no" label="批次号" min-width="170" />
              <el-table-column prop="batch_name" label="批次名称" min-width="140" />
              <el-table-column prop="source_type" label="来源" width="100" />
              <el-table-column prop="available_count" label="可用" width="90" />
            </el-table>
          </section>
        </div>
      </section>

      <section v-if="activeSection === 'orders'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">履约</div>
            <h2>订单与发码</h2>
          </div>
        </div>
        <section class="board-card">
          <el-table :data="orders" stripe>
            <el-table-column prop="order_no" label="订单号" min-width="180" />
            <el-table-column prop="external_order_no" label="外部订单号" min-width="160" />
            <el-table-column prop="merchant_name" label="商户" min-width="120" />
            <el-table-column prop="product_name" label="产品" min-width="140" />
            <el-table-column prop="quantity" label="数量" width="80" />
            <el-table-column prop="status" label="状态" width="110" />
            <el-table-column prop="created_at" label="创建时间" min-width="160" />
          </el-table>
        </section>
      </section>

      <section v-if="activeSection === 'developers'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">接入</div>
            <h2>开发者与 API Client</h2>
          </div>
          <div class="header-actions">
            <el-button type="primary" @click="clientDialog = true">新建 API Client</el-button>
            <el-button @click="webhookDialog = true">新建 Webhook</el-button>
          </div>
        </div>
        <div class="board-grid">
        <section class="board-card">
          <el-table :data="apiClients" stripe>
            <el-table-column prop="app_name" label="应用名" min-width="160" />
            <el-table-column prop="merchant_name" label="所属商户" min-width="140" />
            <el-table-column prop="api_key" label="API Key" min-width="180" />
            <el-table-column prop="status" label="状态" width="100" />
            <el-table-column prop="rate_limit" label="限流" width="100" />
          </el-table>
          <el-empty v-if="apiClients.length === 0" description="暂无 API Client" />
        </section>
        <section class="board-card">
          <el-table :data="webhooks" stripe>
            <el-table-column prop="event_type" label="事件" min-width="140" />
            <el-table-column prop="callback_url" label="回调地址" min-width="220" />
            <el-table-column prop="status" label="状态" width="90" />
            <el-table-column label="操作" width="100">
              <template #default="{ row }">
                <el-button text @click="testWebhook(row.id)">测试</el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="webhooks.length === 0" description="暂无 Webhook" />
        </section>
        </div>
      </section>

      <section v-if="activeSection === 'channels'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">分发</div>
            <h2>渠道管理</h2>
          </div>
          <el-button type="primary" @click="channelDialog = true">新建渠道</el-button>
        </div>
        <div class="board-grid">
          <section class="board-card">
            <el-table :data="channels" stripe>
              <el-table-column prop="channel_name" label="渠道名" min-width="160" />
              <el-table-column prop="channel_code" label="渠道编码" min-width="140" />
              <el-table-column prop="contact_name" label="联系人" min-width="120" />
              <el-table-column prop="inventory_limit" label="库存上限" width="100" />
              <el-table-column prop="status" label="状态" width="100" />
            </el-table>
            <el-empty v-if="channels.length === 0" description="暂无渠道" />
          </section>
          <section class="board-card">
            <div class="board-title">Webhook 投递记录</div>
            <el-table :data="webhookLogs" stripe>
              <el-table-column prop="event_type" label="事件" min-width="130" />
              <el-table-column prop="callback_url" label="回调地址" min-width="180" />
              <el-table-column prop="status" label="状态" width="100" />
              <el-table-column prop="created_at" label="创建时间" min-width="160" />
            </el-table>
          </section>
        </div>
      </section>

      <section v-if="activeSection === 'accounts'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">协作</div>
            <h2>子账号与合作访问</h2>
          </div>
          <el-button v-if="authMe?.role === 'super_admin'" type="primary" @click="userDialog = true">新建子账号</el-button>
        </div>
        <section class="board-card">
          <el-alert
            type="info"
            :closable="false"
            title="基础子账号能力已接入：可创建 operator / viewer。viewer 适合合作方查看页面，operator 可进行基础管理。"
          />
          <div class="spacer"></div>
          <el-table :data="users" stripe>
            <el-table-column prop="account" label="账号" min-width="160" />
            <el-table-column prop="role" label="角色" width="120" />
            <el-table-column prop="status" label="状态" width="100" />
            <el-table-column prop="merchant_name" label="商户" min-width="140" />
            <el-table-column prop="last_login_at" label="最近登录" min-width="160" />
            <el-table-column prop="created_at" label="创建时间" min-width="160" />
          </el-table>
        </section>
      </section>

      <section v-if="activeSection === 'logs'" class="workspace-section">
        <div class="section-topline">
          <div>
            <div class="section-kicker">审计</div>
            <h2>接口日志与操作日志</h2>
          </div>
        </div>
        <div class="board-grid">
          <section class="board-card">
            <div class="board-title">API 日志</div>
            <el-table :data="apiLogs" stripe>
              <el-table-column prop="request_id" label="request_id" min-width="140" />
              <el-table-column prop="path" label="路径" min-width="180" />
              <el-table-column prop="status_code" label="状态码" width="90" />
              <el-table-column prop="duration_ms" label="耗时" width="90" />
            </el-table>
          </section>
          <section class="board-card">
            <div class="board-title">操作日志</div>
            <el-table :data="auditLogs" stripe>
              <el-table-column prop="action" label="动作" min-width="160" />
              <el-table-column prop="target_type" label="对象" min-width="100" />
              <el-table-column prop="target_id" label="ID" width="100" />
              <el-table-column prop="created_at" label="时间" min-width="160" />
            </el-table>
          </section>
        </div>
      </section>
    </main>

    <el-dialog v-model="projectDialog" title="创建项目" width="520px">
      <el-form label-position="top">
        <el-form-item label="项目名称"><el-input v-model="projectForm.projectName" /></el-form-item>
        <el-form-item label="项目编码"><el-input v-model="projectForm.projectCode" /></el-form-item>
        <el-form-item label="项目类型"><el-input v-model="projectForm.projectType" /></el-form-item>
        <el-form-item label="描述"><el-input v-model="projectForm.description" type="textarea" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="projectDialog = false">取消</el-button><el-button type="primary" @click="createProject">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="productDialog" title="创建产品" width="520px">
      <el-form label-position="top">
        <el-form-item label="所属项目">
          <el-select v-model="productForm.projectId" style="width: 100%">
            <el-option v-for="item in projects" :key="item.id" :label="`${item.project_name} (${item.project_code})`" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="产品名称"><el-input v-model="productForm.productName" /></el-form-item>
        <el-form-item label="产品编码"><el-input v-model="productForm.productCode" /></el-form-item>
        <el-form-item label="权益类型"><el-input v-model="productForm.entitlementType" /></el-form-item>
        <el-form-item label="权益值"><el-input v-model="productForm.entitlementValue" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="productDialog = false">取消</el-button><el-button type="primary" @click="createProduct">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="generateDialog" title="生成激活码" width="520px">
      <el-form label-position="top">
        <el-form-item label="项目">
          <el-select v-model="generateForm.projectId" style="width: 100%">
            <el-option v-for="item in projects" :key="item.id" :label="item.project_name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="产品">
          <el-select v-model="generateForm.productId" style="width: 100%">
            <el-option v-for="item in products.filter((entry) => !generateForm.projectId || entry.project_id === generateForm.projectId)" :key="item.id" :label="item.product_name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="批次名"><el-input v-model="generateForm.batchName" /></el-form-item>
        <el-form-item label="前缀"><el-input v-model="generateForm.prefix" /></el-form-item>
        <el-form-item label="数量"><el-input-number v-model="generateForm.count" :min="1" :max="5000" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="generateDialog = false">取消</el-button><el-button type="primary" @click="generateCodes">生成</el-button></template>
    </el-dialog>

    <el-dialog v-model="userDialog" title="创建子账号" width="520px">
      <el-form label-position="top">
        <el-form-item label="账号"><el-input v-model="userForm.account" /></el-form-item>
        <el-form-item label="密码"><el-input v-model="userForm.password" show-password /></el-form-item>
        <el-form-item label="角色">
          <el-select v-model="userForm.role" style="width: 100%">
            <el-option label="viewer" value="viewer" />
            <el-option label="operator" value="operator" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer><el-button @click="userDialog = false">取消</el-button><el-button type="primary" @click="createUser">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="clientDialog" title="创建 API Client" width="520px">
      <el-form label-position="top">
        <el-form-item label="应用名"><el-input v-model="clientForm.appName" /></el-form-item>
        <el-form-item label="每分钟限流"><el-input-number v-model="clientForm.rateLimit" :min="1" :max="10000" /></el-form-item>
        <el-form-item label="IP 白名单"><el-input v-model="clientForm.ipWhitelist" placeholder="多个 IP 用逗号分隔" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="clientDialog = false">取消</el-button><el-button type="primary" @click="createClient">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="webhookDialog" title="创建 Webhook" width="520px">
      <el-form label-position="top">
        <el-form-item label="事件类型"><el-input v-model="webhookForm.eventType" /></el-form-item>
        <el-form-item label="回调地址"><el-input v-model="webhookForm.callbackUrl" /></el-form-item>
        <el-form-item label="签名密钥"><el-input v-model="webhookForm.signSecret" show-password /></el-form-item>
        <el-form-item label="状态">
          <el-select v-model="webhookForm.status" style="width: 100%">
            <el-option label="active" value="active" />
            <el-option label="disabled" value="disabled" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer><el-button @click="webhookDialog = false">取消</el-button><el-button type="primary" @click="createWebhook">创建</el-button></template>
    </el-dialog>

    <el-dialog v-model="channelDialog" title="创建渠道" width="520px">
      <el-form label-position="top">
        <el-form-item label="渠道名称"><el-input v-model="channelForm.channelName" /></el-form-item>
        <el-form-item label="渠道编码"><el-input v-model="channelForm.channelCode" /></el-form-item>
        <el-form-item label="联系人"><el-input v-model="channelForm.contactName" /></el-form-item>
        <el-form-item label="库存上限"><el-input-number v-model="channelForm.inventoryLimit" :min="0" /></el-form-item>
        <el-form-item label="价格配置"><el-input v-model="channelForm.priceConfig" placeholder="可写 JSON 或说明" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="channelDialog = false">取消</el-button><el-button type="primary" @click="createChannel">创建</el-button></template>
    </el-dialog>
  </div>
</template>
