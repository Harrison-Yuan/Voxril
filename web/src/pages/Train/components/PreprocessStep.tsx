import { Card, Form, Select, Slider, Button, Space, Typography, Row, Col, Alert, Tag } from 'antd'
import { DatabaseOutlined } from '@ant-design/icons'
import type { WorkflowStage } from '@/store/trainStore'
import type { ExperimentConfig } from '../hooks/useExperimentConfig'
import type { RunUsage } from '../services/trainApi'
import { formatBytes } from '@/lib/formatBytes'
import { useI18n } from '@/i18n'

const { Text } = Typography

interface PreprocessStepProps {
  config: ExperimentConfig
  status: WorkflowStage
  running: boolean
  canRun: boolean
  usage?: RunUsage | null
  onConfigChange: (values: Partial<ExperimentConfig>) => void
  onRun: () => void
}

/** 阶段状态 → 文案键，渲染时再经 t() 取词，切换语言才会刷新 */
const statusTextKeyMap: Record<WorkflowStage, string> = {
  pending: 'common.pending',
  running: 'common.running',
  done: 'common.done',
  error: 'common.failed',
  stale: 'trainStep.status_stale',
  reclaimed: 'trainStep.status_reclaimed',
}

const statusColorMap: Record<WorkflowStage, string> = {
  pending: 'default',
  running: 'processing',
  done: 'success',
  error: 'error',
  stale: 'warning',
  reclaimed: 'default',
}

export const PreprocessStep = ({ config, status, running, canRun, usage, onConfigChange, onRun }: PreprocessStepProps) => {
  const { t } = useI18n()
  const ready = Boolean(config.trainsetDir)
  return (
    <Card
      title={
        <Space>
          <Text>{t('trainStep.step_title', { n: 2, stage: t('train.preprocess') })}</Text>
          <Tag color={statusColorMap[status]}>{t(statusTextKeyMap[status])}</Tag>
        </Space>
      }
      size="small"
      extra={
        <Button type="primary" onClick={onRun} loading={running} disabled={!canRun || !ready} icon={<DatabaseOutlined />}>
          {status === 'done' ? t('trainStep.rerun_preprocess') : t('trainStep.start_preprocess')}
        </Button>
      }
    >
      {!ready && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('trainStep.step_required', { n: 1, stage: t('trainStep.record_stage') })}
          description={t('trainStep.record_requirement')}
        />
      )}

      {ready && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('trainStep.trainset_configured')}
          description={
            <Space direction="vertical" size={2}>
              <Text style={{ fontSize: 12 }}>{t('trainStep.current_path', { path: config.trainsetDir })}</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('trainStep.voice_label', { name: config.expDir })}
              </Text>
            </Space>
          }
        />
      )}

      <Row gutter={16}>
        <Col span={12}>
          <Form.Item label={t('train.sr')} extra={t('trainStep.sr_extra')}>
            <Select
              value={config.sr}
              onChange={(value) => onConfigChange({ sr: value })}
              disabled={running}
              options={[
                { value: '32k', label: t('trainStep.sr_32k') },
                { value: '40k', label: t('trainStep.sr_40k') },
                { value: '48k', label: t('trainStep.sr_48k') },
              ]}
            />
          </Form.Item>
        </Col>

        <Col span={12}>
          <Form.Item label={t('train.f0_method')} extra={t('trainStep.f0_method_extra')}>
            <Select
              value={config.f0Method}
              onChange={(value) => onConfigChange({ f0Method: value })}
              disabled={running}
              options={[
                { value: 'rmvpe', label: t('trainStep.f0_rmvpe') },
                { value: 'harvest', label: t('trainStep.f0_harvest') },
                { value: 'pm', label: t('trainStep.f0_pm') },
              ]}
            />
          </Form.Item>
        </Col>

        <Col span={12}>
          <Form.Item label={t('trainStep.np_process_label', { n: config.npProcess })} extra={t('trainStep.np_process_extra')}>
            <Slider value={config.npProcess} onChange={(value) => onConfigChange({ npProcess: value })} min={1} max={8} step={1} disabled={running} />
          </Form.Item>
        </Col>
      </Row>

      {usage && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('trainStep.step_output', { size: formatBytes(usage.preprocess) })}
        </Text>
      )}
    </Card>
  )
}
