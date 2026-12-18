import { Card, Slider, Switch, Button, Space, Typography, Row, Col, Alert, Divider, Collapse, Progress, Tooltip } from 'antd'
import { DeleteOutlined, ThunderboltOutlined, ApartmentOutlined, DownloadOutlined } from '@ant-design/icons'
import type { WorkflowStage } from '@/store/trainStore'
import type { ExperimentConfig } from '../hooks/useExperimentConfig'
import type { PretrainedModelStatus, RunUsage } from '../services/trainApi'
import { StageStatusTag } from './StageStatusTag'
import { formatBytes } from '@/lib/formatBytes'
import { useModelDownloadStore } from '@/store/modelDownloadStore'
import { useI18n } from '@/i18n'

const { Text } = Typography

/** 后端对保存周期有同样的上限（train.rs::MAX_SAVE_EPOCH），界面保持一格不差 */
const SAVE_EPOCH_MAX = 10

interface TrainModelStepProps {
  config: ExperimentConfig
  trainStatus: WorkflowStage
  featuresStatus: WorkflowStage
  indexStatus: WorkflowStage
  trainEpoch: number
  totalEpoch: number
  running: boolean
  canRun: boolean
  usage?: RunUsage | null
  /** 底模预检结果；null 表示还没查出结果（不阻塞训练，仅不显示提示） */
  pretrained?: PretrainedModelStatus[] | null
  pretrainedDownloading?: boolean
  onDownloadPretrained?: () => void
  onConfigChange: (values: Partial<ExperimentConfig>) => void
  onRun: () => void
  onStop: () => void
  /** 特征被回收后唯一的出路：重跑音频特征提取，跑完训练按钮自然解锁 */
  onExtractAudio: () => void
  extractingAudio: boolean
  onBuildIndex: () => void
  onClearTraining: () => void
}

export const TrainModelStep = ({
  config,
  trainStatus,
  featuresStatus,
  indexStatus,
  trainEpoch,
  totalEpoch,
  running,
  canRun,
  usage,
  pretrained,
  pretrainedDownloading,
  onDownloadPretrained,
  onConfigChange,
  onRun,
  onStop,
  onExtractAudio,
  extractingAudio,
  onBuildIndex,
  onClearTraining,
}: TrainModelStepProps) => {
  const { t } = useI18n()
  /**
   * 训练 + 建索引成功后，后端会把 3_feature768 移进回收站腾磁盘，特征阶段标成
   * 「已回收」。这不是「还没做」，但续训确实读不到输入，所以训练按钮必须保持禁用——
   * 前提是同时给出一句真话和一个能点的出口，否则用户只看到一个灰按钮。
   */
  const featuresReclaimed = featuresStatus === 'reclaimed'

  // Generator 约 70MB、Discriminator 约 136MB；只用于「还要下多少」的估算，不追求精确
  const estimateBytes = (id: string) => (id.includes('G') ? 74_000_000 : 143_000_000)
  const missingPretrained = (pretrained ?? []).filter((p) => !p.ready)
  const missingIds = missingPretrained.map((p) => p.id)

  // 进度取全局下载 store；但「是否下载中」只看父组件的状态 ——
  // 下载失败时后端不会推送终止事件，store 里的条目会一直留着，
  // 若据此判定就会永久卡在进度条、连重试按钮都出不来。
  const downloads = useModelDownloadStore((s) => s.downloads)
  const activeDownloads = downloads.filter((d) => missingIds.includes(d.id))
  const downloading = Boolean(pretrainedDownloading)
  const pretrainedPercent = activeDownloads.length ? Math.round(activeDownloads.reduce((sum, d) => sum + Math.max(d.percent, 0), 0) / activeDownloads.length) : 0

  const getButtonText = () => {
    if (trainEpoch > 0 && trainEpoch < totalEpoch) return t('train.retrain')
    if (trainStatus === 'done') return t('trainStep.rerun_train')
    return t('train.start')
  }

  const getIndexButtonText = () => {
    if (indexStatus === 'running') return t('trainStep.index_building')
    if (indexStatus === 'done') return t('train.rebuild_index')
    return t('train.build_index')
  }

  const trainButton = (
    <Button type="primary" onClick={onRun} loading={running} disabled={!canRun} icon={<ThunderboltOutlined />}>
      {getButtonText()}
    </Button>
  )

  return (
    <Card
      title={
        <Space>
          <Text>{t('trainStep.step_title', { n: 4, stage: t('train.train_model') })}</Text>
          <StageStatusTag status={trainStatus} />
        </Space>
      }
      size="small"
      extra={
        <Space>
          {(trainEpoch > 0 || trainStatus === 'done') && (
            <Button danger onClick={onClearTraining} icon={<DeleteOutlined />}>
              {t('trainStep.reset_batch')}
            </Button>
          )}
          {trainStatus === 'running' && (
            <Button danger onClick={onStop}>
              {t('common.stop')}
            </Button>
          )}
          {featuresReclaimed ? (
            <Tooltip title={t('trainStep.train_locked_reclaimed')}>
              {/* disabled 的 button 不派发鼠标事件，hover 得落在外层节点上才看得到解释 */}
              <span style={{ display: 'inline-block', cursor: 'not-allowed' }}>
                {trainButton}
              </span>
            </Tooltip>
          ) : (
            trainButton
          )}
        </Space>
      }
    >
      {featuresReclaimed ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('trainStep.features_reclaimed_msg')}
          description={
            <Button
              size="small"
              type="primary"
              ghost
              icon={<ThunderboltOutlined />}
              onClick={onExtractAudio}
              loading={extractingAudio}
              disabled={running}
              style={{ marginTop: 4 }}
            >
              {t('trainStep.re_extract_features')}
            </Button>
          }
        />
      ) : (
        <Alert
          type={featuresStatus === 'done' ? 'success' : 'warning'}
          showIcon
          style={{ marginBottom: 16 }}
          message={featuresStatus === 'done' ? t('trainStep.features_done_msg') : t('trainStep.step_required', { n: 3, stage: t('trainStep.feature_extract') })}
        />
      )}

      {missingPretrained.length > 0 && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={missingPretrained.some((p) => p.exists) ? t('trainStep.pretrained_broken_title') : t('trainStep.pretrained_missing_title', { sr: config.sr })}
          description={
            <Space direction="vertical" size={8} style={{ width: '100%' }}>
              <Text style={{ fontSize: 12 }}>
                {t('trainStep.pretrained_missing_desc', {
                  ids: missingPretrained.map((p) => p.id).join('、'),
                  size: formatBytes(missingPretrained.reduce((sum, p) => sum + estimateBytes(p.id), 0)),
                })}
              </Text>
              {downloading ? (
                <>
                  <Progress percent={pretrainedPercent} status={pretrainedPercent > 0 ? 'active' : 'normal'} />
                  <Text style={{ fontSize: 12 }}>{t('trainStep.pretrained_downloading')}</Text>
                </>
              ) : (
                <Button size="small" type="primary" ghost icon={<DownloadOutlined />} onClick={onDownloadPretrained}>
                  {t('trainStep.pretrained_download')}
                </Button>
              )}
            </Space>
          }
        />
      )}

      <Row gutter={16}>
        <Col span={12}>
          <div style={{ marginBottom: 24 }}>
            <div style={{ marginBottom: 8 }}>
              <Text>{t('trainStep.total_epochs_value', { n: config.totalEpoch })}</Text>
            </div>
            <Slider value={config.totalEpoch} onChange={(value) => onConfigChange({ totalEpoch: value })} min={10} max={1000} step={10} disabled={running} />
          </div>
        </Col>

        <Col span={12}>
          <div style={{ marginBottom: 24 }}>
            <div style={{ marginBottom: 8 }}>
              <Text>{t('trainStep.save_every_value', { n: config.saveEpoch })}</Text>
            </div>
            <Slider value={config.saveEpoch} onChange={(value) => onConfigChange({ saveEpoch: value })} min={1} max={SAVE_EPOCH_MAX} step={1} disabled={running} />
          </div>
        </Col>
      </Row>

      {usage && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('trainStep.step_output', { size: formatBytes(usage.train) })}
        </Text>
      )}

      <Collapse ghost style={{ marginTop: 8 }}>
        <Collapse.Panel header={t('trainStep.advanced_settings')} key="advanced">
          <Row gutter={[24, 16]}>
            <Col span={12}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text>{t('trainStep.save_latest_only')}</Text>
                <Switch checked={config.ifSaveLatest} onChange={(checked) => onConfigChange({ ifSaveLatest: checked })} disabled={featuresStatus !== 'done' || running} />
              </div>
            </Col>
            <Col span={12}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text>{t('trainStep.save_every_weights')}</Text>
                <Switch checked={config.ifSaveEveryWeights} onChange={(checked) => onConfigChange({ ifSaveEveryWeights: checked })} disabled={featuresStatus !== 'done' || running} />
              </div>
            </Col>
          </Row>
        </Collapse.Panel>
      </Collapse>
      <Divider style={{ margin: '12px 0' }} />
      <Row justify="space-between" align="middle">
        <Col>
          <Space>
            <ApartmentOutlined />
            <Text strong>{t('trainStep.step_title', { n: 5, stage: t('train.build_index') })}</Text>
            <StageStatusTag status={indexStatus} />
          </Space>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('trainStep.index_tip_manual', { tip: t('train.index_tip') })}
          </Text>
          {usage && (
            <>
              <br />
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('trainStep.step_output', { size: formatBytes(usage.index) })}
              </Text>
            </>
          )}
        </Col>
        <Col>
          <Button icon={<ApartmentOutlined />} onClick={onBuildIndex} loading={indexStatus === 'running'} disabled={featuresStatus !== 'done' || running || indexStatus === 'running'}>
            {getIndexButtonText()}
          </Button>
        </Col>
      </Row>
    </Card>
  )
}
