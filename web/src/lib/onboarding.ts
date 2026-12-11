import { useCallback, useEffect, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { envApi } from '@/api/env'
import { inferApi } from '@/api/infer'
import type { BaseModelStatus } from '@/api/infer'
import { coverApi } from '@/api/cover'
import { useModelDownloadStore } from '@/store/modelDownloadStore'

/** 面板「不再提示」标记。清掉即可重新看到引导（设置页有入口）。 */
const DISMISS_KEY = 'voxril-onboarding-dismissed'
/** 首启向导看过标记。只弹一次，但同样可以从设置页重开。 */
const WELCOME_KEY = 'voxril-onboarding-welcomed'

/**
 * 引导只关心核心依赖，其余 MDX 人声模型属于可选项。
 * id 与 tools/check_download_models.py 的 MODELS 键一致；底模取训练默认
 * 的 40k 一对，换采样率时的按需补齐由训练页负责。
 */
export const REQUIRED_BASE = ['hubert', 'rmvpe', 'bs_roformer', 'f0G40k', 'f0D40k']

export interface OnboardingState {
  /** 内置 Python 环境是否就绪；null = 还没查到 */
  envReady: boolean | null
  /** 核心基础模型状态；null = 还没查到 */
  baseModels: BaseModelStatus[] | null
  /** 还缺几个核心基础模型；null = 还没查到 */
  missingBase: number | null
  /** 已有声音模型数量；null = 还没查到 */
  voiceCount: number | null
  /** 环境安装的最新一行日志，用于展示「正在做什么」 */
  setupLog: string
  /** 三项探测都回来了，可以据此判断「真的就绪」而不是「还没查」 */
  settled: boolean
  /** 环境、核心模型、声音模型全部就绪 */
  ready: boolean
  /** 手动刷新（下载完成、用户操作后调用） */
  refresh: () => void
}

/**
 * 首启引导的状态来源：环境 + 核心模型 + 声音模型三路探测。
 *
 * 向导与首页面板共用同一个 hook，避免两处各写一份轮询和事件订阅。
 * 环境准备是个持续几分钟的过程，所以未就绪时每 5 秒查一次，就绪即停；
 * 模型下载完成则由事件与下载 store 触发重检，不额外轮询。
 */
export function useOnboardingState(active: boolean): OnboardingState {
  const [envReady, setEnvReady] = useState<boolean | null>(null)
  const [baseModels, setBaseModels] = useState<BaseModelStatus[] | null>(null)
  const [voiceCount, setVoiceCount] = useState<number | null>(null)
  const [setupLog, setSetupLog] = useState('')
  const completedAt = useModelDownloadStore((s) => s.completedAt)

  const loadEnv = useCallback(async () => {
    try {
      const status = await envApi.getStatus()
      setEnvReady(status.venv_ready)
    } catch {
      /* 读取失败保持上一次结果，引导不该因为一次探测失败就报错 */
    }
  }, [])

  const loadModels = useCallback(async () => {
    const [base, voices] = await Promise.all([inferApi.getBaseModelsStatus().catch(() => null), coverApi.listVoices().catch(() => null)])
    if (base) setBaseModels(base)
    if (voices) setVoiceCount(voices.length)
  }, [])

  const refresh = useCallback(() => {
    void loadEnv()
    void loadModels()
  }, [loadEnv, loadModels])

  useEffect(() => {
    if (!active) return
    // 放到下一个 tick，避免在 effect 同步阶段触发状态更新
    const initial = setTimeout(() => {
      void loadEnv()
      void loadModels()
    }, 0)

    let unlistenSetup: (() => void) | undefined
    let unlistenDone: (() => void) | undefined
    listen<string>('setup-log', (event) => setSetupLog(event.payload.replace(/^\[SETUP\]\s*/, '')))
      .then((fn) => {
        unlistenSetup = fn
      })
      .catch(() => {})
    // 启动自检的批量下载结束后复检
    listen('model-download-done', () => {
      void loadEnv()
      void loadModels()
    })
      .then((fn) => {
        unlistenDone = fn
      })
      .catch(() => {})

    return () => {
      clearTimeout(initial)
      unlistenSetup?.()
      unlistenDone?.()
    }
  }, [active, loadEnv, loadModels])

  // 环境准备中才轮询，就绪后自动停下
  useEffect(() => {
    if (!active || envReady !== false) return
    const timer = setInterval(() => void loadEnv(), 5000)
    return () => clearInterval(timer)
  }, [active, envReady, loadEnv])

  // 任一模型下载完成都复检一次（含训练页按需补的底模）
  useEffect(() => {
    if (!active || !completedAt) return
    // 放到下一个 tick，避免在 effect 同步阶段触发状态更新
    const timer = setTimeout(() => void loadModels(), 0)
    return () => clearTimeout(timer)
  }, [active, completedAt, loadModels])

  const missingBase = baseModels ? baseModels.filter((m) => REQUIRED_BASE.includes(m.id) && !m.exists).length : null
  const settled = envReady !== null && missingBase !== null && voiceCount !== null
  const ready = envReady === true && missingBase === 0 && (voiceCount ?? 0) > 0

  return { envReady, baseModels, missingBase, voiceCount, setupLog, settled, ready, refresh }
}

/** 向导与面板各自缓存了标记值，靠这个事件同步（标记变了就重读）。 */
const CHANGE_EVENT = 'voxril-onboarding-change'

function announce(): void {
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** 订阅引导标记变化。 */
export function onOnboardingChange(handler: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, handler)
  return () => window.removeEventListener(CHANGE_EVENT, handler)
}

export function isDismissed(): boolean {
  return localStorage.getItem(DISMISS_KEY) === '1'
}

export function setDismissed(value: boolean): void {
  if (value) localStorage.setItem(DISMISS_KEY, '1')
  else localStorage.removeItem(DISMISS_KEY)
  announce()
}

export function isWelcomeSeen(): boolean {
  return localStorage.getItem(WELCOME_KEY) === '1'
}

export function setWelcomeSeen(value: boolean): void {
  if (value) localStorage.setItem(WELCOME_KEY, '1')
  else localStorage.removeItem(WELCOME_KEY)
  announce()
}

/** 设置页「重新查看新手引导」每被点一次写一个标记，向导消费后即清除。 */
const REOPEN_KEY = 'voxril-onboarding-reopen'

/** 设置页「重新查看新手引导」：清掉两个标记，下次渲染即重新出现。 */
export function resetOnboarding(): void {
  setDismissed(false)
  setWelcomeSeen(false)
  sessionStorage.setItem(REOPEN_KEY, '1')
  announce()
}

/**
 * 取走「用户主动重看」标记。
 *
 * 向导对老用户有一道自动跳过（三项都已就绪就不打扰），但主动重看时
 * 这道逻辑会把弹层立刻关掉，看起来就像按钮坏了。
 */
export function consumeReopen(): boolean {
  if (sessionStorage.getItem(REOPEN_KEY) !== '1') return false
  sessionStorage.removeItem(REOPEN_KEY)
  return true
}
