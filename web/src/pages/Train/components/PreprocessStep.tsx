import { Card, Form, Select, Slider, Button, Space, Typography, Row, Col, Alert } from 'antd'
import { DatabaseOutlined } from '@ant-design/icons'
import type { WorkflowStage } from '@/store/trainStore'
import type { ExperimentConfig } from '../hooks/useExperimentConfig'
import type { RunUsage } from '../services/trainApi'
import { StageStatusTag } from './StageStatusTag'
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

export const PreprocessStep = ({ config, status, running, canRun, usage, onConfigChange, onRun }: PreprocessStepProps) => {
  const { t } = useI18n()
  const ready = Boolean(config.trainsetDir)
  // 后端会把并行进程数压到逻辑核心数的一半（train.rs::preprocess_dataset），界面提前对齐，
  // 否则用户设成 8 却只跑 4，完全不知道发生了什么
  const npCap = Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2))
  return (
    <Card
      title={
        <Space>
          <Text>{t('trainStep.step_title', { n: 2, stage: t('train.preprocess') })}</Text>
          <StageStatusTag status={status} />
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
          <Form.Item label={t('trainStep.np_process_label_capped', { n: config.npProcess, cap: npCap })} extra={t('trainStep.np_process_extra')}>
            <Slider value={Math.min(config.npProcess, npCap)} onChange={(value) => onConfigChange({ npProcess: value })} min={1} max={npCap} step={1} disabled={running} />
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
