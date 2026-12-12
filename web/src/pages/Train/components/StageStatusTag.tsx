import type { CSSProperties } from 'react'
import { Tag, Tooltip } from 'antd'
import type { WorkflowStage } from '@/store/trainStore'
import { useI18n } from '@/i18n'

/** 阶段状态 → 文案键，渲染时再经 t() 取词，切换语言才会刷新 */
const textKeyMap: Record<WorkflowStage, string> = {
  pending: 'common.pending',
  running: 'common.running',
  done: 'common.done',
  error: 'common.failed',
  stale: 'trainStep.status_stale',
  reclaimed: 'trainStep.status_reclaimed',
}

const colorMap: Record<WorkflowStage, string> = {
  pending: 'default',
  running: 'processing',
  done: 'success',
  error: 'error',
  stale: 'warning',
  // 「已回收」和「待开始」不是一回事：产物确实存在过，只是被清掉了。同色会让人误以为还没跑过
  reclaimed: 'blue',
}

const tipKeyMap: Record<WorkflowStage, string> = {
  pending: 'trainStep.tip_pending',
  running: 'trainStep.tip_running',
  done: 'trainStep.tip_done',
  error: 'trainStep.tip_error',
  stale: 'trainStep.tip_stale',
  reclaimed: 'trainStep.tip_reclaimed',
}

interface StageStatusTagProps {
  status: WorkflowStage
  style?: CSSProperties
}

/** 训练流程各步骤统一的状态标签：同样的措辞、同样的配色，鼠标悬停解释含义 */
export const StageStatusTag = ({ status, style }: StageStatusTagProps) => {
  const { t } = useI18n()
  return (
    <Tooltip title={t(tipKeyMap[status])}>
      <Tag color={colorMap[status]} style={style}>
        {t(textKeyMap[status])}
      </Tag>
    </Tooltip>
  )
}
