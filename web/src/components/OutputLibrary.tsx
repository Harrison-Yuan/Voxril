import { useEffect, useMemo, useState } from 'react'
import { Button, Modal, Popover, Spin, Tag, Tooltip, message } from 'antd'
import { AppstoreOutlined, PlayCircleOutlined, CheckCircleOutlined, DeleteOutlined, StarOutlined, StarFilled, ReloadOutlined, FolderOpenOutlined } from '@ant-design/icons'
import { convertFileSrc } from '@tauri-apps/api/core'
import { outputsApi } from '@/api/outputs'
import type { OutputItem } from '@/api/outputs'
import { workspaceApi } from '@/api/workspace'
import { formatBytes, formatDuration } from '@/lib/formatBytes'
import { formatRunDate } from '@/pages/Train/components/BatchTable'
import { useI18n } from '@/i18n'

function SectionHeader({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--color-border-subtle)', fontSize: 13, fontWeight: 600 }}>{children}</div>
}

type Translate = (key: string) => string

/** 把参数快照 JSON 转成「标签 + 值」列表；无法解析时返回空数组。 */
function parseParamSnapshot(json: string | null, t: Translate): { label: string; value: string }[] {
  if (!json) return []
  try {
    const p = JSON.parse(json) as Record<string, unknown>
    const f0Labels: Record<string, string> = {
      rmvpe: 'infer.f0_rmvpe',
      harvest: 'infer.f0_harvest',
      pm: 'infer.f0_pm',
    }
    const num = (v: unknown, digits?: number) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
      if (digits === undefined) return String(v)
      return v.toFixed(digits)
    }
    const rows: { label: string; value: string }[] = []
    if (typeof p.model === 'string' && p.model) rows.push({ label: t('infer.model'), value: p.model })
    if (typeof p.transpose === 'number') {
      rows.push({ label: t('infer.transpose'), value: p.transpose > 0 ? `+${p.transpose}` : String(p.transpose) })
    }
    if (typeof p.f0_method === 'string') {
      rows.push({ label: t('infer.f0_method'), value: f0Labels[p.f0_method] ? t(f0Labels[p.f0_method]) : p.f0_method })
    }
    if (typeof p.index_rate === 'number') rows.push({ label: t('infer.index_rate'), value: num(p.index_rate, 2) })
    if (typeof p.filter_radius === 'number') rows.push({ label: t('infer.filter_radius'), value: num(p.filter_radius) })
    if (typeof p.rms_mix_rate === 'number') rows.push({ label: t('infer.rms_mix'), value: num(p.rms_mix_rate, 2) })
    if (typeof p.protect === 'number') rows.push({ label: t('infer.protect'), value: num(p.protect, 2) })
    if (typeof p.resample_sr === 'number') {
      rows.push({ label: t('infer.resample_sr'), value: p.resample_sr === 0 ? t('infer.resample_follow_model') : `${p.resample_sr} Hz` })
    }
    if (typeof p.vocal_gain === 'number') {
      rows.push({ label: t('infer.vocal_gain'), value: `${p.vocal_gain > 0 ? '+' : ''}${num(p.vocal_gain)} dB` })
    }
    return rows
  } catch {
    return []
  }
}

interface OutputLibraryProps {
  /** 变化时重新拉取列表（如转换/合成产出了新成品） */
  refreshToken: string
  /** 卡片标题，默认「成品库」 */
  title?: string
  /** 仅展示作品（mixed），过滤掉人声轨 */
  onlyWorks?: boolean
}

/** 成品库：按批次分组展示转换/混音结果，支持播放、定稿、星标与删除。 */
export function OutputLibrary({ refreshToken, title, onlyWorks = false }: OutputLibraryProps) {
  const { t } = useI18n()
  const [items, setItems] = useState<OutputItem[]>([])
  const [loading, setLoading] = useState(false)
  const [busyPath, setBusyPath] = useState<string | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      setItems(await outputsApi.list())
    } catch (e: any) {
      message.error(t('library.load_failed', { msg: e?.message || e }))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [refreshToken])

  const visibleItems = useMemo(() => (onlyWorks ? items.filter((i) => i.kind === 'mixed') : items), [items, onlyWorks])

  const groups = useMemo(() => {
    const map = new Map<string, OutputItem[]>()
    for (const item of visibleItems) {
      const key = item.run_id || t('library.unknown_batch')
      const arr = map.get(key) ?? []
      arr.push(item)
      map.set(key, arr)
    }
    return Array.from(map.entries())
      .map(([runId, list]) => {
        const sorted = [...list].sort((a, b) => b.created_at - a.created_at)
        return { runId, list: sorted, voice: sorted.find((i) => i.voice)?.voice || '' }
      })
      .sort((a, b) => (b.list[0]?.created_at ?? 0) - (a.list[0]?.created_at ?? 0))
  }, [visibleItems, t])

  const handleFinalize = async (item: OutputItem) => {
    setBusyPath(item.path)
    try {
      const res = await outputsApi.finalize(item.id)
      message.success(t('library.finalized', { name: res.path.split('/').pop() || '' }))
      await load()
    } catch (e: any) {
      message.error(t('library.finalize_failed', { msg: e?.message || e }))
    } finally {
      setBusyPath(null)
    }
  }

  const handleStar = async (item: OutputItem) => {
    try {
      await outputsApi.setStarred(item.id, !item.starred)
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, starred: !i.starred } : i)))
    } catch (e: any) {
      message.error(t('library.star_failed', { msg: e?.message || e }))
    }
  }

  const handleDelete = (item: OutputItem) => {
    Modal.confirm({
      title: t('library.delete_title'),
      content: t('library.delete_confirm', { name: item.song || item.path.split('/').pop() || '' }),
      okText: t('common.delete'),
      okType: 'danger',
      cancelText: t('common.cancel'),
      onOk: async () => {
        try {
          await outputsApi.remove(item.path)
          message.success(t('library.moved_to_trash'))
          if (playing === item.path) setPlaying(null)
          await load()
        } catch (e: any) {
          message.error(t('library.delete_failed', { msg: e?.message || e }))
        }
      },
    })
  }

  /** 成品落盘在工作区里，用户想拿去别的软件用却找不到路径，所以每条都要能一键定位 */
  const handleReveal = async (item: OutputItem) => {
    try {
      await workspaceApi.revealInFolder(item.path)
    } catch (e: any) {
      message.error(t('library.reveal_failed', { msg: e?.message || e }))
    }
  }

  return (
    <div className="ant-card" style={{ padding: 0 }}>
      <SectionHeader>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AppstoreOutlined style={{ color: 'var(--color-primary-hover)' }} />
          {title ?? t('library.title')}
          <Button size="small" type="text" icon={<ReloadOutlined />} onClick={load} loading={loading} style={{ marginLeft: 'auto' }} />
        </span>
      </SectionHeader>
      <div style={{ padding: 20 }}>
        {loading && visibleItems.length === 0 ? (
          <Spin size="small" />
        ) : visibleItems.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-text-tertiary)' }}>{onlyWorks ? t('library.empty_works') : t('library.empty_outputs')}</div>
        ) : (
          groups.map((group) => (
            <div key={group.runId} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                {/* 批次号是 `260304-1530` 这种内部格式，用户读不懂，展示时转成日期时间 */}
                <code style={{ fontSize: 12, color: 'var(--color-primary-hover)' }} title={group.runId}>
                  {formatRunDate(group.runId)}
                </code>
                {group.voice && <span style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>· {group.voice}</span>}
                <span style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>{t('library.item_count', { count: group.list.length })}</span>
              </div>
              {group.list.map((item) => (
                <div
                  key={item.id}
                  style={{
                    border: '1px solid var(--color-border-subtle)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '8px 12px',
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Tag color={item.kind === 'mixed' ? 'purple' : 'blue'} style={{ marginInlineEnd: 0, fontSize: 11 }}>
                      {item.kind === 'mixed' ? t('library.kind_work') : t('library.kind_vocal')}
                    </Tag>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Tooltip title={item.path} placement="topLeft">
                        <div style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.song || item.path.split('/').pop()}</div>
                      </Tooltip>
                      <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)' }}>
                        {formatDuration(item.duration_secs)} · key{item.transpose >= 0 ? `+${item.transpose}` : item.transpose} · {formatBytes(item.bytes)}
                        {item.finalized ? t('library.finalized_tag') : ''}
                        {item.params_json && (
                          <Popover
                            title={t('library.params_title')}
                            content={
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, maxWidth: 320 }}>
                                {parseParamSnapshot(item.params_json, t).map((row) => (
                                  <div key={row.label} style={{ display: 'flex', gap: 12, justifyContent: 'space-between' }}>
                                    <span style={{ color: 'var(--color-text-tertiary)' }}>{row.label}</span>
                                    <span style={{ wordBreak: 'break-all', textAlign: 'right' }}>{row.value}</span>
                                  </div>
                                ))}
                              </div>
                            }
                          >
                            <span style={{ marginLeft: 8, color: 'var(--color-primary-hover)', cursor: 'pointer' }}>{t('library.params')}</span>
                          </Popover>
                        )}
                      </div>
                    </div>
                    <Button size="small" type="text" icon={<PlayCircleOutlined />} onClick={() => setPlaying(playing === item.path ? null : item.path)} />
                    <Button size="small" type="text" icon={item.starred ? <StarFilled style={{ color: '#fadb14' }} /> : <StarOutlined />} onClick={() => handleStar(item)} />
                    {!item.finalized && (
                      <Button size="small" type="text" icon={<CheckCircleOutlined />} loading={busyPath === item.path} onClick={() => handleFinalize(item)} title={t('library.finalize_tip')} />
                    )}
                    <Button size="small" type="text" icon={<FolderOpenOutlined />} onClick={() => handleReveal(item)} title={t('library.reveal_tip')} />
                    <Button size="small" type="text" danger icon={<DeleteOutlined />} onClick={() => handleDelete(item)} />
                  </div>
                  {playing === item.path && <audio controls autoPlay src={convertFileSrc(item.path)} style={{ width: '100%', marginTop: 8 }} />}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
