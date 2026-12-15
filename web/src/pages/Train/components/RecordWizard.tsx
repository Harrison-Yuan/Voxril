import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Divider, Input, Modal, Progress, Select, Space, Steps, Tag, Typography } from 'antd'
import {
  AudioOutlined,
  CheckCircleOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
  RightOutlined,
  SoundOutlined,
} from '@ant-design/icons'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { useI18n } from '@/i18n'
import { recordApi, type RecordingDevice, type RecordingLevel, type TakeStats } from '@/api/record'
import { workspaceApi } from '@/api/workspace'
import { TakePlayer } from '@/components/TakePlayer'
import {
  buildTracks,
  formatDuration,
  lineSeconds,
  packageMinutes,
  scriptFor,
  trackSeconds,
  type PackageId,
  type RecordingTrack,
} from '../recordScripts'

const { Text, Paragraph } = Typography

interface RecordWizardProps {
  open: boolean
  initialVoice: string
  onClose: () => void
  /** 完成录音：回传声音名与训练目录，由训练页写入配置 */
  onFinish: (voice: string, dir: string) => void
}

const PACKAGES: PackageId[] = ['quick', 'standard', 'singing']

function toDbfs(value: number): string {
  if (!Number.isFinite(value) || value <= 1e-6) return '-∞'
  return (20 * Math.log10(value)).toFixed(1)
}

function looksLikeBluetooth(name: string): boolean {
  const lower = name.toLowerCase()
  return ['airpods', 'bluetooth', 'wireless', '蓝牙'].some((k) => lower.includes(k))
}

export function RecordWizard({ open, initialVoice, onClose, onFinish }: RecordWizardProps) {
  const { t, lang } = useI18n()
  const scriptLang = lang === 'zh' ? 'zh' : 'en'
  const script = useMemo(() => scriptFor(scriptLang), [scriptLang])

  const [step, setStep] = useState(0)
  const [voice, setVoice] = useState('')
  const [devices, setDevices] = useState<RecordingDevice[]>([])
  const [device, setDevice] = useState('')
  const [pkg, setPkg] = useState<PackageId>('standard')
  const [trackIndex, setTrackIndex] = useState(0)
  const [takes, setTakes] = useState<Record<number, TakeStats>>({})
  const [dir, setDir] = useState('')
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [level, setLevel] = useState<RecordingLevel | null>(null)
  const [testStats, setTestStats] = useState<TakeStats | null>(null)
  const [existing, setExisting] = useState(0)
  const [error, setError] = useState('')

  const sessionRef = useRef('')
  const levelUnlistenRef = useRef<UnlistenFn | null>(null)
  const testTimerRef = useRef<number | null>(null)
  const linesBoxRef = useRef<HTMLDivElement | null>(null)
  const lineRefs = useRef<Array<HTMLDivElement | null>>([])

  const tracks = useMemo(() => buildTracks(script, pkg), [script, pkg])
  const track: RecordingTrack | undefined = tracks[Math.min(trackIndex, tracks.length - 1)]
  const selectedDevice = devices.find((d) => d.name === device)
  const recorded = useMemo(() => Object.values(takes), [takes])
  const totalMs = recorded.reduce((sum, take) => sum + take.durationMs, 0)
  const allTracksDone = tracks.length > 0 && tracks.every((_, i) => Boolean(takes[i]))
  /** 当前段刚录完的回放对象；也是「上一段回看」的入口 */
  const currentTake = takes[trackIndex]

  // 当前正在读第几句：用采集流的秒数去对逐句累计时长
  const cumulative = useMemo(() => {
    if (!track) return []
    let acc = 0
    return track.lines.map((line) => {
      acc += lineSeconds(line, scriptLang)
      return acc
    })
  }, [track, scriptLang])

  const activeLine = recording && level && cumulative.length > 0
    ? cumulative.findIndex((end) => level.seconds < end)
    : -1

  const loadDevices = useCallback(async () => {
    try {
      const list = await recordApi.devices()
      setDevices(list)
      setDevice((prev) => prev || list.find((d) => d.isDefault)?.name || list[0]?.name || '')
    } catch (e) {
      setError(String(e))
    }
  }, [])

  // 每次打开重置会话
  useEffect(() => {
    if (!open) return
    setStep(0)
    setVoice(initialVoice.trim())
    setPkg('standard')
    setTrackIndex(0)
    setTakes({})
    setDir('')
    setRecording(false)
    setBusy(false)
    setTesting(false)
    setLevel(null)
    setTestStats(null)
    setError('')
    sessionRef.current = Date.now().toString(36)
    void loadDevices()
  }, [open, initialVoice, loadDevices])

  // 实时电平
  useEffect(() => {
    if (!open) return
    let alive = true
    recordApi
      .onLevel((payload) => {
        if (alive) setLevel(payload)
      })
      .then((unlisten) => {
        if (alive) levelUnlistenRef.current = unlisten
        else unlisten()
      })
      .catch(() => undefined)
    return () => {
      alive = false
      levelUnlistenRef.current?.()
      levelUnlistenRef.current = null
    }
  }, [open])

  // 已有录音数量
  useEffect(() => {
    if (!open || !voice.trim()) {
      setExisting(0)
      return
    }
    const timer = window.setTimeout(() => {
      recordApi
        .list(voice.trim())
        .then((res) => {
          setExisting(res.files.length)
          setDir((prev) => prev || res.dir)
        })
        .catch(() => setExisting(0))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [open, voice])

  useEffect(
    () => () => {
      if (testTimerRef.current) window.clearTimeout(testTimerRef.current)
      // 离开页面时别把采集流留在后台
      void recordApi.cancel()
    },
    [],
  )

  // 提词器跟随当前句滚动
  useEffect(() => {
    if (activeLine < 0) return
    const line = lineRefs.current[activeLine]
    const box = linesBoxRef.current
    if (!line || !box) return
    box.scrollTop = Math.max(0, line.offsetTop - box.clientHeight / 2)
  }, [activeLine])

  // 切换段落时回到顶部
  useEffect(() => {
    if (linesBoxRef.current) linesBoxRef.current.scrollTop = 0
  }, [trackIndex, pkg])

  const requireVoice = () => {
    if (!voice.trim()) {
      setError(t('record.name_required'))
      return false
    }
    return true
  }

  const handleClose = () => {
    if (recording || testing) {
      Modal.confirm({
        title: t('record.close_confirm'),
        onOk: async () => {
          try {
            await recordApi.cancel()
          } finally {
            setRecording(false)
            setTesting(false)
            onClose()
          }
        },
      })
      return
    }
    onClose()
  }

  const runTest = async () => {
    if (!requireVoice() || testing) return
    setError('')
    setTesting(true)
    setTestStats(null)
    try {
      await recordApi.start(voice.trim(), device, `test-${Date.now().toString(36)}.wav`)
      await new Promise<void>((resolve) => {
        testTimerRef.current = window.setTimeout(resolve, 3000)
      })
      const stats = await recordApi.stop()
      setTestStats(stats)
      await recordApi.remove(stats.path)
    } catch (e) {
      setError(String(e))
      try {
        await recordApi.cancel()
      } catch {
        /* 已停止 */
      }
    } finally {
      if (testTimerRef.current) {
        window.clearTimeout(testTimerRef.current)
        testTimerRef.current = null
      }
      setTesting(false)
    }
  }

  const startTake = async () => {
    if (recording || busy || !requireVoice()) return
    setError('')
    setBusy(true)
    try {
      const fileName = `${sessionRef.current}-t${String(trackIndex + 1).padStart(2, '0')}.wav`
      const res = await recordApi.start(voice.trim(), device, fileName)
      setDir(res.dir)
      setLevel(null)
      setRecording(true)
    } catch (e) {
      setError(t('record.take_failed', { detail: String(e) }))
    } finally {
      setBusy(false)
    }
  }

  const stopTake = async () => {
    if (!recording) return
    setRecording(false)
    try {
      const stats = await recordApi.stop()
      if (stats.durationMs < 3000) {
        await recordApi.remove(stats.path)
        setError(t('record.too_short'))
        return
      }
      setTakes((prev) => ({ ...prev, [trackIndex]: stats }))
      // 停在原段上让用户先回放确认，确认满意再手动进下一段
    } catch (e) {
      setError(t('record.take_failed', { detail: String(e) }))
    }
  }

  const isLastTrack = trackIndex >= tracks.length - 1

  const nextTake = () => {
    if (recording) return
    if (isLastTrack) {
      setStep(3)
      return
    }
    setTrackIndex((prev) => Math.min(prev + 1, tracks.length - 1))
  }

  const revealDir = async () => {
    if (!dir) return
    try {
      await workspaceApi.openInFinder(dir)
    } catch (e) {
      setError(String(e))
    }
  }

  const redoTrack = async () => {
    if (recording) return
    const existingTake = takes[trackIndex]
    if (existingTake) {
      try {
        await recordApi.remove(existingTake.path)
      } catch {
        /* 文件可能已被清理 */
      }
      setTakes((prev) => {
        const next = { ...prev }
        delete next[trackIndex]
        return next
      })
    }
    await startTake()
  }

  const skipTrack = () => {
    if (recording) return
    if (trackIndex >= tracks.length - 1) {
      setStep(3)
      return
    }
    setTrackIndex((prev) => prev + 1)
  }

  const goCheck = () => {
    if (recording) {
      setError(t('record.recording_in_progress'))
      return
    }
    setStep(3)
  }

  const verdicts = useMemo(() => {
    if (recorded.length === 0) {
      return [{ ok: false, text: t('record.verdict_no_takes') }]
    }
    const list: { ok: boolean; text: string }[] = []
    if (totalMs < 5 * 60 * 1000) {
      list.push({ ok: false, text: t('record.verdict_very_short') })
    } else if (totalMs < 10 * 60 * 1000) {
      list.push({ ok: false, text: t('record.verdict_short') })
    }
    const clipping = recorded.filter((take) => take.clippingRatio > 0.0005).length
    if (clipping > 0) list.push({ ok: false, text: t('record.verdict_clip', { n: clipping }) })
    const short = recorded.filter((take) => take.durationMs < 10_000).length
    if (short > 0) list.push({ ok: false, text: t('record.verdict_short_takes', { n: short }) })
    if (testStats && testStats.rmsDbfs > -35) {
      list.push({ ok: false, text: t('record.verdict_noise') })
    }
    const sampleRate = recorded[0]?.sampleRate ?? selectedDevice?.sampleRate ?? 0
    if (sampleRate > 0 && sampleRate < 44100) {
      list.push({ ok: false, text: t('record.verdict_sr') })
    }
    if (list.length === 0) list.push({ ok: true, text: t('record.verdict_ok') })
    return list
  }, [recorded, totalMs, testStats, selectedDevice, t])

  const noiseVerdict = testStats
    ? testStats.rmsDbfs <= -45
      ? t('record.noise_good')
      : testStats.rmsDbfs <= -35
        ? t('record.noise_ok')
        : t('record.noise_bad')
    : ''

  const levelPercent = level ? Math.max(0, Math.min(100, ((level.rmsDbfs + 60) / 60) * 100)) : 0

  const stepFooter = (() => {
    if (step === 0) {
      return (
        <Space>
          <Button onClick={handleClose}>{t('common.cancel')}</Button>
          <Button
            type="primary"
            onClick={() => {
              if (!requireVoice()) return
              setError('')
              setStep(1)
            }}
          >
            {t('record.step_next')}
          </Button>
        </Space>
      )
    }
    if (step === 1) {
      return (
        <Space>
          <Button onClick={() => setStep(0)}>{t('record.step_back')}</Button>
          <Button type="primary" onClick={() => setStep(2)}>
            {t('record.begin')}
          </Button>
        </Space>
      )
    }
    if (step === 2) {
      return (
        <Space>
          <Button onClick={() => setStep(1)} disabled={recording}>
            {t('record.step_back')}
          </Button>
          <Button type="primary" onClick={goCheck}>
            {t('record.check_now')}
          </Button>
        </Space>
      )
    }
    return (
      <Space>
        <Button onClick={() => setStep(2)}>{t('record.retake')}</Button>
        <Button
          type="primary"
          icon={<CheckCircleOutlined />}
          disabled={recorded.length === 0 || !dir}
          onClick={() => onFinish(voice.trim(), dir)}
        >
          {t('record.finish')}
        </Button>
      </Space>
    )
  })()

  return (
    <Modal
      open={open}
      title={t('record.title')}
      width={760}
      onCancel={handleClose}
      maskClosable={false}
      footer={stepFooter}
    >
      <Paragraph type="secondary" style={{ marginTop: 0 }}>
        {t('record.subtitle')}
      </Paragraph>

      <Steps
        size="small"
        current={step}
        items={[
          { title: t('record.step_device') },
          { title: t('record.step_script') },
          { title: t('record.step_record') },
          { title: t('record.step_check') },
        ]}
        style={{ marginBottom: 20 }}
      />

      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError('')}
          style={{ marginBottom: 16 }}
        />
      )}

      {step === 0 && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <div>
            <Text strong>{t('record.name_label')}</Text>
            <Input
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
              placeholder={t('record.name_placeholder')}
              style={{ marginTop: 6 }}
              maxLength={40}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('record.name_extra')}
            </Text>
          </div>

          <div>
            <Text strong>{t('record.device_label')}</Text>
            <Select
              value={device || undefined}
              onChange={setDevice}
              style={{ width: '100%', marginTop: 6 }}
              placeholder={t('record.no_device')}
              options={devices.map((item) => ({
                value: item.name,
                label: `${item.name}${item.sampleRate ? ` · ${item.sampleRate} Hz` : ''}`,
              }))}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              {t('record.device_extra')}
            </Text>
          </div>

          {devices.length === 0 && <Alert type="warning" showIcon message={t('record.no_device')} />}
          {selectedDevice?.isVirtual && (
            <Alert type="warning" showIcon message={t('record.virtual_warning')} />
          )}
          {selectedDevice && selectedDevice.sampleRate > 0 && selectedDevice.sampleRate < 44100 && (
            <Alert
              type="warning"
              showIcon
              message={t('record.sr_warning', { sr: selectedDevice.sampleRate })}
            />
          )}
          {selectedDevice && looksLikeBluetooth(selectedDevice.name) && (
            <Alert type="warning" showIcon message={t('record.bt_warning')} />
          )}

          <div>
            <Text strong>{t('record.rules_title')}</Text>
            <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
              <li>{t('record.rule_quiet')}</li>
              <li>{t('record.rule_distance')}</li>
              <li>{t('record.rule_articulate')}</li>
              <li>{t('record.rule_loud')}</li>
              <li>{t('record.rule_no_music')}</li>
              <li>{t('record.rule_pause')}</li>
            </ul>
          </div>

          <div>
            <Space wrap>
              <Button icon={<SoundOutlined />} onClick={runTest} loading={testing} disabled={!device}>
                {testing ? t('record.testing') : t('record.test')}
              </Button>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('record.device_test_hint')}
              </Text>
            </Space>
            {testStats && (
              <Alert
                style={{ marginTop: 8 }}
                type={testStats.rmsDbfs <= -35 ? 'success' : 'warning'}
                showIcon
                message={`${t('record.test_result', {
                  noise: testStats.rmsDbfs.toFixed(1),
                  peak: toDbfs(testStats.peak),
                })} · ${noiseVerdict}`}
              />
            )}
          </div>

          {existing > 0 && (
            <Text type="secondary">{t('record.existing', { count: existing })}</Text>
          )}
        </Space>
      )}

      {step === 1 && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          {PACKAGES.map((id) => {
            const trackCount = buildTracks(script, id).length
            const minutes = packageMinutes(script, id, scriptLang)
            const active = pkg === id
            return (
              <div
                key={id}
                onClick={() => {
                  if (id === pkg) return
                  setPkg(id)
                  setTrackIndex(0)
                  setTakes({})
                }}
                style={{
                  cursor: 'pointer',
                  borderRadius: 12,
                  border: `1px solid ${active ? '#6366f1' : 'rgba(255,255,255,0.12)'}`,
                  background: active ? 'rgba(99,102,241,0.12)' : 'rgba(255,255,255,0.03)',
                  padding: 16,
                }}
              >
                <Space>
                  <Text strong style={{ fontSize: 16 }}>
                    {t(`record.pkg_${id}`)}
                  </Text>
                  {id === 'standard' && <Tag color="blue">{t('record.pkg_recommended')}</Tag>}
                  <Text type="secondary">{t('record.track_count', { n: trackCount })}</Text>
                </Space>
                <div style={{ marginTop: 4 }}>
                  <Text type="secondary">{t(`record.pkg_${id}_desc`, { min: minutes })}</Text>
                </div>
              </div>
            )
          })}
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('record.keep_hint')}
          </Text>
        </Space>
      )}

      {step === 2 && track && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <div>
            <Space style={{ justifyContent: 'space-between', width: '100%' }}>
              <Text type="secondary">
                {t('record.progress', { n: trackIndex + 1, total: tracks.length })}
              </Text>
              <Text type="secondary">
                {t('record.recording_count', {
                  count: recorded.length,
                  time: formatDuration(totalMs),
                })}
              </Text>
            </Space>
            <Progress percent={Math.round(((trackIndex + 1) / tracks.length) * 100)} showInfo={false} />
          </div>

          <div>
            <Space>
              <Text strong style={{ fontSize: 16 }}>
                {t(track.titleKey)}
              </Text>
              <Tag>{t('record.pass_label', { n: track.pass })}</Tag>
              <Text type="secondary">
                {t('record.track_estimate', {
                  min: Math.max(1, Math.round(trackSeconds(track, scriptLang) / 60)),
                })}
              </Text>
            </Space>
          </div>

          {/* 录音中最容易做偏的两件事：含糊、太轻，以及以为读错就废了。
              这里常驻提醒一次，比在设备页看过一遍规则管用 */}
          <Alert type="info" showIcon message={t('record.goal_hint')} />

          <div
            ref={linesBoxRef}
            style={{
              position: 'relative',
              height: 280,
              overflowY: 'auto',
              borderRadius: 16,
              border: '1px solid rgba(255,255,255,0.1)',
              background: 'rgba(255,255,255,0.03)',
              padding: '12px 20px',
            }}
          >
            {track.lines.map((line, i) => (
              <div
                key={`${track.key}-${i}`}
                ref={(el) => {
                  lineRefs.current[i] = el
                }}
                style={{
                  padding: '8px 10px',
                  borderRadius: 10,
                  margin: '4px 0',
                  transition: 'background 200ms',
                  background: i === activeLine ? 'rgba(99,102,241,0.25)' : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 20,
                    lineHeight: 1.7,
                    color: i === activeLine ? '#ffffff' : 'rgba(255,255,255,0.78)',
                  }}
                >
                  {line}
                </Text>
              </div>
            ))}
          </div>

          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('record.take_hint')}
          </Text>

          <div>
            <Space style={{ justifyContent: 'space-between', width: '100%' }}>
              <Text type="secondary">{t('record.level')}</Text>
              {level?.clipping && <Tag color="red">{t('record.clipping')}</Tag>}
            </Space>
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.08)',
                overflow: 'hidden',
                marginTop: 6,
              }}
            >
              <div
                style={{
                  width: `${levelPercent}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: level?.clipping
                    ? '#ef4444'
                    : 'linear-gradient(90deg, #6366f1, #22d3ee)',
                  transition: 'width 80ms linear',
                }}
              />
            </div>
          </div>

          {allTracksDone && (
            <Alert type="success" showIcon message={t('record.all_done')} />
          )}

          <Divider style={{ margin: '4px 0' }} />

          <Space wrap>
            {!recording ? (
              <Button type="primary" size="large" icon={<AudioOutlined />} onClick={startTake} loading={busy}>
                {t('record.start_take')}
              </Button>
            ) : (
              <Button danger size="large" icon={<AudioOutlined />} onClick={stopTake}>
                {t('record.stop_take')}
              </Button>
            )}
            <Button icon={<ReloadOutlined />} onClick={redoTrack} disabled={recording}>
              {t('record.redo')}
            </Button>
            <Button
              onClick={() => setTrackIndex((i) => Math.max(0, i - 1))}
              disabled={recording || trackIndex === 0}
            >
              {t('record.prev')}
            </Button>
            <Button onClick={skipTrack} disabled={recording}>
              {t('record.skip')}
            </Button>
          </Space>

          {currentTake && !recording && (
            <div
              style={{
                borderRadius: 12,
                border: '1px solid var(--color-border-default)',
                background: 'var(--color-bg-elevated)',
                padding: 12,
              }}
            >
              <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                <Text strong>{t('record.review_title', { n: trackIndex + 1 })}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {formatDuration(currentTake.durationMs)} · {toDbfs(currentTake.peak)} dBFS ·{' '}
                  {(currentTake.clippingRatio * 100).toFixed(3)}%
                </Text>
              </Space>
              <div style={{ marginTop: 8 }}>
                <TakePlayer path={currentTake.path} />
              </div>
              <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
                {t('record.review_hint')}
              </Text>
              <Space wrap style={{ marginTop: 10 }}>
                <Button type="primary" icon={<RightOutlined />} onClick={nextTake}>
                  {isLastTrack ? t('record.check_now') : t('record.next_take')}
                </Button>
                <Button icon={<ReloadOutlined />} onClick={redoTrack}>
                  {t('record.redo')}
                </Button>
              </Space>
            </div>
          )}
        </Space>
      )}

      {step === 3 && (
        <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
          <Text strong style={{ fontSize: 16 }}>
            {t('record.check_title')}
          </Text>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <Text type="secondary">{t('record.check_duration')}</Text>
              <div>{formatDuration(totalMs)}</div>
            </div>
            <div>
              <Text type="secondary">{t('record.check_takes')}</Text>
              <div>{recorded.length}</div>
            </div>
            <div>
              <Text type="secondary">{t('record.check_peak')}</Text>
              <div>{toDbfs(Math.max(0, ...recorded.map((take) => take.peak)))} dBFS</div>
            </div>
            <div>
              <Text type="secondary">{t('record.check_clipping')}</Text>
              <div>
                {(
                  (recorded.reduce((sum, take) => sum + take.clippingRatio, 0) /
                    Math.max(1, recorded.length)) *
                  100
                ).toFixed(3)}
                %
              </div>
            </div>
            <div>
              <Text type="secondary">{t('record.check_sr')}</Text>
              <div>{recorded[0]?.sampleRate ?? selectedDevice?.sampleRate ?? 0} Hz</div>
            </div>
          </div>

          <div>
            <Space style={{ justifyContent: 'space-between', width: '100%' }}>
              <Text strong>{t('record.take_list')}</Text>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('record.take_list_hint')}
              </Text>
            </Space>
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tracks.map((item, index) => {
                const take = takes[index]
                return (
                  <div
                    key={item.key}
                    style={{
                      borderRadius: 10,
                      border: '1px solid var(--color-border-default)',
                      background: 'var(--color-bg-elevated)',
                      padding: '8px 12px',
                    }}
                  >
                    <Space size={6} wrap>
                      <Text strong style={{ fontSize: 13 }}>
                        {t('record.take_index', { n: index + 1 })}
                      </Text>
                      <Text style={{ fontSize: 13 }}>{t(item.titleKey)}</Text>
                      <Tag>{t('record.pass_label', { n: item.pass })}</Tag>
                      {take ? (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {formatDuration(take.durationMs)} · {toDbfs(take.peak)} dBFS ·{' '}
                          {(take.clippingRatio * 100).toFixed(3)}%
                        </Text>
                      ) : (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {t('record.take_missing')}
                        </Text>
                      )}
                    </Space>
                    {take && (
                      <div style={{ marginTop: 6 }}>
                        <TakePlayer path={take.path} hint={`${take.sampleRate} Hz`} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {dir && (
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('record.take_dir')}
              </Text>
              <Space style={{ marginTop: 4 }} wrap>
                <Text code copyable={{ text: dir, tooltips: [t('record.copy_path'), t('record.path_copied')] }} style={{ wordBreak: 'break-all' }}>
                  {dir}
                </Text>
                <Button size="small" icon={<FolderOpenOutlined />} onClick={revealDir}>
                  {t('record.reveal_dir')}
                </Button>
              </Space>
            </div>
          )}

          {verdicts.map((verdict) => (
            <Alert
              key={verdict.text}
              type={verdict.ok ? 'success' : 'warning'}
              showIcon
              message={verdict.text}
            />
          ))}

          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('record.keep_hint')}
          </Text>
        </Space>
      )}
    </Modal>
  )
}
