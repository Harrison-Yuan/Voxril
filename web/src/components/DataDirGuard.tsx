import { useCallback, useEffect, useState } from 'react'
import { Button, Modal, Space, Typography, message } from 'antd'
import {
  ExclamationCircleOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
  SafetyOutlined,
  SettingOutlined,
} from '@ant-design/icons'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { envApi } from '@/api/env'
import type { DataDirStatus } from '@/api/env'
import { useI18n } from '@/i18n'

const { Text } = Typography

/**
 * 数据目录守卫：数据目录不可写时引导用户处理。
 *
 * 关键分支：目录里已经有环境与模型时，绝大多数情况只是系统还没放行外置卷
 * （macOS 的可移动卷授权），数据本身完好。此时要把人往「授权后重试」引；
 * 「另选目录」是带二次确认的危险动作——换过去等于重下几 GB，
 * 还会让用户以为原有数据丢了。
 */
export default function DataDirGuard() {
  const { t } = useI18n()
  const [status, setStatus] = useState<DataDirStatus | null>(null)
  const [picking, setPicking] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    envApi
      .getDataDirStatus()
      .then(setStatus)
      .catch(() => {})
  }, [])

  const refresh = useCallback(async () => {
    setRetrying(true)
    try {
      const next = await envApi.getDataDirStatus()
      setStatus(next)
      if (next.writable) message.success(t('datadir.retry_ok'))
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e)
      message.error(`${t('datadir.save_failed')}: ${detail}`)
    } finally {
      setRetrying(false)
    }
  }, [t])

  if (!status || status.writable) return null

  // 目录里已有环境与模型：不要引导换目录
  const rescue = status.has_data

  // 成因文案按 access 取本地化版本；缺键时回落后端给的描述
  const accessKey = `datadir.access.${status.access}`
  const accessText = t(accessKey) === accessKey ? status.access_detail : t(accessKey)

  const pickDir = async () => {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog')
      const dir = await open({
        directory: true,
        multiple: false,
        title: t('datadir.pick_title'),
        defaultPath: status.path,
      })
      if (!dir || typeof dir !== 'string') return
      setPicking(true)
      await envApi.setDataDir(dir)
      setStatus({ ...status, path: dir })
      setSaved(true)
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e)
      message.error(`${t('datadir.save_failed')}: ${detail}`)
    } finally {
      setPicking(false)
    }
  }

  const chooseOther = () => {
    Modal.confirm({
      title: t('datadir.rescue_pick_title'),
      content: t('datadir.rescue_pick_desc'),
      okText: t('datadir.rescue_pick_ok'),
      okButtonProps: { danger: true },
      cancelText: t('common.cancel'),
      onOk: () => pickDir(),
    })
  }

  const openSettings = async () => {
    try {
      await envApi.openPrivacySettings()
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e)
      message.error(`${t('datadir.settings_failed')}: ${detail}`)
    }
  }

  // 主动请求授权：后端会先清掉本应用「可移动卷」的旧决定，再访问一次目录，
  // 系统因此重新弹窗。调用会在用户点完系统弹窗后才返回。
  const requestAccess = async () => {
    setRequesting(true)
    try {
      const next = await envApi.requestRemovableAccess()
      setStatus(next)
      if (next.writable) {
        message.success(t('datadir.retry_ok'))
      } else {
        message.warning(t('datadir.request_pending'))
      }
    } catch (e: unknown) {
      const detail = e instanceof Error ? e.message : String(e)
      message.error(`${t('datadir.save_failed')}: ${detail}`)
    } finally {
      setRequesting(false)
    }
  }

  const exitApp = () => {
    void getCurrentWindow().close()
  }

  return (
    <Modal
      open
      centered
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      title={
        <Space>
          <ExclamationCircleOutlined style={{ color: 'var(--color-warning)' }} />
          {saved ? t('datadir.saved_title') : rescue ? t('datadir.rescue_title') : t('datadir.title')}
        </Space>
      }
      footer={
        saved
          ? [
              <Button key="exit" onClick={exitApp}>
                {t('datadir.exit')}
              </Button>,
              <Button key="restart" type="primary" icon={<ReloadOutlined />} onClick={() => void envApi.restart()}>
                {t('datadir.restart')}
              </Button>,
            ]
          : [
              <Button key="exit" onClick={exitApp}>
                {t('datadir.exit')}
              </Button>,
              ...(rescue
                ? [
                    <Button key="other" danger onClick={chooseOther}>
                      {t('datadir.rescue_pick')}
                    </Button>,
                  ]
                : []),
              ...(status.needs_authorization
                ? [
                    <Button key="settings" icon={<SettingOutlined />} onClick={() => void openSettings()}>
                      {t('datadir.open_settings')}
                    </Button>,
                    <Button key="recheck" icon={<ReloadOutlined />} loading={retrying} onClick={() => void refresh()}>
                      {t('datadir.recheck')}
                    </Button>,
                    <Button
                      key="request"
                      type="primary"
                      icon={<SafetyOutlined />}
                      loading={requesting}
                      onClick={() => void requestAccess()}
                    >
                      {t('datadir.request_access')}
                    </Button>,
                  ]
                : [
                    <Button
                      key="retry"
                      icon={<ReloadOutlined />}
                      loading={retrying}
                      type={rescue ? 'primary' : 'default'}
                      onClick={() => void refresh()}
                    >
                      {rescue ? t('datadir.recheck') : t('datadir.retry_short')}
                    </Button>,
                    ...(rescue
                      ? []
                      : [
                          <Button key="pick" type="primary" icon={<FolderOpenOutlined />} loading={picking} onClick={pickDir}>
                            {t('datadir.pick')}
                          </Button>,
                        ]),
                  ]),
            ]
      }
    >
      <Space orientation="vertical" size={12} style={{ width: '100%' }}>
        <Text>{saved ? t('datadir.saved_desc') : rescue ? t('datadir.rescue_desc') : t('datadir.desc')}</Text>
        <Text code style={{ wordBreak: 'break-all', fontSize: 12 }}>
          {status.path}
        </Text>
        {saved ? null : (
          <>
            {accessText ? (
              <Text type="warning" style={{ fontSize: 12 }}>
                {accessText}
              </Text>
            ) : null}
            {rescue ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {t('datadir.rescue_hint')}
              </Text>
            ) : (
              <>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {t('datadir.hint')}
                </Text>
                <Text type="warning" style={{ fontSize: 12 }}>
                  {t('datadir.warn_c')}
                </Text>
              </>
            )}
          </>
        )}
      </Space>
    </Modal>
  )
}
