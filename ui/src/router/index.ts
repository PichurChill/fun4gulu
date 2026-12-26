import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import GameView from '../views/GameView.vue'
import JumpCatView from '../views/JumpCatView.vue'
import HurdleCatView from '../views/HurdleCatView.vue'
import TetrisView from '../views/TetrisView.vue'
import RetroView from '../views/RetroView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/super-wings',
      name: 'super-wings',
      component: () => import('../views/SuperWingsView.vue')
    },
    {
      path: '/',
      name: 'home',
      component: HomeView
    },
    {
      path: '/game/:id',
      name: 'game',
      component: GameView
    },
    {
      path: '/jump-cat',
      name: 'jump-cat',
      component: JumpCatView
    },
    {
      path: '/hurdle-cat',
      name: 'hurdle-cat',
      component: HurdleCatView
    },
    {
      path: '/air-piano',
      name: 'air-piano',
      component: () => import('../views/AirPianoView.vue')
    },
    {
      path: '/bounce-tap',
      name: 'bounce-tap',
      component: () => import('../views/BounceTapView.vue')
    },
    {
      path: '/tetris',
      name: 'tetris',
      component: TetrisView
    },
    {
      path: '/retro',
      name: 'retro',
      component: RetroView
    },
    {
      path: '/ultraman',
      name: 'ultraman',
      component: () => import('../views/UltramanView.vue')
    },
    {
      path: '/ultraman/rope',
      name: 'ultraman-rope',
      component: () => import('../views/UltramanRopeView.vue')
    },
    {
      path: '/ultraman/split',
      name: 'ultraman-split',
      component: () => import('../views/UltramanSplitView.vue')
    },
    {
      path: '/ultraman-duel',
      name: 'ultraman-duel',
      component: () => import('../views/UltramanDuelView.vue')
    }
  ]
})

export default router
