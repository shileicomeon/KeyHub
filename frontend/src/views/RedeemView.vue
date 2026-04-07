<script setup lang="ts">
import { reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'

import { apiRequest } from '../api'

const form = reactive({
  project_code: 'MEMBER_CORE',
  activation_code: '',
  user_id: '',
  device_id: '',
})

const verifyResult = ref<any>(null)
const redeemResult = ref<any>(null)
const loading = ref(false)

async function verifyCode() {
  loading.value = true
  redeemResult.value = null
  try {
    const result = await apiRequest<{ data: any }>('/public/codes/verify', {
      method: 'POST',
      body: JSON.stringify(form),
    })
    verifyResult.value = result.data
    ElMessage.success('验码通过')
  } catch (error) {
    verifyResult.value = null
    ElMessage.error(error instanceof Error ? error.message : '验码失败')
  } finally {
    loading.value = false
  }
}

async function redeemCode() {
  loading.value = true
  try {
    const result = await apiRequest<{ data: any }>('/public/codes/redeem', {
      method: 'POST',
      body: JSON.stringify(form),
    })
    redeemResult.value = result.data
    ElMessage.success('核销成功')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '核销失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="redeem-shell">
    <div class="redeem-panel">
      <div class="redeem-copy">
        <el-tag type="success" round>终端兑换站</el-tag>
        <h1>真实后端已接通，直接验码和核销</h1>
        <p>默认项目编码是 `MEMBER_CORE`。你可以去后台生成新的激活码，再回来在这里验证和核销。</p>
        <div class="hero-actions">
          <RouterLink to="/"><el-button plain>返回官网</el-button></RouterLink>
          <RouterLink to="/console"><el-button type="primary">查看后台</el-button></RouterLink>
        </div>
      </div>

      <el-card class="redeem-card" shadow="hover">
        <template #header><div class="card-header"><span>激活码兑换</span><el-tag type="warning">公开接口</el-tag></div></template>
        <el-form label-position="top">
          <el-form-item label="项目编码"><el-input v-model="form.project_code" /></el-form-item>
          <el-form-item label="激活码"><el-input v-model="form.activation_code" placeholder="请输入激活码" /></el-form-item>
          <el-form-item label="账号 / 手机号"><el-input v-model="form.user_id" placeholder="用于绑定账号" /></el-form-item>
          <el-form-item label="设备号"><el-input v-model="form.device_id" placeholder="用于设备绑定校验" /></el-form-item>
          <div class="hero-actions">
            <el-button :loading="loading" @click="verifyCode">先验码</el-button>
            <el-button type="primary" :loading="loading" @click="redeemCode">直接核销</el-button>
          </div>
        </el-form>

        <div v-if="verifyResult" class="status-list">
          <div class="status-item"><span>校验结果</span><el-tag type="success">通过</el-tag></div>
          <div class="status-item"><span>当前状态</span><el-tag>{{ verifyResult.status }}</el-tag></div>
          <div class="status-item"><span>产品</span><span>{{ verifyResult.product_name }}</span></div>
          <div class="status-item"><span>剩余次数</span><span>{{ verifyResult.max_use_count - verifyResult.use_count }}</span></div>
        </div>

        <div v-if="redeemResult" class="status-list">
          <div class="status-item"><span>核销结果</span><el-tag type="success">成功</el-tag></div>
          <div class="status-item"><span>新状态</span><span>{{ redeemResult.status }}</span></div>
          <div class="status-item"><span>权益类型</span><span>{{ redeemResult.entitlement_type }}</span></div>
          <div class="status-item"><span>权益值</span><span>{{ redeemResult.entitlement_value }}</span></div>
          <div class="status-item"><span>剩余次数</span><span>{{ redeemResult.remain_use_count }}</span></div>
        </div>
      </el-card>
    </div>
  </div>
</template>
