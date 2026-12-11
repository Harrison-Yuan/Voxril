import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Alert, AutoComplete, Button, Card, Form, Input, Space, Tag, Typography, message } from 'antd'
import { AudioOutlined, FolderOpenOutlined, CheckCircleOutlined, InboxOutlined } from '@ant-design/icons'
import { onDropEvent, recordApi } from '@/api/record'
import { workspaceApi } from '@/api/workspace'
import type { ExperimentConfig } from '../hooks/useExperimentConfig'
import { formatBytes } from '@/lib/formatBytes'
import { useI18n } from '@/i18n'

const { Text } = Typography

interface RecordStepProps {
  config: ExperimentConfig
  running: boolean
  hasStartedWorkflow: boolean
  experimentOptions: string[]
  /** 向导每完成一次自增，用于刷新段数 */
  recordedNonce: number
  onConfigChange: (values: Partial<ExperimentConfig>) => void
  onExpDirChange: (expDir: string) => void
  onSelectDirectory: () => void
  onRecord: () => void
}

interface ExpNameInputProps {
  /** 当前已生效的实验名 */
  value: string
  /** 已有实验名，供下拉候选 */
  options: string[]
  disabled: boolean
  placeholder: string
  /** 改名落定（失焦 / 回车 / 选候选）时回调 */
  onCommit: (name: string) => void
}

const optionStyle: CSSProperties = {
  border: '1px solid var(--color-border-default)',
  borderRadius: 10,
  padding: 16,
  height: '100%',
  background: 'var(--color-bg-elevated)',
}

const optionPrimaryStyle: CSSProperties = {
  ...optionStyle,
  border: '1px solid var(--color-primary-border)',
  background: 'var(--color-primary-subtle)',
}

/** 导入块用虚线，暗示它同时是拖放目标 */
const importOptionStyle: CSSProperties = {
  ...optionStyle,
  borderStyle: 'dashed',
  borderColor: 'var(--color-border-strong)',
}

const importDropActiveStyle: CSSProperties = {
  ...importOptionStyle,
  border: '1px dashed var(--color-primary)',
  background: 'var(--color-primary-subtle)',
}

const dropBarStyle: CSSProperties = {
  marginTop: 12,
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px dashed var(--color-border-subtle)',
  background: 'var(--color-bg-elevated)',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
}

/**
 * 实验名输入。打字只改组件内部的草稿，失焦 / 回车 / 选候选才算改名落定。
 *
 * 不能像普通输入框那样 `onChange` 直接回写 `expDir`：它是实验主键，父级一旦
 * 看到它变化就会按新名字重载配置（未命中时整套参数被拍回默认值）、关掉日志流、
 * 重开磁盘路径查询 —— 逐个字符敲下去就是一串提示加一次配置丢失。
 *
 * 调用方用 `key={已提交的名字}` 挂载它：外部改名（录音向导回写、`?voice=` 深链）
 * 时整块重挂，未提交的草稿自然丢弃，不需要额外同步。
 */
const ExpNameInput = ({ value, options, disabled, placeholder, onCommit }: ExpNameInputProps) => {
  const [draft, setDraft] = useState(value)
  /** 一次回车可能同时触发 onSelect 与 onKeyDown，用它挡掉同一轮里的重复提交 */
  const submittedRef = useRef(value)

  const commit = (raw: string) => {
    const next = raw.trim()
    if (!next || next === value || next === submittedRef.current) {
      // 空名等于没起名，或者这一轮已经交过了：弹回当前生效的名字
      setDraft(value)
      return
    }
    submittedRef.current = next
    setDraft(next)
    onCommit(next)
  }

  return (
    <AutoComplete
      value={draft}
      onChange={setDraft}
      onSelect={(selected) => commit(selected)}
      onBlur={() => commit(draft)}
      onKeyDown={(event) => {
        // 输入法候选框里的回车是确认汉字，不是确认改名
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit(draft)
      }}
      options={options.map((name) => ({ value: name }))}
      placeholder={placeholder}
      disabled={disabled}
      filterOption={(inputValue, option) =>
        String(option?.value ?? '')
          .toUpperCase()
          .includes(String(inputValue).toUpperCase())
      }
    >
      <Input />
    </AutoComplete>
  )
}

/** 步骤 1：准备声音素材 —— 内置录制向导、导入已有文件夹，或直接把素材拖到卡片上。 */
export const RecordStep = ({
  config,
  running,
  hasStartedWorkflow,
  experimentOptions,
  recordedNonce,
  onConfigChange,
  onExpDirChange,
  onSelectDirectory,
  onRecord,
}: RecordStepProps) => {
  const { t } = useI18n()
  const [takes, setTakes] = useState<{ count: number; bytes: number } | null>(null)
  /** 录音落盘目录，由后端按工作区布局解析，不前端拼路径 */
  const [recordingsDir, setRecordingsDir] = useState('')
  const [dropInside, setDropInside] = useState(false)
  const [dropCount, setDropCount] = useState(0)
  const [importedNonce, setImportedNonce] = useState(0)
  const importRef = useRef<HTMLDivElement>(null)
  const voice = config.expDir.trim()
  const ready = Boolean(config.trainsetDir)

  /** 坐标已由 onDropEvent 归一成 CSS 像素，直接与 DOM 矩形比对 */
  const hitsImportBox = (x: number, y: number) => {
    const el = importRef.current
    if (!el) return false
    const rect = el.getBoundingClientRect()
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
  }

  const handleDrop = async (paths: string[]) => {
    setDropInside(false)
    setDropCount(0)
    if (running) return
    if (!voice) {
      message.warning(t('trainStep.drop_voice_required'))
      return
    }
    try {
      const result = await recordApi.importMedia(voice, paths)
      onConfigChange({ trainsetDir: result.dir })
      setImportedNonce((n) => n + 1)
      if (result.source === 'workspace') {
        message.success(
          result.skipped > 0
            ? t('trainStep.drop_imported_skipped', { count: result.imported, skipped: result.skipped })
            : t('trainStep.drop_imported', { count: result.imported }),
        )
      } else {
        message.success(t('trainStep.drop_folder_used'))
      }
    } catch (error) {
      message.error(t('trainStep.drop_failed', { detail: String(error) }))
    }
  }

  /**
   * 训练页的日志与进度流会持续触发重渲染，直接把回调写进依赖会让监听反复
   * 注销/重注册，drop 事件落在重注册的异步空窗里就被丢掉。所以监听只注册一次，
   * 逻辑走 ref 取最新闭包。
   */
  const dropLogicRef = useRef({ handleDrop, hitsImportBox })
  dropLogicRef.current = { handleDrop, hitsImportBox }

  useEffect(() => {
    let alive = true
    const unlisten = onDropEvent((event) => {
      if (!alive) return
      const { handleDrop: drop, hitsImportBox: hits } = dropLogicRef.current
      if (event.type === 'leave') {
        setDropInside(false)
        return
      }
      if (event.type === 'over') {
        setDropInside(hits(event.x, event.y))
        return
      }
      setDropCount(event.paths.length)
      const inside = hits(event.x, event.y)
      setDropInside(inside)
      if (event.type === 'drop' && inside) void drop(event.paths)
    })
    return () => {
      alive = false
      unlisten.then((fn) => fn()).catch(() => {})
    }
  }, [])

  useEffect(() => {
    let alive = true
    if (!voice) {
      setTakes(null)
      setRecordingsDir('')
      return
    }
    recordApi
      .list(voice)
      .then((res) => {
        if (!alive) return
        setRecordingsDir(res.dir)
        setTakes({ count: res.files.length, bytes: res.files.reduce((sum, item) => sum + item.bytes, 0) })
      })
      .catch(() => {
        if (alive) {
          setTakes(null)
          setRecordingsDir('')
        }
      })
    return () => {
      alive = false
    }
  }, [voice, recordedNonce, importedNonce])

  const revealRecordingsDir = async () => {
    if (!recordingsDir) return
    try {
      await workspaceApi.openInFinder(recordingsDir)
    } catch (error) {
      message.error(t('trainStep.reveal_failed', { detail: String(error) }))
    }
  }

  return (
    <Card
      title={
        <Space>
          <Text>{t('trainStep.step_title', { n: 1, stage: t('trainStep.record_stage') })}</Text>
          {ready ? (
            <Tag color="success">{t('trainStep.record_ready')}</Tag>
          ) : (
            <Tag color="warning">{t('trainStep.record_not_ready')}</Tag>
          )}
        </Space>
      }
      size="small"
      extra={
        <Button type="primary" icon={<AudioOutlined />} onClick={onRecord} disabled={running}>
          {ready ? t('trainStep.record_more') : t('record.title')}
        </Button>
      }
    >
      <Text type="secondary" style={{ display: 'block', marginBottom: 16, fontSize: 13 }}>
        {t('trainStep.record_lead')}
      </Text>

      {/* 名字先于素材：它决定素材落到哪个目录，也决定翻唱页里这个音色叫什么 */}
      <Form.Item label={t('train.exp_name')} required extra={hasStartedWorkflow ? t('trainStep.exp_switch_extra') : t('trainStep.exp_input_extra')} style={{ marginBottom: 16 }}>
        <ExpNameInput
          key={config.expDir}
          value={config.expDir}
          options={experimentOptions}
          disabled={running}
          placeholder={t('trainStep.exp_placeholder')}
          onCommit={onExpDirChange}
        />
      </Form.Item>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 16 }}>
        <div style={optionPrimaryStyle}>
          <Space align="start">
            <AudioOutlined style={{ fontSize: 18, color: 'var(--color-primary)', marginTop: 2 }} />
            <div>
              <Space size={6}>
                <Text strong>{t('trainStep.record_option_record')}</Text>
                <Tag color="purple">{t('record.pkg_recommended')}</Tag>
              </Space>
              <br />
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('trainStep.record_option_record_desc')}
              </Text>
              <div style={{ marginTop: 10 }}>
                <Button type="primary" icon={<AudioOutlined />} onClick={onRecord} disabled={running}>
                  {t('record.title')}
                </Button>
              </div>
              {/* 录完要知道文件在哪，否则想回听或手动整理根本找不到 */}
              {recordingsDir && (
                <div style={{ marginTop: 10 }}>
                  <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    {t('record.take_dir')}
                  </Text>
                  <Text
                    code
                    copyable={{ text: recordingsDir, tooltips: [t('record.copy_path'), t('record.path_copied')] }}
                    style={{ fontSize: 12, wordBreak: 'break-all' }}
                  >
                    {recordingsDir}
                  </Text>
                  <div style={{ marginTop: 6 }}>
                    <Button size="small" icon={<FolderOpenOutlined />} onClick={revealRecordingsDir}>
                      {t('record.reveal_dir')}
                    </Button>
                  </div>
                </div>
              )}
              {takes && takes.count > 0 && (
                <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                  {t('trainStep.record_take_count', { count: takes.count, size: formatBytes(takes.bytes) })}
                </Text>
              )}
            </div>
          </Space>
        </div>

        {/* 唯一的拖放热区：原生拖放只给坐标，所以矩形取自这一块 */}
        <div ref={importRef} style={dropInside ? importDropActiveStyle : importOptionStyle}>
          <Space align="start">
            <InboxOutlined
              style={{ fontSize: 18, marginTop: 2, color: dropInside ? 'var(--color-primary)' : 'var(--color-text-tertiary)' }}
            />
            <div>
              <Text strong>{dropInside ? t('trainStep.drop_overlay', { n: dropCount }) : t('trainStep.record_option_import')}</Text>
              <br />
              <Text type="secondary" style={{ fontSize: 12 }}>
                {dropInside ? t('trainStep.drop_overlay_sub') : t('trainStep.record_option_import_desc')}
              </Text>
              <div style={{ marginTop: 10 }}>
                <Button icon={<FolderOpenOutlined />} onClick={onSelectDirectory} disabled={running}>
                  {t('trainStep.select_folder')}
                </Button>
              </div>
              <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                {t('trainStep.drop_in_this_box')}
              </Text>
            </div>
          </Space>
        </div>
      </div>

      {ready ? (
        <Alert
          type="success"
          showIcon
          icon={<CheckCircleOutlined />}
          message={t('trainStep.trainset_configured')}
          description={
            <Space direction="vertical" size={2}>
              <Text style={{ fontSize: 12 }}>{t('trainStep.current_path', { path: config.trainsetDir })}</Text>
              {takes && takes.count > 0 ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('trainStep.record_take_count', { count: takes.count, size: formatBytes(takes.bytes) })}
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('trainStep.record_imported_hint')}
                </Text>
              )}
            </Space>
          }
        />
      ) : (
        <Alert type="warning" showIcon message={t('trainStep.record_pending')} description={t('trainStep.record_requirement')} />
      )}

      <div style={dropBarStyle}>
        <InboxOutlined style={{ fontSize: 15, color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
        <Text type="secondary" style={{ fontSize: 12 }}>
          {t('trainStep.drop_bar')}
        </Text>
      </div>
    </Card>
  )
}
