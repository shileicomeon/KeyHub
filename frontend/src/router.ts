import { createRouter, createWebHistory } from 'vue-router'

import { getToken } from './api'
import ConsoleView from './views/ConsoleView.vue'
import DeveloperView from './views/DeveloperView.vue'
import LandingView from './views/LandingView.vue'
import LoginView from './views/LoginView.vue'
import RedeemView from './views/RedeemView.vue'

const router = createRouter({
  history: createWebHistory('/keyhub/'),
  routes: [
    { path: '/', name: 'landing', component: LandingView },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/console', name: 'console', component: ConsoleView },
    { path: '/developers', name: 'developers', component: DeveloperView },
    { path: '/redeem', name: 'redeem', component: RedeemView },
  ],
})

router.beforeEach((to) => {
  if (to.name === 'console' && !getToken()) {
    return { name: 'login' }
  }
  if (to.name === 'login' && getToken()) {
    return { name: 'console' }
  }
  return true
})

export default router
