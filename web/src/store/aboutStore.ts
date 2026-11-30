import { create } from 'zustand'

interface AboutState {
  open: boolean
  show: () => void
  hide: () => void
}

/**
 * 关于对话框的开关。
 *
 * 用全局 store 而不是页面内 state：入口有两个（设置页按钮、macOS 菜单栏
 * 「关于 Voxril」），后者是原生菜单事件，在任意页面都可能触发。
 */
export const useAboutStore = create<AboutState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}))
