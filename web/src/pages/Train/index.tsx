import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Space, Typography, Alert, Modal, message, Card, Button, Descriptions } from 'antd'
import { FolderOpenOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { listen } from '@tauri-apps/api/event'
import type { UnlistenFn } from '@tauri-apps/api/event'
import { PreprocessStep } from './components/PreprocessStep'
import { FeatureExtractionSteps } from './components/FeatureExtractionSteps'
import { TrainModelStep } from './components/TrainModelStep'
import { RecordStep } from './components/RecordStep'
import { RecordWizard } from './components/RecordWizard'
import { TrainProgress } from './components/TrainProgress'
import { TrainLogViewer } from './components/TrainLogViewer'
import { NextStepsGuide } from './components/NextStepsGuide'
import { BatchTable, formatRunDate } from './components/BatchTable'
import { useExperimentConfig } from './hooks/useExperimentConfig'
import { useWorkflowSync } from './hooks/useWorkflowSync'
import { useI18n } from '@/i18n'
import { useTrainStore, type WorkflowStage } from '@/store/trainStore'
import { trainApi } from './services/trainApi'
import type { ExperimentSummary, ManifestStageStatus, PretrainedModelStatus, RunManifest, RunUsage } from './services/trainApi'
import { inferApi } from '@/api/infer'
import { useModelDownloadStore } from '@/store/modelDownloadStore'
import { formatBytes } from '@/lib/formatBytes'
import { workspaceApi } from '@/api/workspace'
import type { StreamStatus } from './hooks/useTrainProgress'

const { Title, Text } = Typography

export default function TrainV2Page() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { config, saveConfig, loadConfigForExperiment, generateExpName, isLoaded } = useExperimentConfig()

  const noop = (..._args: unknown[]) => {}
  const addRecord = (..._args: unknown[]) => crypto.randomUUID()
  const updateRecord = noop

  /**
   * 实验标识：配置中的声音名。前端状态（trainStore / workflow 持久化）一律以它为准，
   * 这样预处理建批前后状态键不变，进度不会丢。
   */
  const experimentKey = config.expDir.trim()
  /** 已建批的工作位限定名 `<voice>/<run_id>`；尚未建批时为空。 */
  const [runExpDir, setRunExpDir] = useState('')
  /** 传给后端的工作位：未建批时只有声音名（由预处理建批），建批后为 `<voice>/<run_id>`。 */
  const workExpDir = runExpDir || experimentKey
  /** 工作位绝对路径及其对应的限定名，由后端按工作区布局解析（前端不拼目录名）。 */
  const [resolvedPath, setResolvedPath] = useState<{ dir: string; path: string }>({ dir: '', path: '' })
  const expPath = resolvedPath.dir === workExpDir ? resolvedPath.path : ''

  const { syncWorkflow } = useWorkflowSync(experimentKey)

  const trainStore = useTrainStore()
  const workflowStatus = trainStore.getWorkflowStatus(experimentKey, config.totalEpoch)
  const trainProgress = trainStore.getTrainProgress(experimentKey)
  const steps = trainStore.getSteps(experimentKey)
  const running = trainStore.getRunning(experimentKey)
  const currentStep = trainStore.getCurrentStep(experimentKey)
  const checkpointPath = trainStore.getCheckpointPath(experimentKey)

  const [experiments, setExperiments] = useState<ExperimentSummary[]>([])
  /** 该声音下的批次，最新在前；导入音色的版本目录（`v2_40k`）不属于批次。 */
  const voiceBatches = useMemo(() => experiments.filter((item) => item.voice === experimentKey && !item.imported).reverse(), [experiments, experimentKey])
  /** 实验下拉的可选声音名（去重排序）。切到哪个批次由批次列表决定。 */
  const experimentOptions = useMemo(() => Array.from(new Set(experiments.map((item) => item.voice))).sort(), [experiments])
  /** 当前批次的分阶段体积；未绑定批次时为 null。 */
  const [usage, setUsage] = useState<RunUsage | null>(null)
  /** 自增触发批次状态重读（步骤完成后调用）。 */
  const [refreshToken, setRefreshToken] = useState(0)
  const [logStreamStatus, setLogStreamStatus] = useState<StreamStatus>('idle')
  const [trainProgressStreamStatus, setTrainProgressStreamStatus] = useState<StreamStatus>('idle')
  const [isInitialized, setIsInitialized] = useState(false)
  const [recordOpen, setRecordOpen] = useState(false)
  /** 录音向导每完成一次自增，驱动步骤 1 刷新已录段数 */
  const [recordedNonce, setRecordedNonce] = useState(0)
  const [currentExtracting, setCurrentExtracting] = useState<'none' | 'f0' | 'audio'>('none')
  /** 当前采样率所需的底模状态；null = 未查到（不阻塞界面，交给后端兜底报错） */
  const [pretrained, setPretrained] = useState<PretrainedModelStatus[] | null>(null)
  const [pretrainedDownloading, setPretrainedDownloading] = useState(false)
  /** 任一模型下载完成都重新预检一次，底模补齐后提示会自动消失、训练按钮解锁 */
  const downloadCompletedAt = useModelDownloadStore((s) => s.completedAt)
  const pretrainedMissing = useMemo(() => (pretrained ?? []).some((p) => !p.ready), [pretrained])

  const logUnlistenRef = useRef<UnlistenFn | null>(null)
  const progressUnlistenRef = useRef<UnlistenFn | null>(null)
  /** 已自动绑定过最近批次的声音名，避免刷新列表时把用户手动选的旧批次顶掉。 */
  const autoBoundVoiceRef = useRef('')

  const refreshBatchStatus = () => setRefreshToken((token) => token + 1)

  /**
   * 从翻唱首页声音卡片的「详情」进入时带 `?voice=<声音名>`：
   * 等初始配置加载完成后载入该声音的配置，并把参数从地址栏移除，避免回退时重复套用。
   */
  const [searchParams, setSearchParams] = useSearchParams()
  const voiceParam = searchParams.get('voice')
  const appliedVoiceRef = useRef('')
  useEffect(() => {
    if (!voiceParam || !isLoaded || appliedVoiceRef.current === voiceParam) return
    appliedVoiceRef.current = voiceParam
    void loadConfigForExperiment(voiceParam)
    const next = new URLSearchParams(searchParams)
    next.delete('voice')
    setSearchParams(next, { replace: true })
  }, [voiceParam, isLoaded])

  const loadExperiments = async () => {
    setExperiments(await trainApi.listExperiments())
  }

  /** 清单阶段状态 → 前端流程状态；`failed` 在界面上显示为"失败"。 */
  const stageStatusToWorkflow = (status: ManifestStageStatus): WorkflowStage => (status === 'failed' ? 'error' : status)

  /** F0 与音频特征合并为"特征提取"总状态。 */
  const combineFeatures = (f0: WorkflowStage, audio: WorkflowStage): WorkflowStage => {
    if (f0 === 'error' || audio === 'error') return 'error'
    if (f0 === 'running' || audio === 'running') return 'running'
    if (f0 === 'stale' || audio === 'stale') return 'stale'
    if (f0 === 'reclaimed' || audio === 'reclaimed') return 'reclaimed'
    if (f0 === 'done' && audio === 'done') return 'done'
    return 'pending'
  }

  /** 以 run.json 为准刷新流程状态。 */
  const applyManifest = (manifest: RunManifest) => {
    const preprocess = stageStatusToWorkflow(manifest.stages.preprocess.status)
    const f0 = stageStatusToWorkflow(manifest.stages.f0.status)
    const audio = stageStatusToWorkflow(manifest.stages.feature.status)
    const train = stageStatusToWorkflow(manifest.stages.train.status)
    const index = stageStatusToWorkflow(manifest.stages.index.status)
    const trainEpoch =
      // stale 表示数据集/管线已变，旧定点不能再续，进度按 0 处理
      train === 'stale' || train === 'reclaimed' ? 0 : manifest.stages.train.epoch ?? 0
    trainStore.setWorkflowStatus(experimentKey, {
      preprocess,
      f0,
      audio,
      features: combineFeatures(f0, audio),
      train,
      index,
      trainEpoch,
      totalEpoch: manifest.params?.epochs ?? config.totalEpoch,
    })
    trainStore.setRunning(experimentKey, [preprocess, f0, audio, train, index].includes('running'))
  }

  useEffect(() => {
    const initializeApp = async () => {
      try {
        setExperiments(await trainApi.listExperiments())
      } catch (error) {
        console.error('Failed to initialize app:', error)
      } finally {
        setIsInitialized(true)
      }
    }

    initializeApp()
  }, [])

  // 工作位目录由后端按布局解析，避免前端硬编码目录结构
  useEffect(() => {
    if (!workExpDir) return
    let cancelled = false
    trainApi.getExperimentPath(workExpDir).then(({ experimentPath }) => {
      if (!cancelled) setResolvedPath({ dir: workExpDir, path: experimentPath })
    })
    return () => {
      cancelled = true
    }
  }, [workExpDir])

  // 切换声音即视为换实验：解除上一个批次的绑定
  useEffect(() => {
    setRunExpDir('')
  }, [config.expDir])

  // 采样率或音高开关一变，所需底模就变：立刻重检，别让页面停留在上一个配置的结论上
  useEffect(() => {
    let cancelled = false
    trainApi.checkPretrained(config.sr, config.ifF0).then((res) => {
      if (!cancelled) setPretrained(res)
    })
    return () => {
      cancelled = true
    }
  }, [config.sr, config.ifF0, downloadCompletedAt])

  /** 串行补齐缺失底模（后端下载器本身串行，这里排队发起即可）。 */
  const downloadPretrained = async () => {
    const targets = (pretrained ?? []).filter((p) => !p.ready).map((p) => p.id)
    if (!targets.length) return
    setPretrainedDownloading(true)
    try {
      for (const id of targets) {
        await inferApi.downloadBaseModel(id)
      }
      message.success(t('trainStep.pretrained_done'))
    } catch (error) {
      message.error(t('trainStep.pretrained_failed', { detail: String(error) }))
      // 后端失败时只返回 Err、不推送终止事件，store 条目会一直留着；
      // 不清理的话模型管理页会把该底模永久显示为「下载中」且点不动。
      const store = useModelDownloadStore.getState()
      for (const id of targets) store.finishDownload(id)
    } finally {
      setPretrainedDownloading(false)
      trainApi.checkPretrained(config.sr, config.ifF0).then(setPretrained)
    }
  }

  // 页面上还没有批次时，自动接上该声音的最新批次，保证状态、体积与日志连续
  useEffect(() => {
    if (!isInitialized || !experimentKey || runExpDir) return
    if (autoBoundVoiceRef.current === experimentKey) return
    const latest = voiceBatches[0]
    if (!latest) return
    autoBoundVoiceRef.current = experimentKey
    setRunExpDir(`${latest.voice}/${latest.run_id}`)
  }, [isInitialized, experimentKey, runExpDir, voiceBatches])

  // 步骤状态以批次清单（run.json）为唯一真源：磁盘产物 + 指纹校准后的结果
  useEffect(() => {
    if (!isLoaded || !isInitialized || !experimentKey) return
    let cancelled = false

    const loadManifest = async () => {
      const manifest = await trainApi.getRunManifest(workExpDir)
      if (cancelled) return
      if (!manifest) {
        // 尚未建批或仍是导入音色目录：保留工作流中已有的进度，不做覆盖
        setUsage(null)
        return
      }
      applyManifest(manifest)

      const runUsage = runExpDir ? await trainApi.getRunUsage(workExpDir) : null
      if (cancelled) return
      setUsage(runUsage)

      // 页面重进或应用重启后，仍在运行的阶段需要重新接上日志流与进度流
      if (manifest.stages.preprocess.status === 'running') {
        await checkTrainStatus(true, false)
      } else if (manifest.stages.f0.status === 'running' || manifest.stages.feature.status === 'running') {
        await checkTrainStatus(false, true)
      } else if (manifest.stages.train.status === 'running') {
        await checkTrainStatus()
      } else if (manifest.stages.train.status === 'failed' && !manifest.stages.train.epoch) {
        // 进程被杀时收尾没跑成，清单里没有轮次；从定点/进度文件补读，
        // 否则中断的进度在界面上彻底消失，续训也无从判断
        const status = await trainApi.getTrainStatus(workExpDir)
        if (!cancelled && status.currentEpoch > 0) {
          trainStore.setWorkflowStatus(experimentKey, {
            trainEpoch: status.currentEpoch,
            totalEpoch: status.totalEpoch || config.totalEpoch,
          })
        }
      }
    }

    loadManifest().catch((error) => {
      console.error('Failed to load run manifest:', error)
      if (!cancelled) trainStore.setRunning(experimentKey, false)
    })

    return () => {
      cancelled = true
    }
  }, [experimentKey, workExpDir, runExpDir, expPath, isLoaded, isInitialized, refreshToken])

  const checkTrainStatus = async (reconnectPreprocess = false, reconnectFeatures = false) => {
    if (!experimentKey || !expPath) return

    if (reconnectPreprocess) {
      trainStore.setCurrentStep(experimentKey, 0)
      trainStore.setRunning(experimentKey, true)
      await openLogStream(0, `${expPath}/preprocess.log`)
      return
    }

    if (reconnectFeatures) {
      trainStore.setCurrentStep(experimentKey, 0)
      trainStore.setRunning(experimentKey, true)
      await openLogStream(0, `${expPath}/extract_f0_feature.log`)
      return
    }

    try {
      const status = await trainApi.getTrainStatus(workExpDir)

      if (status.currentEpoch > 0 || status.totalEpoch > 0) {
        trainStore.setTrainProgress(experimentKey, {
          currentEpoch: status.currentEpoch,
          currentPercent: status.percent,
          latestLoss: status.latestLoss,
        })

        if (status.errorMessage) {
          persistWorkflow({ train: 'error', trainEpoch: status.currentEpoch, totalEpoch: status.totalEpoch })
          trainStore.updateStep(experimentKey, 1, {
            status: 'error',
            log: t('train.train_abnormal_exit', { detail: status.logTail || status.errorMessage }),
          })
          trainStore.setRunning(experimentKey, false)
          message.error(t('train.train_abnormal', { detail: status.errorMessage }))
          return
        }

        persistWorkflow({
          train: status.isRunning ? 'running' : status.currentEpoch >= status.totalEpoch ? 'done' : 'pending',
          trainEpoch: status.currentEpoch,
          totalEpoch: status.totalEpoch,
        })
      }

      if (status.isRunning) {
        trainStore.setCurrentStep(experimentKey, 1)
        trainStore.setRunning(experimentKey, true)

        const logPath = `${expPath}/train.log`
        const existingLog = status.logTail || (await trainApi.readLocalText(logPath))
        if (existingLog) {
          trainStore.updateStep(experimentKey, 1, { log: existingLog.split('\n').slice(-80).join('\n'), status: 'process' })
        }
        await openLogStream(1, logPath, existingLog)
        await openProgressStream(experimentKey, workExpDir, status.totalEpoch)
      }
    } catch (error) {
      console.error('Failed to check train status:', error)
    }
  }

  useEffect(() => {
    if (!experimentKey) return

    if (!running) {
      trainStore.setCheckpointPath(experimentKey, '')
    }
  }, [experimentKey])

  useEffect(() => {
    if (workflowStatus.train === 'running' && trainProgressStreamStatus === 'idle' && logStreamStatus === 'idle' && expPath) {
      openLogStream(1, `${expPath}/train.log`)
      openProgressStream(experimentKey, workExpDir, config.totalEpoch)
    }
  }, [workflowStatus.train, expPath, workExpDir, trainProgressStreamStatus, logStreamStatus])

  useEffect(() => () => closeAllStreams(), [])

  const persistWorkflow = async (patch: Partial<typeof workflowStatus>) => {
    const next = { ...workflowStatus, ...patch }
    if (next.trainEpoch > 0) {
      // 训练有进度说明这些步骤确实完成过；但已被回收或指纹失效的状态不能被覆盖
      const settle = (stage: WorkflowStage): WorkflowStage => (stage === 'pending' ? 'done' : stage)
      next.preprocess = settle(next.preprocess)
      next.f0 = settle(next.f0)
      next.audio = settle(next.audio)
      next.features = settle(next.features)
    }
    await syncWorkflow(next)
  }

  const updateStep = (idx: number, patch: Partial<(typeof steps)[0]>) => {
    trainStore.updateStep(experimentKey, idx, patch)
  }

  const closeAllStreams = () => {
    if (logUnlistenRef.current) {
      logUnlistenRef.current()
      logUnlistenRef.current = null
    }
    if (progressUnlistenRef.current) {
      progressUnlistenRef.current()
      progressUnlistenRef.current = null
    }
    setLogStreamStatus('idle')
    setTrainProgressStreamStatus('idle')
  }

  const openLogStream = async (stepIdx: number, logPath: string, initialLog = '') => {
    if (logUnlistenRef.current) {
      logUnlistenRef.current()
    }

    setLogStreamStatus('connecting')
    const eventId = `log-stream-${experimentKey}-${Date.now()}`
    let logBuffer = initialLog

    try {
      const unlisten = await listen(eventId, (event: any) => {
        const payload = event.payload

        if (payload.type === 'error') {
          setLogStreamStatus('idle')
          updateStep(stepIdx, { status: 'error', log: t('train.log_read_failed', { detail: payload.message }) })
          trainStore.setRunning(experimentKey, false)
          return
        }

        if (payload.type === 'log') {
          setLogStreamStatus('connected')
          logBuffer += payload.text + '\n'
          const lines = logBuffer.split('\n')
          const displayLines = lines.slice(-80).join('\n')

          // 解析 [PROGRESS:f0:XX%] 或 [PROGRESS:feature:XX%] 格式的进度
          const progressMatch = payload.text.match(/\[PROGRESS:(f0|feature):(\d+)%\]/)
          if (progressMatch) {
            const percent = parseInt(progressMatch[2], 10)
            updateStep(stepIdx, { log: displayLines, percent })
          } else {
            updateStep(stepIdx, { log: displayLines })
          }

          if (logBuffer.length > 50000) {
            logBuffer = lines.slice(-200).join('\n')
          }
        }
      })

      logUnlistenRef.current = unlisten

      await trainApi.startLogStream(logPath, eventId)
    } catch (error) {
      console.error('Failed to start log stream:', error)
      setLogStreamStatus('idle')
      updateStep(stepIdx, { status: 'error', log: t('train.log_stream_start_failed', { detail: String(error) }) })
      trainStore.setRunning(experimentKey, false)
    }
  }

  /**
   * 订阅训练进度事件。storeKey 为前端状态键（声音名），workDir 为后端工作位（含批次号）。
   */
  const openProgressStream = async (storeKey: string, workDir: string, totalEpoch: number) => {
    if (progressUnlistenRef.current) {
      progressUnlistenRef.current()
    }

    setTrainProgressStreamStatus('connecting')
    const eventId = `progress-stream-${storeKey}-${Date.now()}`

    try {
      /**
       * 后端在同一轮里会连着发两条 status=done（周期那条 + 终止那条），而事件一旦进了
       * webview 队列，此刻再 unlisten 也拦不住第二条。没有这道闩 onTrainDone 会跑两遍，
       * 自动建索引跟着跑两遍：第一遍建完就把 3_feature768 移进回收站（finalize_index），
       * 第二遍于是报「请先进行特征提取」——用户看到索引构建失败，其实索引早就建好了。
       */
      let doneHandled = false
      const unlisten = await listen(eventId, (event: any) => {
        const payload = event.payload

        if (payload.type === 'progress') {
          setTrainProgressStreamStatus('connected')
          const epoch = Number(payload.epoch ?? 0)
          const percent = Number(payload.percent ?? 0)
          const loss = String(payload.loss ?? '')
          const status = String(payload.status ?? 'waiting')

          trainStore.setTrainProgress(storeKey, {
            currentEpoch: epoch,
            currentPercent: percent,
            latestLoss: loss,
            estimatedSeconds: Number(payload.estimated_seconds ?? 0),
            avgEpochTime: Number(payload.avg_epoch_time ?? 0),
          })

          if (status === 'running') {
            persistWorkflow({ train: 'running', trainEpoch: epoch, totalEpoch })
            const recordId = trainStore.getCurrentRecordId(storeKey)
            if (recordId) updateRecord(recordId, { completedEpoch: epoch })
          }

          if (status === 'done' && !doneHandled) {
            doneHandled = true
            closeAllStreams()
            onTrainDone(epoch, totalEpoch)
          }
        }

        if (payload.type === 'error') {
          message.error(t('train.train_abnormal', { detail: payload.message }))
          updateStep(1, { status: 'error', log: t('train.train_abnormal_exit', { detail: payload.message }) })
          trainStore.setRunning(storeKey, false)
          persistWorkflow({ train: 'error' })
          closeAllStreams()
        }
      })

      progressUnlistenRef.current = unlisten

      await trainApi.startTrainProgressStream(workDir, totalEpoch, eventId)
    } catch (error) {
      console.error('Failed to start progress stream:', error)
      setTrainProgressStreamStatus('idle')
    }
  }

  const onTrainDone = async (epoch: number, totalEpoch: number) => {
    persistWorkflow({ train: 'done', trainEpoch: Math.max(epoch, totalEpoch), totalEpoch })
    message.success({ content: t('train.train_done_auto_index'), duration: 5 })
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(t('train.notif_train_done_title'), { body: t('train.notif_train_done_body') })
    }
    await new Promise((r) => setTimeout(r, 1000))
    await runTrainIndex(true)
  }

  const handleConfigChange = async (patch: Partial<typeof config>) => {
    if (patch.expDir && patch.expDir !== config.expDir) {
      closeAllStreams()
      trainStore.setRunning(experimentKey, false)
      autoBoundVoiceRef.current = ''
      const exists = experiments.some((item) => item.voice === patch.expDir)
      message.loading({ content: exists ? t('train.loading_experiment', { name: patch.expDir }) : t('train.creating_experiment', { name: patch.expDir }), key: 'loadConfig' })
      try {
        await loadConfigForExperiment(patch.expDir)
        message.success({ content: exists ? t('train.switched_experiment', { name: patch.expDir }) : t('train.created_experiment', { name: patch.expDir }), key: 'loadConfig', duration: 2 })
      } catch {
        saveConfig(patch)
        message.success({ content: t('train.created_experiment', { name: patch.expDir }), key: 'loadConfig', duration: 2 })
      }
      return
    }

    const criticalKeys = ['sr']
    const hasCritical = Object.keys(patch).some((k) => criticalKeys.includes(k))
    if (hasCritical && workflowStatus.trainEpoch > 0 && expPath) {
      const newCfg = { ...config, ...patch }
      try {
        const text = await trainApi.readLocalText(`${expPath}/config.json`)
        if (text) {
          const old = JSON.parse(text)
          const oldSr = old.data?.sampling_rate === 32000 ? '32k' : old.data?.sampling_rate === 48000 ? '48k' : '40k'
          if (oldSr !== newCfg.sr) {
            const suggested = generateExpName(config.expDir.split('_')[0], newCfg)
            message.warning({ content: t('train.critical_config_changed', { from: oldSr, to: newCfg.sr, name: suggested }), duration: 8 })
            Modal.confirm({
              title: t('train.config_changed_title'),
              content: t('train.config_changed_content', { name: suggested }),
              okText: t('train.create_new_experiment'),
              cancelText: t('train.restore_config'),
              onOk: () => saveConfig({ ...patch, expDir: suggested }),
            })
            return
          }
        }
      } catch {
        /* ignore */
      }
    }
    saveConfig(patch)
  }

  const runPreprocess = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined)
    }
    if (!config.trainsetDir) {
      message.warning(t('train.trainset_required'))
      return
    }
    if (!experimentKey) {
      message.warning(t('train.exp_name_required'))
      return
    }

    trainStore.setRunning(experimentKey, true)
    trainStore.setCurrentStep(experimentKey, 0)
    persistWorkflow({ preprocess: 'running' })
    updateStep(0, { status: 'process', log: t('train.starting_preprocess') })

    try {
      // 未建批时传声音名，由后端创建批次；已建批时传批次工作位，复用同一批次
      const preResult = await trainApi.preprocessDataset(config.trainsetDir, workExpDir, config.sr, config.npProcess, config.ifF0)

      if (!preResult.ok) {
        trainStore.setRunning(experimentKey, false)
        updateStep(0, { status: 'error', log: t('train.preprocess_start_failed_log', { detail: preResult.message }) })
        persistWorkflow({ preprocess: 'error' })
        message.error({ content: t('train.preprocess_start_failed'), duration: 8 })
        return
      }

      // 批次号在此刻才确定：绑定工作位，并解析它的绝对路径
      const runDir = preResult.exp_dir || workExpDir
      autoBoundVoiceRef.current = experimentKey
      if (runDir !== workExpDir) setRunExpDir(runDir)
      let runPath = runDir === workExpDir ? expPath : ''
      if (!runPath) {
        const { experimentPath } = await trainApi.getExperimentPath(runDir)
        if (experimentPath) {
          setResolvedPath({ dir: runDir, path: experimentPath })
          runPath = experimentPath
        }
      }
      if (!runPath) {
        trainStore.setRunning(experimentKey, false)
        updateStep(0, { status: 'error', log: t('train.batch_dir_unresolved') })
        persistWorkflow({ preprocess: 'error' })
        return
      }

      // Poll log until completion
      const logPath = `${runPath}/preprocess.log`
      for (let i = 0; i < 300; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        try {
          const logText = await trainApi.readLocalText(logPath)
          if (logText.includes('end preprocess')) {
            updateStep(0, { status: 'finish', log: logText })
            persistWorkflow({ preprocess: 'done' })
            message.success(t('train.preprocess_done'))
            trainStore.setRunning(experimentKey, false)
            refreshBatchStatus()
            void loadExperiments()
            return
          }
          // 'Fail.' / 'Traceback' / '错误' 是 Python 侧日志的协议字面量，只用于探测失败，不参与界面翻译
          if (logText.includes('Fail.') || logText.includes('Traceback') || logText.includes('错误')) {
            updateStep(0, { status: 'error', log: logText })
            persistWorkflow({ preprocess: 'error' })
            message.error({ content: t('train.preprocess_failed'), duration: 8 })
            trainStore.setRunning(experimentKey, false)
            return
          }
          // Update log display so user sees progress
          if (i % 3 === 0) {
            updateStep(0, { status: 'process', log: logText })
          }
        } catch {
          /* log not ready yet */
        }
      }
      updateStep(0, { status: 'error', log: t('train.preprocess_timeout_log') })
      persistWorkflow({ preprocess: 'error' })
      message.error({ content: t('train.preprocess_timeout'), duration: 8 })
      trainStore.setRunning(experimentKey, false)
    } catch (err) {
      trainStore.setRunning(experimentKey, false)
      updateStep(0, { status: 'error', log: String(err) })
      persistWorkflow({ preprocess: 'error' })
      message.error(t('train.preprocess_start_error'))
    }
  }

  const runExtractF0 = async () => {
    if (workflowStatus.preprocess !== 'done') {
      message.warning(t('status.preprocess_required'))
      return
    }
    if (!config.ifF0) {
      trainStore.setWorkflowStatus(experimentKey, { f0: 'done' })
      message.info(t('train.skip_f0_extract'))
      return
    }
    if (!runExpDir || !expPath) {
      message.warning(t('train.batch_not_ready_preprocess'))
      return
    }
    setCurrentExtracting('f0')
    try {
      const result = await trainApi.extractF0Features(config.npProcess, config.f0Method, workExpDir)
      // 'Fail' / '错误' 是后端返回的协议字面量，用于判定启动失败，不参与界面翻译
      if (!result.ok || result.message.includes('Fail') || result.message.includes('错误')) {
        trainStore.setWorkflowStatus(experimentKey, { f0: 'error' })
        message.error({ content: t('train.f0_start_failed', { detail: result.message.slice(0, 100) }), duration: 8 })
        setCurrentExtracting('none')
        return
      }
      trainStore.setWorkflowStatus(experimentKey, { f0: 'running' })
      // Poll log until completion
      const logPath = `${expPath}/extract_f0_feature.log`
      for (let i = 0; i < 600; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        try {
          const logText = await trainApi.readLocalText(logPath)
          // 实时更新日志和进度
          const displayLines = logText.split('\n').slice(-80).join('\n')
          const progressMatch = logText.match(/\[PROGRESS:f0:(\d+)%\]/g)
          const lastProgress = progressMatch ? progressMatch[progressMatch.length - 1].match(/(\d+)%/) : null
          const percent = lastProgress ? parseInt(lastProgress[1], 10) : undefined
          updateStep(0, { log: displayLines, ...(percent !== undefined ? { percent } : {}) })

          if (logText.includes('all-feature-done')) {
            trainStore.setWorkflowStatus(experimentKey, { f0: 'done' })
            refreshBatchStatus()
            message.success(t('train.f0_done'))
            return
          }
          // 'Fail.' / 'f0fail' / 'Traceback' 是 Python 侧日志的协议字面量，只用于探测失败，不参与界面翻译
          if (logText.includes('Fail.') || logText.includes('f0fail') || logText.includes('Traceback')) {
            trainStore.setWorkflowStatus(experimentKey, { f0: 'error' })
            message.error({ content: t('train.f0_failed'), duration: 8 })
            return
          }
        } catch {
          /* log not ready yet */
        }
      }
      trainStore.setWorkflowStatus(experimentKey, { f0: 'error' })
      message.error({ content: t('train.f0_timeout'), duration: 8 })
    } catch (err) {
      trainStore.setWorkflowStatus(experimentKey, { f0: 'error' })
      message.error({ content: t('train.f0_failed_detail', { detail: String(err).slice(0, 100) }), duration: 8 })
    } finally {
      setCurrentExtracting('none')
    }
  }

  const runExtractAudio = async () => {
    if (workflowStatus.preprocess !== 'done') {
      message.warning(t('status.preprocess_required'))
      return
    }
    const f0Required = config.ifF0 && workflowStatus.f0 !== 'done'
    if (f0Required) {
      message.warning(t('status.f0_required'))
      return
    }
    if (!runExpDir || !expPath) {
      message.warning(t('train.batch_not_ready_preprocess'))
      return
    }
    setCurrentExtracting('audio')
    try {
      const result = await trainApi.extractAudioFeatures(config.gpus, workExpDir)
      // 'Fail' / '错误' 是后端返回的协议字面量，用于判定启动失败，不参与界面翻译
      if (!result.ok || result.message.includes('Fail') || result.message.includes('错误')) {
        trainStore.setWorkflowStatus(experimentKey, { audio: 'error', features: 'error' })
        message.error({ content: t('train.audio_start_failed', { detail: result.message.slice(0, 100) }), duration: 8 })
        setCurrentExtracting('none')
        return
      }
      trainStore.setWorkflowStatus(experimentKey, { audio: 'running', features: 'running' })
      // Poll log until completion
      const logPath = `${expPath}/extract_audio_feature.log`
      for (let i = 0; i < 600; i++) {
        await new Promise((r) => setTimeout(r, 2000))
        try {
          const logText = await trainApi.readLocalText(logPath)
          // 实时更新日志和进度
          const displayLines = logText.split('\n').slice(-80).join('\n')
          const progressMatch = logText.match(/\[PROGRESS:feature:(\d+)%\]/g)
          const lastProgress = progressMatch ? progressMatch[progressMatch.length - 1].match(/(\d+)%/) : null
          const percent = lastProgress ? parseInt(lastProgress[1], 10) : undefined
          updateStep(0, { log: displayLines, ...(percent !== undefined ? { percent } : {}) })

          if (logText.includes('all-feature-done')) {
            trainStore.setWorkflowStatus(experimentKey, { audio: 'done', features: 'done' })
            refreshBatchStatus()
            message.success(t('train.audio_done'))
            return
          }
          // 'Fail.' / 'Traceback' / 'nan' 是 Python 侧日志的协议字面量，只用于探测失败，不参与界面翻译
          if (logText.includes('Fail.') || logText.includes('Traceback') || logText.includes('nan')) {
            trainStore.setWorkflowStatus(experimentKey, { audio: 'error', features: 'error' })
            message.error({ content: t('train.audio_failed'), duration: 8 })
            return
          }
        } catch {
          /* log not ready yet */
        }
      }
      trainStore.setWorkflowStatus(experimentKey, { audio: 'error', features: 'error' })
      message.error({ content: t('train.audio_timeout'), duration: 8 })
    } catch (err) {
      trainStore.setWorkflowStatus(experimentKey, { audio: 'error', features: 'error' })
      message.error({ content: t('train.audio_failed_detail', { detail: String(err).slice(0, 100) }), duration: 8 })
    } finally {
      setCurrentExtracting('none')
    }
  }

  const runTrainIndex = async (skipGuard = false) => {
    // 状态读 store 而不是渲染快照：同一轮里被连触发两次时快照还是旧值，挡不住重复构建
    const liveIndex = trainStore.getWorkflowStatus(experimentKey, 0).index
    if (liveIndex === 'running') {
      message.info(t('train.index_already_running'))
      return
    }
    if (!skipGuard && liveIndex === 'done') {
      message.info(t('train.index_already_done'))
      return
    }
    if (!runExpDir || !expPath) {
      message.warning(t('train.batch_not_ready_train'))
      return
    }
    trainStore.setRunning(experimentKey, true)
    persistWorkflow({ index: 'running' })
    try {
      const result = await trainApi.trainIndex(workExpDir)
      persistWorkflow({ index: result.ok ? 'done' : 'error' })
      if (result.ok) {
        message.success({ content: t('train.all_done'), duration: 8 })
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(t('train.notif_all_done_title'), { body: t('train.notif_all_done_body', { name: workExpDir }) })
        }
        const recordId = trainStore.getCurrentRecordId(experimentKey)
        if (recordId) {
          updateRecord(recordId, {
            status: 'completed',
            endTime: Date.now(),
            indexPath: `${workExpDir}/added_*.index`,
          })
        }
        refreshBatchStatus()
        void loadExperiments()
      } else {
        message.error({ content: t('train.index_failed', { detail: result.message.slice(0, 100) }), duration: 10 })
      }
    } catch (err) {
      persistWorkflow({ index: 'error' })
      message.error({ content: t('train.index_failed', { detail: String(err).slice(0, 100) }), duration: 10 })
    } finally {
      trainStore.setRunning(experimentKey, false)
    }
  }

  const runTrain = async () => {
    const featuresDone = config.ifF0 ? workflowStatus.f0 === 'done' && workflowStatus.audio === 'done' : workflowStatus.audio === 'done'
    if (!featuresDone) {
      message.warning(t('train.features_required'))
      return
    }
    if (!runExpDir || !expPath) {
      message.warning(t('train.batch_not_ready_features'))
      return
    }

    const [gMatches, dMatches] = await Promise.all([
      trainApi.getArtifactMatches(expPath, 'checkpoint'),
      trainApi.getArtifactMatches(expPath, 'checkpoint_d'),
    ])
    // 续训的硬前提：G/D 定点成对存活，缺一侧时脚本会静默回到预训练底模
    const canResume = gMatches.length > 0 && dMatches.length > 0
    const isComplete = canResume && workflowStatus.trainEpoch >= config.totalEpoch
    const isContinue = canResume && workflowStatus.trainEpoch > 0 && workflowStatus.trainEpoch < config.totalEpoch

    if (isComplete) {
      // 「重新训练」要真正从头来：只清索引的话脚本会自动 resume，
      // 而目标轮次没提高时实际一轮都不跑，看起来就像点了没反应。
      // 预处理产物是本次训练的输入，绝不能删。
      const [cleanedIndex, cleanedCkpt] = await Promise.all([
        trainApi.removeIndexArtifacts(workExpDir),
        trainApi.removeCheckpointArtifacts(workExpDir),
      ])
      if (!cleanedIndex.ok || !cleanedCkpt.ok) {
        const detail = !cleanedIndex.ok ? cleanedIndex.message : cleanedCkpt.message
        message.error({ content: t('train.clean_index_failed', { detail }), duration: 8 })
        return
      }
      trainStore.clearExperiment(experimentKey)
      message.success(t('train.cleaned_index_retrain'))
    } else if (!isContinue) {
      // 全新训练：清掉可能残留的旧索引，避免与新索引共存
      const cleaned = await trainApi.removeIndexArtifacts(workExpDir)
      if (!cleaned.ok) {
        message.error({ content: t('train.clean_index_failed', { detail: cleaned.message }), duration: 8 })
        return
      }
    }

    trainStore.setRunning(experimentKey, true)
    trainStore.setCurrentStep(experimentKey, 1)
    const startingEpoch = isContinue ? workflowStatus.trainEpoch : 0
    persistWorkflow({ train: 'running', trainEpoch: startingEpoch, totalEpoch: config.totalEpoch })
    trainStore.setTrainProgress(experimentKey, { currentEpoch: startingEpoch, currentPercent: 0, latestLoss: '' })
    const recordId = addRecord({
      expDir: workExpDir,
      sr: config.sr,
      f0Method: config.f0Method,
      totalEpoch: config.totalEpoch,
      completedEpoch: startingEpoch,
      status: 'running',
      config: {
        trainsetDir: config.trainsetDir,
        npProcess: config.npProcess,
        saveEpoch: config.saveEpoch,
        batchSize: config.batchSize,
        ifF0: config.ifF0,
        ifSaveLatest: config.ifSaveLatest,
        ifSaveEveryWeights: config.ifSaveEveryWeights,
      },
    })
    trainStore.setCurrentRecordId(experimentKey, recordId)
    const logPath = `${expPath}/train.log`
    openLogStream(1, logPath)
    openProgressStream(experimentKey, workExpDir, config.totalEpoch)
    updateStep(1, { status: 'process', log: t('train.train_started_reading_log') })
    try {
      const result = await trainApi.trainModel({ ...config, expDir: workExpDir })
      // '底模缺失' / 'Fail' / '错误' 是后端返回的协议字面量，用于判定失败类型，不参与界面翻译
      const modelMissing = result.message.includes('底模缺失')
      const failed = !result.ok || result.message.includes('Fail') || result.message.includes('错误')
      if (failed) {
        closeAllStreams()
        updateStep(1, { status: 'error', log: result.message })
        persistWorkflow({ train: 'error' })
        if (modelMissing) {
          message.error({
            content: (
              <span>
                {t('train.base_model_missing_prefix')}
                <a
                  href="/models"
                  onClick={(e) => {
                    e.preventDefault()
                    navigate('/models')
                  }}
                >
                  {t('nav.models')}
                </a>
                {t('train.base_model_missing_suffix')}
              </span>
            ),
            duration: 10,
          })
        } else {
          message.error(t('train.train_start_failed'))
        }
        const recordId = trainStore.getCurrentRecordId(experimentKey)
        if (recordId) updateRecord(recordId, { status: 'failed', endTime: Date.now() })
        trainStore.setRunning(experimentKey, false)
      } else {
        updateStep(1, { status: 'process', log: t('train.train_started_log', { detail: result.message }) })
        persistWorkflow({ train: 'running' })
        message.success(t('train.train_started_auto_index'))
      }
    } catch (err) {
      closeAllStreams()
      updateStep(1, { status: 'error', log: String(err) })
      persistWorkflow({ train: 'error' })
      const errStr = String(err)
      // '底模缺失' 是后端/Rust 抛出的协议字面量，只用于判定失败类型，不参与界面翻译
      if (errStr.includes('底模缺失')) {
        message.error({
          content: (
            <span>
              {t('train.base_model_missing_prefix')}
              <a
                href="/models"
                onClick={(e) => {
                  e.preventDefault()
                  navigate('/models')
                }}
              >
                {t('nav.models')}
              </a>
              {t('train.base_model_missing_suffix')}
            </span>
          ),
          duration: 10,
        })
      } else {
        message.error(t('train.train_request_failed'))
      }
      const recordId = trainStore.getCurrentRecordId(experimentKey)
      if (recordId) updateRecord(recordId, { status: 'failed', endTime: Date.now() })
      trainStore.setRunning(experimentKey, false)
    }
  }

  const stopTrain = async () => {
    if (!runExpDir) {
      message.warning(t('train.batch_not_ready'))
      return
    }
    try {
      const result = await trainApi.stopTraining(workExpDir)
      if (result.ok) {
        message.success(t('train.train_stopped'))
        closeAllStreams()
        // 停止后要把已保存的轮次留在状态里，界面才会切到「继续训练」
        const savedEpoch = trainProgress.currentEpoch || workflowStatus.trainEpoch
        persistWorkflow({ train: 'error', trainEpoch: savedEpoch })
        updateStep(1, { status: 'error', log: result.message || t('train.train_stopped_by_user') })
        trainStore.setRunning(experimentKey, false)
        const recordId = trainStore.getCurrentRecordId(experimentKey)
        if (recordId) {
          updateRecord(recordId, {
            status: 'stopped',
            endTime: Date.now(),
            completedEpoch: trainProgress.currentEpoch,
          })
        }
      } else {
        message.error(t('train.stop_failed'))
      }
    } catch (err) {
      message.error(t('train.stop_failed_detail', { detail: String(err) }))
    }
  }

  /** 把历史批次接为当前工作位。 */
  const loadBatch = (batch: ExperimentSummary) => {
    closeAllStreams()
    trainStore.setRunning(experimentKey, false)
    autoBoundVoiceRef.current = batch.voice
    setRunExpDir(`${batch.voice}/${batch.run_id}`)
  }

  /** 新建批次模式：解除当前绑定，下一次数据预处理会创建新批次。 */
  const startNewBatch = () => {
    closeAllStreams()
    trainStore.setRunning(experimentKey, false)
    autoBoundVoiceRef.current = experimentKey
    setRunExpDir('')
    setUsage(null)
    message.info(t('train.new_batch_mode', { step: t('train.preprocess') }))
  }

  /** 删除批次：工作位 + 归档权重 + 批次清单；被成品引用时后端拒绝。 */
  const deleteBatch = (batch: ExperimentSummary) => {
    const qualified = `${batch.voice}/${batch.run_id}`
    Modal.confirm({
      title: t('batch.delete_confirm_title'),
      content: (
        <Space orientation="vertical" size={8}>
          <Text>
            {t('batch.delete_confirm_prefix')}
            <Text strong>{formatRunDate(batch.run_id)}</Text>
            {t('batch.delete_confirm_suffix', { name: qualified })}
          </Text>
          <Text type="secondary">{t('batch.delete_confirm_size', { size: formatBytes(batch.bytes) })}</Text>
          <Text type="secondary">{t('batch.delete_confirm_trash')}</Text>
        </Space>
      ),
      okText: t('batch.delete_ok'),
      okType: 'danger',
      cancelText: t('common.cancel'),
      onOk: async () => {
        const result = await trainApi.purgeRun(qualified)
        if (!result.ok) {
          message.error({ content: result.message, duration: 8 })
          return
        }
        message.success({ content: t('batch.deleted', { size: formatBytes(result.freedBytes) }), duration: 6 })
        if (runExpDir === qualified) {
          autoBoundVoiceRef.current = ''
          setRunExpDir('')
          setUsage(null)
          trainStore.clearExperiment(experimentKey)
        }
        await loadExperiments()
        refreshBatchStatus()
      },
    })
  }

  const showProgress = currentStep === 1 || trainProgress.currentEpoch > 0 || workflowStatus.trainEpoch > 0

  const handleExpDirChange = async (expDir: string) => {
    if (experiments.some((item) => item.voice === expDir)) {
      message.loading({ content: t('train.loading_experiment', { name: expDir }), key: 'loadConfig' })
      try {
        await loadConfigForExperiment(expDir)
        // 换声音即解除批次绑定，由批次列表自动接上该声音的最新批次
        autoBoundVoiceRef.current = ''
        setRunExpDir('')
        message.success({ content: t('train.loaded_config', { name: expDir }), key: 'loadConfig', duration: 2 })
      } catch (error) {
        console.error('Failed to load experiment config:', error)
        message.error({ content: t('train.load_config_failed', { detail: String(error) }), key: 'loadConfig', duration: 3 })
      }
    } else {
      handleConfigChange({ expDir })
    }
  }

  /**
   * 选训练集文件夹。名字要先定下来：`saveConfig` 写的是以 `exp_dir` 为主键的
   * configs 行，空名入库会盖掉 last_experiment，还会在下次启动时因为
   * `ORDER BY exp_dir` 把它排到最前、当成默认配置读回来。
   * 与「把素材拖进导入框」走同一道前置校验。
   */
  const handleSelectTrainsetDir = async () => {
    if (!experimentKey) {
      message.warning(t('train.exp_name_required'))
      return
    }
    try {
      const path = await trainApi.selectDirectory(t('train.select_trainset_dir'))
      if (path) {
        saveConfig({ trainsetDir: path.trim() })
        message.success(t('train.trainset_selected', { path }))
      } else {
        message.info(t('train.no_folder_selected'))
      }
    } catch (error) {
      console.error('选择文件夹失败:', error)
      message.error(t('train.select_folder_failed', { detail: String(error) }))
    }
  }

  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <div>
        <Title level={3} style={{ margin: 0, fontWeight: 600 }}>
          {t('nav.train')}
        </Title>
        <Text type="secondary" style={{ marginTop: 4, display: 'block', fontSize: 14 }}>
          {t('train.page_desc')}
        </Text>
      </div>

      <Alert type="info" showIcon message={t('train.flow_alert_title')} description={t('train.flow_alert_desc')} />

      <RecordStep
        config={config}
        running={running}
        hasStartedWorkflow={running && currentStep === 0}
        experimentOptions={experimentOptions}
        recordedNonce={recordedNonce}
        onConfigChange={handleConfigChange}
        onExpDirChange={handleExpDirChange}
        onSelectDirectory={handleSelectTrainsetDir}
        onRecord={() => setRecordOpen(true)}
      />

      <PreprocessStep
        config={config}
        status={workflowStatus.preprocess}
        running={running && currentStep === 0}
        canRun={!running}
        usage={usage}
        onConfigChange={handleConfigChange}
        onRun={runPreprocess}
      />

      <FeatureExtractionSteps
        preprocessStatus={workflowStatus.preprocess}
        f0Status={workflowStatus.f0}
        audioStatus={workflowStatus.audio}
        ifF0={config.ifF0}
        running={running}
        currentExtracting={currentExtracting}
        usage={usage}
        f0Percent={steps[0]?.percent}
        audioPercent={steps[0]?.percent}
        onExtractF0={runExtractF0}
        onExtractAudio={runExtractAudio}
      />

      <TrainModelStep
        config={config}
        trainStatus={workflowStatus.train}
        featuresStatus={workflowStatus.audio}
        indexStatus={workflowStatus.index}
        trainEpoch={workflowStatus.trainEpoch}
        totalEpoch={config.totalEpoch}
        running={running && currentStep === 1}
        canRun={!running && workflowStatus.audio === 'done' && !pretrainedMissing}
        pretrained={pretrained}
        pretrainedDownloading={pretrainedDownloading}
        onDownloadPretrained={downloadPretrained}
        usage={usage}
        onConfigChange={handleConfigChange}
        onRun={runTrain}
        onStop={stopTrain}
        onExtractAudio={runExtractAudio}
        extractingAudio={currentExtracting === 'audio'}
        onBuildIndex={() => runTrainIndex(true)}
        onClearTraining={() => {
          if (!runExpDir) {
            message.warning(t('train.batch_not_ready_clean'))
            return
          }
          Modal.confirm({
            title: t('batch.reset_confirm_title'),
            content: (
              <Space orientation="vertical" size={8}>
                <Text>
                  {t('batch.reset_confirm_prefix')}
                  <Text strong>{workExpDir}</Text>
                  {t('batch.reset_confirm_suffix')}
                </Text>
                <ul style={{ margin: '8px 0', paddingLeft: 20 }}>
                  <li>{t('batch.reset_item_model')}</li>
                  <li>{t('batch.reset_item_index')}</li>
                  <li>{t('batch.reset_item_features')}</li>
                </ul>
                <Text type="success">{t('batch.reset_kept')}</Text>
                <Text type="secondary">{t('batch.reset_trash')}</Text>
              </Space>
            ),
            okText: t('batch.reset_ok'),
            okType: 'danger',
            cancelText: t('common.cancel'),
            onOk: async () => {
              try {
                const result = await trainApi.resetExperiment(workExpDir)
                if (result.ok) {
                  message.success({
                    content: t('batch.reset_done', { size: (result.freedBytes / 1024 / 1024).toFixed(1) }),
                    duration: 8,
                  })
                  trainStore.clearExperiment(experimentKey)
                  setUsage(null)
                  refreshBatchStatus()
                  void loadExperiments()
                } else {
                  message.error({ content: result.message, duration: 8 })
                }
              } catch (error) {
                message.error(t('batch.reset_failed', { detail: String(error) }))
              }
            },
          })
        }}
      />

      {showProgress && (
        <TrainProgress
          trainProgress={trainProgress}
          trainStatus={workflowStatus.train}
          indexStatus={workflowStatus.index}
          trainEpoch={workflowStatus.trainEpoch}
          totalEpoch={config.totalEpoch}
          checkpointPath={checkpointPath}
          trainProgressStreamStatus={trainProgressStreamStatus}
        />
      )}

      {steps[currentStep].log && <TrainLogViewer log={steps[currentStep].log} status={steps[currentStep].status} logStreamStatus={logStreamStatus} running={running && currentStep === 1} />}

      <NextStepsGuide />

      <Card
        title={
          <Space>
            <FolderOpenOutlined />
            <span>{t('batch.card_title')}</span>
          </Space>
        }
        size="small"
        extra={
          <Space>
            <Button size="small" icon={<PlusOutlined />} onClick={startNewBatch} disabled={running}>
              {t('batch.new')}
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={() => {
                void loadExperiments()
                refreshBatchStatus()
              }}
            >
              {t('common.refresh')}
            </Button>
          </Space>
        }
      >
        <BatchTable batches={voiceBatches} currentRunKey={runExpDir} running={running} onLoad={loadBatch} onDelete={deleteBatch} emptyText={t('batch.empty')} />
        {usage && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('batch.reclaimable', { size: formatBytes(usage.reclaimable) })}
            {usage.reclaimed > 0 ? t('batch.reclaimed', { size: formatBytes(usage.reclaimed) }) : ''}
          </Text>
        )}
      </Card>

      {runExpDir && (
        <Card
          title={
            <Space>
              <FolderOpenOutlined />
              <span>{t('batch.dir_structure')}</span>
            </Space>
          }
          size="small"
          extra={
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => {
                Modal.confirm({
                  title: t('batch.reset_confirm_title'),
                  content: (
                    <Space orientation="vertical" size={8}>
                      <Text>
                        {t('batch.reset_confirm_prefix')}
                        <Text strong>{workExpDir}</Text>
                        {t('batch.reset_confirm_suffix')}
                      </Text>
                      <Text type="secondary">{t('batch.reset_clear_all')}</Text>
                      <ul style={{ margin: '8px 0', paddingLeft: 20 }}>
                        <li>{t('batch.reset_item_model')}</li>
                        <li>{t('batch.reset_item_index')}</li>
                        <li>{t('batch.reset_item_features')}</li>
                      </ul>
                      <Text type="success">{t('batch.reset_kept')}</Text>
                      <Text type="secondary">{t('batch.reset_trash')}</Text>
                    </Space>
                  ),
                  okText: t('batch.reset_ok'),
                  okType: 'danger',
                  cancelText: t('common.cancel'),
                  onOk: async () => {
                    try {
                      const result = await trainApi.resetExperiment(workExpDir)
                      if (result.ok) {
                        message.success({
                          content: t('batch.reset_done', { size: (result.freedBytes / 1024 / 1024).toFixed(1) }),
                          duration: 8,
                        })
                        trainStore.clearExperiment(experimentKey)
                        setUsage(null)
                        refreshBatchStatus()
                        void loadExperiments()
                      } else {
                        message.error({ content: result.message, duration: 8 })
                      }
                    } catch (error) {
                      message.error(t('batch.reset_failed', { detail: String(error) }))
                    }
                  },
                })
              }}
            >
              {t('batch.reset')}
            </Button>
          }
        >
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t('batch.dir_preprocess')}>
              <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                <Text code>{expPath ? `${expPath}/` : t('common.loading')}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('batch.dir_preprocess_desc')}
                </Text>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label={t('batch.dir_artifacts')}>
              <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                <Text code>{expPath ? `${expPath}/` : t('common.loading')}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('batch.dir_artifacts_desc')}
                </Text>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label={t('batch.dir_model_file')}>
              <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                <Text code>{expPath ? `${expPath}/G_*.pth` : t('common.loading')}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('batch.dir_model_file_desc')}
                </Text>
              </Space>
            </Descriptions.Item>
            {workflowStatus.index === 'done' && (
              <Descriptions.Item label={t('batch.dir_index_file')}>
                <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                  <Text code>{expPath ? `${expPath}/added_*.index` : t('common.loading')}</Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {t('batch.dir_index_file_desc')}
                  </Text>
                </Space>
              </Descriptions.Item>
            )}
            <Descriptions.Item label={t('batch.dir_train_log')}>
              <Space orientation="vertical" size={2} style={{ width: '100%' }}>
                <Text code>{expPath ? `${expPath}/train.log` : t('common.loading')}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('batch.dir_train_log_desc')}
                </Text>
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label={t('batch.quick_actions')}>
              <Space>
                <Button
                  size="small"
                  icon={<FolderOpenOutlined />}
                  onClick={async () => {
                    try {
                      await workspaceApi.openInFinder(expPath)
                      message.success(t('batch.opened_in_finder', { path: expPath }))
                    } catch (error) {
                      message.error(t('batch.open_failed', { detail: String(error) }))
                    }
                  }}
                >
                  {t('batch.open_in_finder')}
                </Button>
              </Space>
            </Descriptions.Item>
          </Descriptions>
        </Card>
      )}

      <RecordWizard
        open={recordOpen}
        initialVoice={config.expDir}
        onClose={() => setRecordOpen(false)}
        onFinish={(voice, dir) => {
          saveConfig({ expDir: voice, trainsetDir: dir })
          setRecordedNonce((n) => n + 1)
          setRecordOpen(false)
          message.success(t('record.saved', { path: dir }))
        }}
      />
    </Space>
  )
}
