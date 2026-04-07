<script setup lang="ts">
const solutions = [
  {
    title: '软件授权与服务订阅',
    text: '适合授权码、会员时长卡、API 服务时长卡这类“发码即交付”的业务。',
  },
  {
    title: '课程兑换与权益激活',
    text: '适合课程卡、训练营资格、私域福利券这类需要验码与核销联动的场景。',
  },
  {
    title: '礼品卡与渠道分发',
    text: '适合代理商、联名活动、合作渠道发放库存，需要明确流向和使用结果的业务。',
  },
]

const capabilities = [
  {
    title: '项目化管理',
    text: '不是把码堆在一个列表里，而是按商户、项目、产品、批次完整组织，方便长期运营。',
  },
  {
    title: '开放接口接入',
    text: '第三方系统可直接调用发码、验码、激活、库存查询接口，不需要人工参与。',
  },
  {
    title: '规则可配置',
    text: '支持一次性、多次、绑定账号、绑定设备、固定截止和激活后生效等常见规则。',
  },
  {
    title: '协作与审计',
    text: '支持子账号协作、角色区分、操作日志和接口日志追踪，适合合作方一起接入。',
  },
]

const steps = [
  '创建项目和产品，定义激活规则与权益说明',
  '导入或生成激活码，按批次形成可管理库存',
  '第三方通过开放接口自动分配激活码',
  '终端用户输入激活码完成验证与激活',
  '后台持续查看库存、订单、日志与合作方使用情况',
]
</script>

<template>
  <div class="brand-home">
    <header class="brand-nav">
      <div class="brand-block">
        <div class="brand-mark">K</div>
        <div>
          <div class="brand-title">KeyHub</div>
          <div class="brand-subtitle">Activation Platform</div>
        </div>
      </div>
      <nav class="nav-links">
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/developers">开发接入</RouterLink>
        <RouterLink to="/redeem">兑换页</RouterLink>
        <RouterLink to="/login">后台入口</RouterLink>
      </nav>
    </header>

    <section class="home-stage">
      <div class="home-stage-copy">
        <div class="eyebrow">KEYHUB OPEN PLATFORM</div>
        <h1>把激活码业务做成一套真正能管理、能开放、能协作的产品</h1>
        <p>
          KeyHub 面向软件授权、会员兑换、课程激活、礼品卡和渠道发码场景，帮助你把散落在表格里的激活码，
          变成一套可以接业务、能看库存、能做接口、能查日志的完整平台。
        </p>
        <div class="hero-actions">
          <RouterLink to="/login"><el-button type="primary" size="large">进入后台</el-button></RouterLink>
          <RouterLink to="/developers"><el-button size="large" plain>查看接口文档</el-button></RouterLink>
        </div>
      </div>

      <div class="home-stage-aside">
        <div class="aside-card aside-card-dark">
          <div class="section-kicker">平台定位</div>
          <h3>不是卖码页，而是激活码基础设施</h3>
          <p>你可以自己运营，也可以开放给合作方系统调用，再逐步扩展成多商户和平台化模式。</p>
        </div>
        <div class="aside-card">
          <div class="mini-list">
            <span>生成码</span>
            <span>库存管理</span>
            <span>自动发码</span>
            <span>自动激活</span>
            <span>日志追踪</span>
            <span>子账号协作</span>
          </div>
        </div>
      </div>
    </section>

    <section class="home-section">
      <div class="section-kicker">适用场景</div>
      <h2>适合所有“码就是交付凭证”的业务</h2>
      <div class="solution-grid">
        <article v-for="item in solutions" :key="item.title" class="solution-card">
          <h3>{{ item.title }}</h3>
          <p>{{ item.text }}</p>
        </article>
      </div>
    </section>

    <section class="home-section home-section-surface">
      <div class="section-kicker">核心能力</div>
      <h2>从库存到接口，从协作到审计，全部围绕可运营性设计</h2>
      <div class="capability-grid">
        <article v-for="item in capabilities" :key="item.title" class="capability-card">
          <h3>{{ item.title }}</h3>
          <p>{{ item.text }}</p>
        </article>
      </div>
    </section>

    <section class="home-process">
      <div>
        <div class="section-kicker">工作流程</div>
        <h2>搭建后即可跑通一条完整主链路</h2>
      </div>
      <div class="process-list">
        <div v-for="(item, index) in steps" :key="item" class="process-item">
          <div class="process-index">0{{ index + 1 }}</div>
          <div class="process-text">{{ item }}</div>
        </div>
      </div>
    </section>

    <section class="brand-banner">
      <div>
        <div class="section-kicker">协作模式</div>
        <h2>支持子账号协作，适合把后台开放给内部团队和合作方一起使用</h2>
      </div>
      <RouterLink to="/login"><el-button type="primary">进入后台配置</el-button></RouterLink>
    </section>
  </div>
</template>
