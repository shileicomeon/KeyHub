<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { apiRequest, getToken } from '../api'

const clients = ref<any[]>([])
const signExample = `method + path + timestamp + nonce + body`
const responseExample = `{
  "code": 0,
  "message": "success",
  "request_id": "req_2f981cb1",
  "data": {
    "order_no": "KH202604070001",
    "activation_codes": ["VIP-2026-ABCD-9X2K"],
    "status": "code_allocated"
  }
}`

onMounted(async () => {
  if (!getToken()) return
  try {
    const result = await apiRequest<{ data: any[] }>('/admin/developers/clients')
    clients.value = result.data
  } catch {
    clients.value = []
  }
})
</script>

<template>
  <div class="page-shell docs-shell">
    <header class="topbar">
      <div class="brand-block">
        <div class="brand-mark">K</div>
        <div>
          <div class="brand-title">开发者中心</div>
          <div class="brand-subtitle">Open API / 鉴权 / 回调</div>
        </div>
      </div>
      <nav class="nav-links">
        <RouterLink to="/">官网</RouterLink>
        <RouterLink to="/console">后台</RouterLink>
        <RouterLink to="/redeem">兑换页</RouterLink>
      </nav>
    </header>

    <section class="content-section">
      <div class="section-heading">
        <span>接入方式</span>
        <h2>服务端按签名规则接入</h2>
      </div>
      <div class="docs-grid">
        <el-card shadow="never" class="glass-card">
          <template #header><div class="card-header"><span>签名头</span><el-tag type="primary">HMAC-SHA256</el-tag></div></template>
          <el-descriptions :column="1" border>
            <el-descriptions-item label="X-API-KEY">商户 API Key</el-descriptions-item>
            <el-descriptions-item label="X-TIMESTAMP">5 分钟内有效</el-descriptions-item>
            <el-descriptions-item label="X-NONCE">请求唯一随机值</el-descriptions-item>
            <el-descriptions-item label="X-SIGN">method + path + timestamp + nonce + body</el-descriptions-item>
          </el-descriptions>
        </el-card>

        <el-card shadow="never" class="glass-card">
          <template #header><div class="card-header"><span>签名原串</span></div></template>
          <pre class="code-block">{{ signExample }}</pre>
          <p class="muted-text">建议为每个合作方分配独立 API Client，并配合 IP 白名单与签名校验。</p>
        </el-card>
      </div>
    </section>

    <section class="content-section">
      <div class="section-heading">
        <span>统一响应</span>
        <h2>统一错误码和 request_id</h2>
      </div>
      <el-card shadow="never" class="glass-card">
        <pre class="code-block">{{ responseExample }}</pre>
      </el-card>
    </section>

    <section class="content-section" v-if="clients.length > 0">
      <div class="section-heading">
        <span>已配置客户端</span>
        <h2>后台实际可用的 API Client</h2>
      </div>
      <el-card shadow="never" class="glass-card">
        <el-table :data="clients" stripe>
          <el-table-column prop="app_name" label="应用" min-width="160" />
          <el-table-column prop="api_key" label="API Key" min-width="180" />
          <el-table-column prop="rate_limit" label="限流" width="100" />
          <el-table-column prop="status" label="状态" width="100" />
        </el-table>
      </el-card>
    </section>
  </div>
</template>
