import { useEffect, useRef, useState } from 'react'
import { Button, Typography } from 'antd'
import { PauseCircleOutlined, PlayCircleOutlined } from '@ant-design/icons'
import { convertFileSrc } from '@tauri-apps/api/core'
import { useI18n } from '@/i18n'

const { Text } = Typography

/**
 * 同一时刻只让一个录音在放：新一个开始播放时把上一个按停。
 * 段落列表里每行都挂一个播放器，不做互斥的话叠着播根本听不出是哪一段。
 */
let playingEl: HTMLAudioElement | null = null

interface TakePlayerProps {
  /** 录音文件的绝对路径 */
  path: string
  /** 播放条右侧的补充说明（时长、削顶率等） */
  hint?: string
  size?: 'small' | 'middle' | 'large'
}

/** 逐段试听：录完一段就能立刻回放，验证音质、底噪与有没有念错。 */
export const TakePlayer = ({ path, hint, size = 'small' }: TakePlayerProps) => {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    const el = audioRef.current
    if (!open || !el) return
    const claim = () => {
      if (playingEl && playingEl !== el) playingEl.pause()
      playingEl = el
    }
    el.addEventListener('play', claim)
    // 收起时正播着的话要立刻停下，否则声音会继续留在后台
    if (open) claim()
    return () => {
      el.removeEventListener('play', claim)
      if (playingEl === el) {
        el.pause()
        playingEl = null
      }
    }
  }, [open])

  if (!path) return null

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Button
        size={size}
        type="text"
        icon={open ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
        onClick={() => setOpen((prev) => !prev)}
      >
        {open ? t('record.stop_play') : t('record.play_take')}
      </Button>
      {open && (
        <audio ref={audioRef} controls autoPlay src={convertFileSrc(path)} style={{ height: 30, flex: 1, minWidth: 180 }} />
      )}
      {hint && (
        <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
          {hint}
        </Text>
      )}
    </div>
  )
}
