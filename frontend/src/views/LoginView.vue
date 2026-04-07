<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'

import { apiRequest, setToken } from '../api'

const router = useRouter()
const loading = ref(false)
const form = reactive({
  account: '',
  password: '',
})

async function submit() {
  loading.value = true
  try {
    const result = await apiRequest<{ data: { token: string } }>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify(form),
    })
    setToken(result.data.token)
    ElMessage.success('登录成功')
    router.push('/console')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '登录失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="redeem-shell">
    <div class="redeem-panel">
      <div class="redeem-copy">
        <el-tag type="warning" round>后台登录</el-tag>
        <h1>进入 KeyHub 管理后台</h1>
        <p>登录后可管理项目、产品、激活码、订单、日志与协作账号。</p>
      </div>
      <el-card class="redeem-card" shadow="hover">
        <template #header><div class="card-header"><span>管理员登录</span></div></template>
        <el-form label-position="top">
          <el-form-item label="账号"><el-input v-model="form.account" /></el-form-item>
          <el-form-item label="密码"><el-input v-model="form.password" show-password /></el-form-item>
          <el-button type="primary" size="large" class="full-width" :loading="loading" @click="submit">登录并进入后台</el-button>
        </el-form>
      </el-card>
    </div>
  </div>
</template>
