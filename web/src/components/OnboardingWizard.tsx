import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Modal, Progress, Space, Steps, Tag, Typography } from 'antd'
import { CheckCircleFilled, CloudDownloadOutlined, DownloadOutlined, ExportOutlined, LoadingOutlined, RightOutlined, RocketOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { useLocation, useNavigate } from 'react-router-dom'
import { envApi } from '@/api/env'
import type { DataDirStatus } from '@/api/env'
import { useI18n } from '@/i18n'
import { REQUIRED_BASE, consumeReopen, isWelcomeSeen, onOnboardingChange, setDismissed, setWelcomeSeen, useOnboardingState } from '@/lib/onboarding'
import { useModelDownloadStore } from '@/store/modelDownloadStore'
import { VoxMark } from './VoxMark'

const { Text, Paragraph } = Typography

/** 每件事一个小卡：首启最忌讳「不知道还要等多久」，把预期一次讲清 */
function ExpectItem({ icon, title, desc }: { icon: React.ReactNode; title: string; desc: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <span style={{ fontSize: 15, marginTop: 1, color: 'var(--color-primary-hover)' }}>{icon}</span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500 }}>{title}</div>
        <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 2 }}>{desc}</div>
      </div>
    </div>
  )
}

function StatusIcon({ state }: { state: 'done' | 'active' | 'todo' }) {
  if (state === 'done') return <CheckCircleFilled style={{ color: 'var(--color-success)' }} />
  if (state === 'active') return <LoadingOutlined style={{ color: 'var(--color-primary-hover)' }} />
  return <RightOutlined style={{ color: 'var(--color-text-tertiary)', fontSize: 11 }} />
}

/**
 * 首启向导：欢迎与预期 → 环境准备进度 → 第一条音色。
 *
 * 刻意不管数据目录那一步——首启选目录已有专门守卫（DataDirSetup，含剩余空间
 * 与系统盘告警），两个弹层叠着问同一件事只会让人困惑。所以这里等它落地
 * （confirmed 或已有数据）之后再出现。
 *
 * 只弹一次，但随时可以从「设置 → 关于」重新打开；老用户若三项都已就绪则
 * 直接跳过，不打扰。
 */
export default function OnboardingWizard() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()

  const [seen, setSeen] = useState(() => isWelcomeSeen())
  const [dirStatus, setDirStatus] = useState<DataDirStatus | null>(null)
  const [step, setStep] = useState(0)
  // 用户从设置页主动重看时，不许被「已就绪」的自动跳过逻辑关掉
  const [manual, setManual] = useState(() => consumeReopen())

  const downloads = useModelDownloadStore((s) => s.downloads)

  // 设置页「重新查看新手引导」会清掉标记，这里要跟着重新出现
  useEffect(
    () =>
      onOnboardingChange(() => {
        const seenNow = isWelcomeSeen()
        setSeen(seenNow)
        if (!seenNow) {
          setStep(0)
          if (consumeReopen()) setManual(true)
        }
      }),
    [],
  )

  // 数据目录还没定下来时，向导不该抢话；轻量轮询到它落定
  useEffect(() => {
    if (seen) return
    let cancelled = false
    const poll = async () => {
      while (!cancelled) {
        try {
          const status = await envApi.getDataDirStatus()
          if (cancelled) return
          setDirStatus(status)
          if (status.writable && (status.confirmed || status.has_data)) return
        } catch {
          /* 探测失败下一轮再试 */
        }
        await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }
    void poll()
    return () => {
      cancelled = true
    }
  }, [seen])

  const dirSettled = Boolean(dirStatus && dirStatus.writable && (dirStatus.confirmed || dirStatus.has_data))
  const probing = !seen && dirSettled
  const ob = useOnboardingState(probing)
  // 三项探测回来之前不弹，否则老用户会看到欢迎页一闪即关；
  // 实时演唱页正对着观众，也不在那里抢屏
  const eligible = probing && ob.settled && (manual || !ob.ready) && location.pathname !== '/live'
  // 闩锁：条件在弹出后可能反转为真（例如环境补齐使 ready 成立），
  // 不锁住的话窗口会在用户读到一半时凭空消失
  const [shown, setShown] = useState(false)
  useEffect(() => {
    // 放到下一个 tick，避免在 effect 同步阶段触发状态更新
    const timer = setTimeout(() => {
      if (eligible) setShown(true)
      else if (!probing) setShown(false)
    }, 0)
    return () => clearTimeout(timer)
  }, [eligible, probing])
  const open = shown && !seen
  const baseModels = ob.baseModels ?? []
  const readyBase = baseModels.filter((m) => REQUIRED_BASE.includes(m.id) && m.exists).length
  const allReady = ob.envReady === true && ob.missingBase === 0
  const hasVoice = (ob.voiceCount ?? 0) > 0

  // 已经全就绪的老用户：不必看引导，直接记为看过，顺带停止探测；主动重看时不适用
  useEffect(() => {
    if (manual || !probing || !ob.settled || !ob.ready) return
    // 放到下一个 tick，避免在 effect 同步阶段触发状态更新
    const timer = setTimeout(() => {
      setWelcomeSeen(true)
      setSeen(true)
    }, 0)
    return () => clearTimeout(timer)
  }, [manual, probing, ob.settled, ob.ready])

  const finish = useCallback((target?: string) => {
    setWelcomeSeen(true)
    setSeen(true)
    setDismissed(false)
    if (target) navigate(target)
  }, [navigate])

  if (!open) return null

  const items = baseModels.filter((m) => REQUIRED_BASE.includes(m.id))

  return (
    <Modal open centered footer={null} closable={false} maskClosable={false} keyboard={false} width={640}>
      {step === 0 ? (
          <Space orientation="vertical" size={18} style={{ width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <VoxMark size={44} />
              <div>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{t('wizard.welcome_title')}</div>
                <Text type="secondary" style={{ fontSize: 13 }}>
                  {t('wizard.welcome_sub')}
                </Text>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ExpectItem icon={<CloudDownloadOutlined />} title={t('wizard.expect_size')} desc={t('wizard.expect_size_desc')} />
              <ExpectItem icon={<LoadingOutlined />} title={t('wizard.expect_time')} desc={t('wizard.expect_time_desc')} />
              <ExpectItem icon={<CheckCircleFilled />} title={t('wizard.expect_local')} desc={t('wizard.expect_local_desc')} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <Button type="primary" size="large" icon={<RocketOutlined />} onClick={() => setStep(1)}>
                {t('wizard.start')}
              </Button>
              <Button type="text" onClick={() => finish()}>
                {t('wizard.later')}
              </Button>
            </div>
          </Space>
        ) : (
          <Space orientation="vertical" size={20} style={{ width: '100%' }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>{step === 1 ? t('wizard.preparing_title') : t('wizard.first_voice_title')}</div>
              <Steps
                size="small"
                current={step - 1}
                items={[{ title: t('wizard.step_prepare') }, { title: t('wizard.step_first') }]}
              />
            </div>

            {step === 1 ? (
              <>
                <Space orientation="vertical" size={12} style={{ width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <StatusIcon state={ob.envReady === true ? 'done' : ob.envReady === false ? 'active' : 'todo'} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{ob.envReady === true ? t('wizard.env_done') : t('wizard.env_doing')}</div>
                      {ob.envReady !== true && <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginTop: 2 }}>{ob.setupLog || t('wizard.env_waiting')}</div>}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <StatusIcon state={ob.missingBase === 0 ? 'done' : ob.missingBase === null ? 'todo' : 'active'} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>
                        {t('wizard.base_models', { done: readyBase, total: REQUIRED_BASE.length })}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                        {items.map((m) => {
                          const item = downloads.find((d) => d.id === m.id)
                          const pct = item ? Math.max(item.percent, 0) : 0
                          return (
                            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Text style={{ fontSize: 12, width: 128, flexShrink: 0 }} ellipsis={{ tooltip: m.name }}>
                                {m.name}
                              </Text>
                              {m.exists ? (
                                <Tag color="success" style={{ marginInlineEnd: 0 }}>
                                  {t('wizard.model_ready')}
                                </Tag>
                              ) : item ? (
                                <Progress
                                  percent={pct}
                                  size="small"
                                  status={pct > 0 ? 'active' : 'normal'}
                                  style={{ flex: 1, margin: 0 }}
                                  format={() => (pct > 0 ? `${pct}%` : t('wizard.model_connecting'))}
                                />
                              ) : (
                                <Text style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{t('wizard.model_queued')}</Text>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                </Space>

                <Alert type="info" showIcon message={t('wizard.prepare_note')} description={t('wizard.prepare_note_desc')} />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <Button type="text" onClick={() => finish()}>
                    {t('wizard.background')}
                  </Button>
                  <Button type="primary" disabled={!allReady} icon={<RightOutlined />} onClick={() => setStep(2)}>
                    {allReady ? t('wizard.next') : t('wizard.waiting')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <Paragraph style={{ marginTop: 0 }}>{t('wizard.first_intro')}</Paragraph>

                <div
                  style={{
                    padding: '16px 18px',
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    display: 'flex',
                    gap: 12,
                    alignItems: 'flex-start',
                  }}
                >
                  <ThunderboltOutlined style={{ fontSize: 18, color: 'var(--color-primary-hover)', marginTop: 2 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{t('wizard.train_title')}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', marginTop: 4, lineHeight: 1.7 }}>
                      {t('wizard.train_desc')}
                    </div>
                    <Button type="primary" size="small" style={{ marginTop: 10 }} onClick={() => finish('/train')}>
                      {t('wizard.go_train')}
                    </Button>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                  <span>{t('wizard.import_hint')}</span>
                  <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} icon={<ExportOutlined />} onClick={() => finish('/models')}>
                    {t('wizard.go_import')}
                  </Button>
                </div>

                {hasVoice && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 12.5, color: 'var(--color-text-secondary)' }}>
                    <span>{t('wizard.have_voice', { n: ob.voiceCount ?? 0 })}</span>
                    <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} icon={<DownloadOutlined />} onClick={() => finish('/cover')}>
                      {t('wizard.go_cover')}
                    </Button>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                  <Button type="text" onClick={() => finish()}>
                    {t('wizard.done')}
                  </Button>
                  <Text style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{t('wizard.reopen_hint')}</Text>
                </div>
              </>
            )}
          </Space>
        )}
    </Modal>
  )
}
