import { useEffect, useState } from 'react'
import { Alert, Button, Descriptions, Modal, Space, Tag, Typography, message } from 'antd'
import { CopyOutlined, ExportOutlined, SyncOutlined } from '@ant-design/icons'
import { envApi, type AppInfo } from '@/api/env'
import { useAboutStore } from '@/store/aboutStore'
import { useUpdaterStore } from '@/store/updaterStore'
import { useI18n } from '@/i18n'
import { updateApi } from '@/api/update'
import { VoxMark } from './VoxMark'
import { GUIDE_URLS, LICENSE_URL, NOTICES_URL, RELEASES_URL } from '@/lib/links'

const { Text } = Typography

const DASH = '—'

/** 后端 accelerator 字段 → 文案键。取值与 configs/config.py 的判定链一致。 */
const ABOUT_ACCELERATORS: Record<string, string> = {
  cuda: 'about.accel_cuda',
  mps: 'about.accel_mps',
  cpu: 'about.accel_cpu',
}

/** WebView 内核版本：报障时最常需要的信息，只存在于 UA 里 */
function webviewVersion(): string {
  const ua = navigator.userAgent
  const edge = ua.match(/Edg\/([\d.]+)/)?.[1]
  const chrome = ua.match(/Chrome\/([\d.]+)/)?.[1]
  const safari = ua.match(/Safari\/([\d.]+)/)?.[1]
  if (edge) return `WebView2 ${edge}`
  if (chrome) return `Chromium ${chrome}`
  return `WebKit ${safari ?? DASH}`
}

/**
 * 显卡一行要说清三件不同的事：真有 N 卡、确实没有、以及没探测成。
 * 把「探测失败」讲成「没有显卡」会误导报障。
 */
function gpuText(info: AppInfo | null, t: (key: string) => string): string {
  if (!info) return DASH
  if (info.accelerator === 'mps') return t('about.gpu_apple')
  if (info.nvidia_gpus === null) return t('about.gpu_unknown')
  if (!info.nvidia_gpus.length) return t('about.gpu_none')
  return info.nvidia_gpus.map((g) => (g.total_mib ? `${g.name} ${Math.round(g.total_mib / 1024)}GB` : g.name)).join(' + ')
}

function acceleratorText(info: AppInfo | null, t: (key: string) => string): string {
  if (!info) return DASH
  const key = ABOUT_ACCELERATORS[info.accelerator]
  return key ? t(key) : info.accelerator
}

/**
 * 拼一份纯文本诊断报告。报障时用户复制一次就够了，
 * 不需要截图三四个界面。
 */
function buildDiagnostics(info: AppInfo | null, t: (key: string) => string): string {
  const ua = navigator.userAgent
  if (!info) return `${'Voxril'}\n${t('about.load_failed')}\nUser-Agent: ${ua}`
  return [
    `${info.app_name} ${info.version}`,
    `${t('about.field_channel')}: ${info.update_target}`,
    `${t('about.field_bundle')}: ${info.identifier}`,
    `${t('about.field_os')}: ${info.os} (${info.arch})`,
    `${t('about.field_cores')}: ${info.cpu_cores}`,
    `${t('about.field_gpu')}: ${gpuText(info, t)}`,
    `${t('about.field_webview')}: ${webviewVersion()}`,
    `${t('about.field_python')}: ${info.python_version ?? t('about.not_ready')}`,
    `${t('about.field_torch')}: ${info.torch_version ?? t('about.not_ready')}`,
    `${t('about.field_accelerator')}: ${acceleratorText(info, t)}`,
    `${t('about.field_ffmpeg')}: ${info.ffmpeg_version ?? t('about.not_ready')}`,
    `${t('about.field_data_dir')}: ${info.data_dir}`,
    `${t('about.field_workspace')}: ${info.workspace_root}`,
    `${t('about.field_license')}: ${info.license}`,
    `User-Agent: ${ua}`,
  ].join('\n')
}

/**
 * 关于对话框：版本、构建渠道、运行环境与存储位置，并提供一键复制诊断信息。
 * 全局挂载一份，设置页按钮与 macOS 菜单栏「关于 Voxril」共用。
 */
export default function AboutDialog() {
  const { t, lang } = useI18n()
  const { open, hide } = useAboutStore()
  const checkUpdate = useUpdaterStore((s) => s.check)
  const [result, setResult] = useState<{ info: AppInfo | null; failed: boolean }>({ info: null, failed: false })
  const [manualCopy, setManualCopy] = useState(false)
  const { info, failed } = result

  // 每次打开都重新读取：数据目录与运行环境可能在运行期间被改动。
  // 只在 promise 回调里 setState，避免在 effect 体内同步触发级联渲染。
  useEffect(() => {
    if (!open) return
    let cancelled = false
    envApi
      .getAppInfo()
      .then((next) => !cancelled && setResult({ info: next, failed: false }))
      .catch(() => !cancelled && setResult({ info: null, failed: true }))
    return () => {
      cancelled = true
    }
  }, [open])

  const diagnostics = buildDiagnostics(info, t)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diagnostics)
      message.success(t('about.copied'))
    } catch {
      // WebView 拒绝剪贴板权限时退回手动选择，不要让「复制」变成静默失败
      setManualCopy(true)
      message.info(t('about.copy_hint'))
    }
  }

  const pathItem = (label: string, value: string) => (
    <Descriptions.Item label={label} span={2}>
      <Text copyable={{ text: value, tooltips: [t('about.copy_path'), t('about.copied')] }} style={{ fontSize: 12, wordBreak: 'break-all' }}>
        {value || DASH}
      </Text>
    </Descriptions.Item>
  )

  return (
    <Modal
      open={open}
      onCancel={() => {
        setManualCopy(false)
        hide()
      }}
      width={560}
      title={
        <Space size={10}>
          <VoxMark size={22} />
          <span>{t('about.title')}</span>
        </Space>
      }
      footer={
        <Space>
          <Button icon={<CopyOutlined />} onClick={() => void copy()}>
            {t('about.copy')}
          </Button>
          <Button
            icon={<SyncOutlined />}
            onClick={() => {
              hide()
              void checkUpdate(true)
            }}
          >
            {t('update.check')}
          </Button>
          <Button type="primary" onClick={hide}>
            {t('common.close')}
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" size={14} style={{ width: '100%', paddingTop: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ filter: 'drop-shadow(0 2px 8px rgba(99,102,241,0.45))' }}>
            <VoxMark size={44} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 17, fontWeight: 600 }}>{info?.app_name ?? 'Voxril'}</span>
            <Space size={6}>
              <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                v{info?.version ?? '…'}
              </Tag>
              {info && <Tag style={{ marginInlineEnd: 0 }}>{info.update_target}</Tag>}
            </Space>
          </div>
        </div>

        {failed && <Alert type="warning" showIcon title={t('about.load_failed')} />}

        <Descriptions size="small" column={2} title={t('about.section_app')} styles={{ label: { width: 104 } }}>
          <Descriptions.Item label={t('about.field_version')}>{info?.version ?? DASH}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_channel')}>{info?.update_target ?? DASH}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_bundle')} span={2}>
            <Text style={{ fontSize: 12 }}>{info?.identifier ?? DASH}</Text>
          </Descriptions.Item>
        </Descriptions>

        <Descriptions size="small" column={2} title={t('about.section_system')}>
          <Descriptions.Item label={t('about.field_os')}>{info?.os ?? DASH}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_arch')}>{info?.arch ?? DASH}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_cores')}>{info ? `${info.cpu_cores} ${t('about.cores_unit')}` : DASH}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_gpu')}>{gpuText(info, t)}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_webview')}>{webviewVersion()}</Descriptions.Item>
        </Descriptions>

        <Descriptions size="small" column={2} title={t('about.section_runtime')}>
          <Descriptions.Item label={t('about.field_python')}>{info?.python_version ?? t('about.not_ready')}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_torch')}>{info?.torch_version ?? t('about.not_ready')}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_accelerator')}>{acceleratorText(info, t)}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_ffmpeg')}>{info?.ffmpeg_version ?? t('about.not_ready')}</Descriptions.Item>
          <Descriptions.Item label={t('about.field_license')}>{info?.license ?? DASH}</Descriptions.Item>
        </Descriptions>

        {info && info.accelerator === 'cpu' && (info.nvidia_gpus?.length ?? 0) > 0 && info.torch_cuda === false && (
          <Alert type="info" showIcon message={t('about.gpu_available_title')} description={t('about.gpu_available_desc', { gpu: gpuText(info, t) })} />
        )}

        <Descriptions size="small" column={1} title={t('about.section_storage')} styles={{ label: { width: 104 } }}>
          {pathItem(t('about.field_data_dir'), info?.data_dir ?? '')}
          {pathItem(t('about.field_workspace'), info?.workspace_root ?? '')}
        </Descriptions>

        <Space size={14} wrap>
          <Button
            type="link"
            size="small"
            style={{ padding: 0, height: 'auto', fontSize: 12 }}
            icon={<ExportOutlined />}
            onClick={() => void updateApi.open(lang === 'zh' ? GUIDE_URLS.zh : GUIDE_URLS.en)}
          >
            {t('about.guide')}
          </Button>
          <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12 }} icon={<ExportOutlined />} onClick={() => void updateApi.open(RELEASES_URL)}>
            {t('about.releases')}
          </Button>
          <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12 }} icon={<ExportOutlined />} onClick={() => void updateApi.open(LICENSE_URL)}>
            {t('about.license')}
          </Button>
          <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12 }} icon={<ExportOutlined />} onClick={() => void updateApi.open(NOTICES_URL)}>
            {t('about.notices')}
          </Button>
        </Space>

        {manualCopy && (
          <Typography.Paragraph>
            <pre style={{ margin: 0, maxHeight: 180, overflow: 'auto', fontSize: 11, whiteSpace: 'pre-wrap' }}>{diagnostics}</pre>
          </Typography.Paragraph>
        )}
      </Space>
    </Modal>
  )
}
