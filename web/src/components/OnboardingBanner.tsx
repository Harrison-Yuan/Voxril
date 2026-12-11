import { useEffect, useMemo, useState } from 'react'
import { Button, Progress, Typography } from 'antd'
import { useLocation, useNavigate } from 'react-router-dom'
import { CloseOutlined, RightOutlined } from '@ant-design/icons'
import { updateApi } from '@/api/update'
import { GUIDE_URLS } from '@/lib/links'
import { useI18n } from '@/i18n'
import { isDismissed, isWelcomeSeen, onOnboardingChange, setDismissed, useOnboardingState } from '@/lib/onboarding'

const { Text } = Typography

/** 面板只推一个动作；环境准备阶段没有可跳转的目标，label/run 留空 */
interface NextStep {
  title: string
  desc?: string
  label?: string
  run?: () => void
}

/**
 * 首启之后的常驻面板：只讲「下一步该做什么」，一次一个动作。
 *
 * 与首启向导分工明确——向导没看完时这里不出现（避免两处同时催），
 * 三项都就绪后自动收起。以前它只在首页显示，用户一切页就失去了线索；
 * 现在挂在全局布局上，任何页面都能看到进度。
 */
export default function OnboardingBanner() {
  const { t, lang } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  // 实时演唱页要腾出纵向空间、也不该被“还差几步”打断，这里不出现
  const isLive = location.pathname === '/live'
  const [flags, setFlags] = useState(() => ({ dismissed: isDismissed(), wizardPending: !isWelcomeSeen() }))

  useEffect(
    () =>
      onOnboardingChange(() => {
        setFlags({ dismissed: isDismissed(), wizardPending: !isWelcomeSeen() })
      }),
    [],
  )

  const active = !flags.dismissed && !flags.wizardPending && !isLive
  const ob = useOnboardingState(active)

  const doneCount = (ob.envReady === true ? 1 : 0) + (ob.missingBase === 0 ? 1 : 0) + ((ob.voiceCount ?? 0) > 0 ? 1 : 0)

  const next = useMemo<NextStep | null>(() => {
    if (ob.envReady !== true) {
      return { title: t('onboarding.env_pending'), desc: ob.setupLog || t('onboarding.env_pending_desc') }
    }
    if (ob.missingBase && ob.missingBase > 0) {
      return {
        title: t('onboarding.models_missing', { n: ob.missingBase }),
        desc: t('onboarding.models_missing_desc'),
        label: t('onboarding.go_models'),
        run: () => navigate('/models'),
      }
    }
    if ((ob.voiceCount ?? 0) === 0) {
      return {
        title: t('onboarding.voice_none'),
        desc: t('onboarding.voice_none_desc'),
        label: t('onboarding.go_train'),
        run: () => navigate('/train'),
      }
    }
    return null
  }, [ob.envReady, ob.missingBase, ob.voiceCount, ob.setupLog, t, navigate])

  if (!active || !ob.settled || !next) return null

  return (
    <div
      style={{
        marginBottom: 20,
        padding: '12px 16px',
        background: 'var(--color-bg-elevated)',
        border: '1px solid var(--color-border-subtle)',
        borderRadius: 'var(--radius-lg)',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>{next.title}</span>
          <Text type="secondary" style={{ fontSize: 11.5 }}>
            {t('onboarding.progress', { done: doneCount, total: 3 })}
          </Text>
        </div>
        {next.desc && (
          <div style={{ fontSize: 11.5, color: 'var(--color-text-tertiary)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{next.desc}</div>
        )}
        <Progress
          percent={Math.round((doneCount / 3) * 100)}
          showInfo={false}
          size="small"
          style={{ marginTop: 8, marginBottom: 0 }}
        />
      </div>

      {next.label && next.run && (
        <Button size="small" type="primary" ghost icon={<RightOutlined />} onClick={next.run}>
          {next.label}
        </Button>
      )}
      <Button
        type="link"
        size="small"
        style={{ padding: 0, height: 'auto', fontSize: 12 }}
        onClick={() => void updateApi.open(lang === 'zh' ? GUIDE_URLS.zh : GUIDE_URLS.en)}
      >
        {t('onboarding.guide')}
      </Button>
      <Button
        type="text"
        size="small"
        icon={<CloseOutlined />}
        aria-label={t('onboarding.dismiss')}
        onClick={() => setDismissed(true)}
      />
    </div>
  )
}
