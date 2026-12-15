import { useState, useEffect } from 'react'
import { Input, Button, message, Alert, Select, Modal, Space, Spin, Progress, Slider } from 'antd'
import {
  FolderOpenOutlined,
  SaveOutlined,
  ReloadOutlined,
  SettingOutlined,
  ClearOutlined,
  CloudDownloadOutlined,
  SyncOutlined,
  ExportOutlined,
  InfoCircleOutlined,
  SwapOutlined,
  CompassOutlined,
  FileTextOutlined,
} from '@ant-design/icons'
import { invoke } from '@tauri-apps/api/core'
import { getVersion } from '@tauri-apps/api/app'
import { workspaceApi } from '@/api/database'
import { downloadApi } from '@/api/download'
import type { DownloadSettings, DownloadSource, PipSource } from '@/api/download'
import { lyricsApi, MIN_HOLD_CEIL_MS, MIN_HOLD_FLOOR_MS } from '@/api/lyrics'
import type { LyricsSettings } from '@/api/lyrics'
import { updateApi } from '@/api/update'
import { useUpdaterStore } from '@/store/updaterStore'
import { useAboutStore } from '@/store/aboutStore'
import { envApi } from '@/api/env'
import type { DataDirStatus } from '@/api/env'
import { GUIDE_URLS, RELEASES_URL } from '@/lib/links'
import { resetOnboarding } from '@/lib/onboarding'
import { storageApi } from '@/api/storage'
import type { StorageReport } from '@/api/storage'
import { useI18n, type Lang } from '../../i18n'
import { formatBytes } from '@/lib/formatBytes'

/** 下载源选项，顺序即设置页展示顺序。 */
const SOURCE_OPTIONS: { value: DownloadSource; labelKey: string }[] = [
  { value: 'auto', labelKey: 'settings.src_auto' },
  { value: 'official', labelKey: 'settings.src_official' },
  { value: 'cn', labelKey: 'settings.src_cn_mirror' },
  { value: 'custom', labelKey: 'settings.src_custom' },
]

/** pip 源选项。 */
const PIP_SOURCE_OPTIONS: { value: PipSource; labelKey: string }[] = [
  { value: 'auto', labelKey: 'settings.src_auto' },
  { value: 'official', labelKey: 'settings.src_pypi_official' },
  { value: 'tuna', labelKey: 'settings.src_pypi_tuna' },
  { value: 'aliyun', labelKey: 'settings.src_pypi_aliyun' },
  { value: 'custom', labelKey: 'settings.src_custom' },
]

export default function SettingsPage() {
  const { t, lang, setLang } = useI18n()
  const [workspace, setWorkspace] = useState('')
  const [fetching, setFetching] = useState(true)

  // 清理中心
  const [report, setReport] = useState<StorageReport | null>(null)
  const [reportLoading, setReportLoading] = useState(false)
  const [reclaiming, setReclaiming] = useState(false)
  const [deepCleaning, setDeepCleaning] = useState(false)

  // 模型 / 依赖下载源
  const [download, setDownload] = useState<DownloadSettings>({
    source: 'auto',
    hf_endpoint: '',
    gh_proxy: '',
    pip_source: 'auto',
    pip_index: '',
  })
  const [downloadSaving, setDownloadSaving] = useState(false)

  // 歌词字幕：每句最短停留
  const [lyrics, setLyrics] = useState<LyricsSettings>({ min_line_hold_ms: 1200 })

  // 关于 / 检查更新
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const [currentVersion, setCurrentVersion] = useState('')
  const showAbout = useAboutStore((s) => s.show)

  // 数据目录（Python 环境 + 基础模型）
  const [dataDir, setDataDir] = useState<DataDirStatus | null>(null)
  const [dataMigrating, setDataMigrating] = useState(false)
  const [dataMigratePercent, setDataMigratePercent] = useState(0)
  const [dataMigrateLog, setDataMigrateLog] = useState('')
  const [dataMigrateResult, setDataMigrateResult] = useState<string | null>(null)

  const loadDataDir = async () => {
    try {
      setDataDir(await envApi.getDataDirStatus())
    } catch {
      /* 数据目录状态仅用于展示 */
    }
  }

  const loadDownloadSettings = async () => {
    try {
      setDownload(await downloadApi.get())
    } catch {
      /* 下载设置仅用于配置，读取失败保持默认值 */
    }
  }

  const loadLyricsSettings = async () => {
    try {
      setLyrics(await lyricsApi.get())
    } catch {
      /* 读不到就按默认停留时长展示，写入时后端仍会给出真实值 */
    }
  }

  const loadWorkspace = async () => {
    setFetching(true)
    try {
      setWorkspace(await workspaceApi.get())
    } catch {
      message.error(t('common.failed'))
    } finally {
      setFetching(false)
    }
    loadReport()
  }

  const loadReport = async () => {
    setReportLoading(true)
    try {
      setReport(await storageApi.getReport())
    } catch (e: any) {
      message.error(t('settings.storage_scan_failed', { err: e?.message || e }))
    } finally {
      setReportLoading(false)
    }
  }

  useEffect(() => {
    loadWorkspace()
    loadDownloadSettings()
    loadLyricsSettings()
    loadDataDir()
    getVersion()
      .then(setCurrentVersion)
      .catch(() => {})
  }, [])

  const handleSaveDownload = async () => {
    setDownloadSaving(true)
    try {
      await downloadApi.set(download)
      message.success(t('common.done'))
    } catch (e: any) {
      message.error(t('settings.download_save_failed', { err: e?.message || e }))
    } finally {
      setDownloadSaving(false)
    }
  }

  /** 拖完滑块才落盘：边拖边写会打爆 SQLite，也让字幕跟着抖动 */
  const handleSaveLyrics = async (ms: number) => {
    try {
      setLyrics(await lyricsApi.set({ min_line_hold_ms: ms }))
    } catch (e: any) {
      message.error(t('settings.lyrics_save_failed', { err: e?.message || e }))
    }
  }

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true)
    try {
      // 走应用内更新：发现新版本会在标题栏弹出下载 / 安装面板
      await useUpdaterStore.getState().check(true)
      const updater = useUpdaterStore.getState()
      if (updater.phase === 'uptodate') {
        message.success(t('update.up_to_date') + (currentVersion ? ` · v${currentVersion}` : ''))
      }
    } finally {
      setCheckingUpdate(false)
    }
  }

  const openDataDir = async () => {
    if (!dataDir) return
    try {
      await invoke('open_in_finder', { path: dataDir.path })
    } catch {
      /* 打开目录失败不打断设置页 */
    }
  }

  const handleChangeDataDir = async () => {
    if (!dataDir) return
    const { open } = await import('@tauri-apps/plugin-dialog')
    const dir = await open({ directory: true, multiple: false, title: t('datadir.pick_title'), defaultPath: dataDir.path })
    if (!dir || typeof dir !== 'string') return
    // 选中的就是当前目录：无事可做，不该看到"复制数 GB"的迁移确认。
    // 符号链接等变体由后端 paths_equal 兜底短路
    if (dir.replace(/[\\/]+$/, '') === dataDir.path.replace(/[\\/]+$/, '')) {
      message.info(t('datadir.migrate_same'))
      return
    }

    Modal.confirm({
      title: t('datadir.migrate_confirm_title'),
      content: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span>{t('datadir.migrate_confirm_desc')}</span>
          <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{dir}</code>
        </div>
      ),
      okText: t('common.continue'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        setDataMigrating(true)
        setDataMigratePercent(0)
        setDataMigrateLog('')
        try {
          const msg = await envApi.migrateDataDir(dir, (p) => {
            setDataMigratePercent(p.percent)
            setDataMigrateLog(p.message)
          })
          setDataMigratePercent(100)
          await loadDataDir()
          setDataMigrateResult(msg)
        } catch (e: unknown) {
          message.error(t('settings.migrate_failed_detail', { err: e instanceof Error ? e.message : String(e) }))
        } finally {
          setDataMigrating(false)
        }
      },
    })
  }

  const openWorkspace = async () => {
    if (!workspace) return
    try {
      await invoke('open_in_finder', { path: workspace })
    } catch {
      message.error(t('common.failed'))
    }
  }

  const handleReclaim = () => {
    const bytes = report?.reclaimable_now ?? 0
    Modal.confirm({
      title: t('settings.reclaim_confirm_title'),
      content: t('settings.reclaim_confirm_desc', { size: formatBytes(bytes) }),
      okText: t('settings.reclaim_confirm_ok'),
      cancelText: t('common.cancel'),
      onOk: async () => {
        setReclaiming(true)
        try {
          const res = await storageApi.reclaimAll()
          message.success(t('settings.reclaim_done', { size: formatBytes(res.freed_bytes), n: res.batches }))
          await loadReport()
        } catch (e: any) {
          message.error(t('settings.reclaim_failed', { err: e?.message || e }))
        } finally {
          setReclaiming(false)
        }
      },
    })
  }

  const handleDeepClean = async () => {
    setDeepCleaning(true)
    try {
      const res = await storageApi.deepClean()
      message.success(res.freed_gb > 0 ? `${res.message}` : res.message)
      await loadReport()
    } catch (e: any) {
      message.error(t('settings.deep_clean_failed', { err: e?.message || e }))
    } finally {
      setDeepCleaning(false)
    }
  }

  const sourceHint = (() => {
    switch (download.source) {
      case 'official':
        return t('settings.source_hint_official')
      case 'cn':
        return t('settings.source_hint_cn')
      case 'custom':
        return t('settings.source_hint_custom')
      default:
        return t('settings.source_hint_auto')
    }
  })()

  const pipHint = (() => {
    switch (download.pip_source) {
      case 'official':
        return t('settings.pip_hint_official')
      case 'tuna':
        return t('settings.pip_hint_tuna')
      case 'aliyun':
        return t('settings.pip_hint_aliyun')
      case 'custom':
        return t('settings.pip_hint_custom')
      default:
        return t('settings.pip_hint_auto')
    }
  })()

  return (
    <div style={{ maxWidth: 720, margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <div className="icon-badge icon-badge--md" style={{ borderRadius: 10 }}>
          <SettingOutlined />
        </div>
        <div>
          <h1 className="page-header__title">{t('settings.title')}</h1>
          <p className="page-header__subtitle">{t('settings.workspace')}</p>
        </div>
      </div>

      {/* Language Card */}
      <div className="ant-card" style={{ padding: 0, marginBottom: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {t('settings.language')}
        </div>
        <div style={{ padding: 20 }}>
          <Select
            value={lang}
            onChange={(v: Lang) => setLang(v)}
            style={{ width: 200 }}
            options={[
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'English' },
            ]}
          />
          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: '8px 0 0' }}>{t('settings.language_hint')}</p>
        </div>
      </div>

      {/* Lyrics Card */}
      <div className="ant-card" style={{ padding: 0, marginBottom: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <FileTextOutlined />
          {t('settings.lyrics_card')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>
            {t('settings.lyrics_desc')}
          </p>
          <div>
            <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)', marginBottom: 10 }}>
              {t('settings.lyrics_min_hold')} ·{' '}
              {lyrics.min_line_hold_ms === 0
                ? t('settings.lyrics_min_hold_off')
                : t('settings.lyrics_min_hold_value', {
                    sec: (lyrics.min_line_hold_ms / 1000).toFixed(1),
                  })}
            </div>
            <Slider
              min={MIN_HOLD_FLOOR_MS}
              max={MIN_HOLD_CEIL_MS}
              step={200}
              marks={{ 0: '0', 1200: '1.2s', 2000: '2s', 4000: '4s' }}
              value={lyrics.min_line_hold_ms}
              tooltip={{
                formatter: (v) =>
                  !v || v <= 0
                    ? t('settings.lyrics_min_hold_off')
                    : t('settings.lyrics_min_hold_value', { sec: ((v as number) / 1000).toFixed(1) }),
              }}
              onChange={(v: number) => setLyrics((s) => ({ ...s, min_line_hold_ms: v }))}
              onChangeComplete={(v: number) => handleSaveLyrics(v)}
            />
          </div>
          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: 0 }}>
            {t('settings.lyrics_hint')}
          </p>
        </div>
      </div>

      {/* Model Download Source Card */}
      <div className="ant-card" style={{ padding: 0, marginBottom: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <CloudDownloadOutlined />
          {t('settings.download_card')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>{t('settings.download_desc')}</p>

          <Select
            value={download.source}
            onChange={(v: DownloadSource) => setDownload((d) => ({ ...d, source: v }))}
            style={{ width: 240 }}
            options={SOURCE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
          />
          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: 0 }}>{sourceHint}</p>

          {download.source === 'custom' && (
            <>
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--color-text-tertiary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    marginBottom: 8,
                  }}
                >
                  {t('settings.hf_endpoint')}
                </div>
                <Input value={download.hf_endpoint} onChange={(e) => setDownload((d) => ({ ...d, hf_endpoint: e.target.value }))} placeholder="https://hf-mirror.com" />
              </div>
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--color-text-tertiary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    marginBottom: 8,
                  }}
                >
                  {t('settings.gh_proxy')}
                </div>
                <Input value={download.gh_proxy} onChange={(e) => setDownload((d) => ({ ...d, gh_proxy: e.target.value }))} placeholder="https://ghfast.top" />
              </div>
            </>
          )}

          <div style={{ height: 1, background: 'var(--color-border-subtle)', margin: '4px 0' }} />

          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{t('settings.pip_source')}</div>
            <Select
              value={download.pip_source}
              onChange={(v: PipSource) => setDownload((d) => ({ ...d, pip_source: v }))}
              style={{ width: 240 }}
              options={PIP_SOURCE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            />
          </div>
          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: 0 }}>{pipHint}</p>

          {download.pip_source === 'custom' && (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{t('settings.pip_index')}</div>
              <Input value={download.pip_index} onChange={(e) => setDownload((d) => ({ ...d, pip_index: e.target.value }))} placeholder="https://pypi.tuna.tsinghua.edu.cn/simple" />
            </div>
          )}

          <div>
            <Button type="primary" icon={<SaveOutlined />} onClick={handleSaveDownload} loading={downloadSaving}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      </div>

      {/* Workspace Card */}
      <div className="ant-card" style={{ padding: 0, marginBottom: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {t('settings.workspace')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>{t('settings.workspace_desc')}</p>

          <div
            style={{
              padding: '10px 14px',
              background: 'var(--color-bg-base)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--radius-lg)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <FolderOpenOutlined style={{ color: 'var(--color-primary-hover)', flexShrink: 0 }} />
            <code style={{ fontSize: 12, color: 'var(--color-text-secondary)', wordBreak: 'break-all', flex: 1 }}>{fetching ? t('common.loading') : workspace || t('common.no_data')}</code>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <Button icon={<FolderOpenOutlined />} onClick={openWorkspace} disabled={!workspace}>
              {t('settings.workspace_open')}
            </Button>
            <Button icon={<ReloadOutlined />} onClick={loadWorkspace}>
              {t('common.refresh')}
            </Button>
          </div>

          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: 0 }}>{t('settings.workspace_follow_data')}</p>
        </div>
      </div>

      {/* Data Directory Card */}
      <div className="ant-card" style={{ padding: 0, marginBottom: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <FolderOpenOutlined />
          {t('datadir.card_title')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ fontSize: 13, color: 'var(--color-text-secondary)', margin: 0 }}>{t('datadir.card_desc')}</p>

          <div
            style={{
              padding: '10px 14px',
              background: 'var(--color-bg-base)',
              border: '1px solid var(--color-border-subtle)',
              borderRadius: 'var(--radius-lg)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <FolderOpenOutlined style={{ color: 'var(--color-primary-hover)', flexShrink: 0 }} />
            <code style={{ fontSize: 12, color: 'var(--color-text-secondary)', wordBreak: 'break-all', flex: 1 }}>{dataDir?.path || t('common.loading')}</code>
          </div>

          <Space wrap>
            <Button icon={<SwapOutlined />} onClick={handleChangeDataDir} loading={dataMigrating} disabled={dataMigrating || !dataDir}>
              {t('datadir.change')}
            </Button>
            <Button icon={<FolderOpenOutlined />} onClick={openDataDir} disabled={!dataDir}>
              {t('datadir.open')}
            </Button>
          </Space>

          {dataMigrating && (
            <div>
              <Progress percent={dataMigratePercent} size="small" status="active" />
              <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{dataMigrateLog}</span>
            </div>
          )}

          <Alert type="info" showIcon style={{ fontSize: 12 }} title={t('datadir.migrate_note')} />
        </div>
      </div>

      {/* Cleanup Center Card */}
      <div className="ant-card" style={{ padding: 0 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <ClearOutlined />
          {t('settings.cleanup_card')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {reportLoading && !report ? (
            <Spin size="small" />
          ) : report ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  padding: '12px 16px',
                  background: 'var(--color-bg-base)',
                  border: '1px solid var(--color-border-subtle)',
                  borderRadius: 'var(--radius-lg)',
                }}
              >
                <div>
                  <div style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{t('settings.reclaimable_now')}</div>
                  <div style={{ fontSize: 22, fontWeight: 600 }}>{formatBytes(report.reclaimable_now)}</div>
                </div>
                <Button type="primary" icon={<ClearOutlined />} onClick={handleReclaim} loading={reclaiming} disabled={report.reclaimable_now <= 0}>
                  {t('settings.reclaim')}
                </Button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {report.zones.map((zone) => (
                  <div key={zone.key} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ color: 'var(--color-text-secondary)' }}>{zone.label}</div>
                      <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>{zone.note}</div>
                    </div>
                    <div style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatBytes(zone.bytes)}</div>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  paddingTop: 4,
                }}
              >
                <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{t('settings.deep_clean_note')}</span>
                <Button size="small" onClick={handleDeepClean} loading={deepCleaning}>
                  {t('settings.deep_clean_btn')}
                </Button>
              </div>

              <div>
                <Button size="small" icon={<ReloadOutlined />} onClick={loadReport} loading={reportLoading}>
                  {t('common.refresh')}
                </Button>
              </div>
            </>
          ) : (
            <Button size="small" onClick={loadReport} loading={reportLoading}>
              {t('settings.scan_storage')}
            </Button>
          )}
        </div>
      </div>

      {/* About Card */}
      <div className="ant-card" style={{ padding: 0, marginTop: 20 }}>
        <div
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--color-border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <InfoCircleOutlined />
          {t('about.title')}
        </div>
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>
              {t('settings.version')}
              {currentVersion ? ` · v${currentVersion}` : ''}
            </span>
            <Space size={8}>
              <Button size="small" icon={<InfoCircleOutlined />} onClick={showAbout}>
                {t('about.details')}
              </Button>
              <Button size="small" icon={<SyncOutlined />} loading={checkingUpdate} onClick={handleCheckUpdate}>
                {t('update.check')}
              </Button>
            </Space>
          </div>

          <Space size={16} wrap>
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: 'auto', fontSize: 12 }}
              icon={<ExportOutlined />}
              onClick={() => void updateApi.open(lang === 'zh' ? GUIDE_URLS.zh : GUIDE_URLS.en)}
            >
              {t('about.guide')}
            </Button>
            <Button
              type="link"
              size="small"
              style={{ padding: 0, height: 'auto', fontSize: 12 }}
              icon={<CompassOutlined />}
              onClick={() => {
                resetOnboarding()
                message.success(t('settings.onboarding_reopened'))
              }}
            >
              {t('settings.reopen_onboarding')}
            </Button>
            <Button type="link" size="small" style={{ padding: 0, height: 'auto', fontSize: 12 }} icon={<ExportOutlined />} onClick={() => void updateApi.open(RELEASES_URL)}>
              {t('about.releases')}
            </Button>
          </Space>
        </div>
      </div>

      {/* 数据目录迁移结果：旧数据已清理，必须重启才能继续使用 */}
      <Modal
        open={dataMigrateResult !== null}
        title={t('datadir.migrate_done')}
        closable={false}
        maskClosable={false}
        keyboard={false}
        footer={[
          <Button key="restart" type="primary" icon={<ReloadOutlined />} onClick={() => void envApi.restart()}>
            {t('datadir.restart')}
          </Button>,
        ]}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 13 }}>{dataMigrateResult}</span>
          <span style={{ fontSize: 12, color: 'var(--color-text-tertiary)' }}>{t('datadir.migrate_restart_hint')}</span>
        </div>
      </Modal>

    </div>
  )
}
