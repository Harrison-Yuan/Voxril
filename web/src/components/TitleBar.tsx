import { useState, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  ThunderboltOutlined,
  SoundOutlined,
  ScissorOutlined,
  SettingOutlined,
  AppstoreOutlined,
  CustomerServiceOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons'

import { useI18n } from '../i18n'
import { VoxMark } from './VoxMark'
import UpdateButton from './UpdateButton'

/** 主流程入口：一键翻唱打头，训练/直播/模型/设置并列。 */
const PRIMARY_NAV = [
  { key: '/cover', navKey: 'nav.cover', icon: <PlayCircleOutlined /> },
  { key: '/train', navKey: 'nav.train', icon: <ThunderboltOutlined /> },
  { key: '/live', navKey: 'nav.live', icon: <CustomerServiceOutlined /> },
  { key: '/models', navKey: 'nav.models', icon: <AppstoreOutlined /> },
  { key: '/settings', navKey: 'nav.settings', icon: <SettingOutlined /> },
] as const

/**
 * 手动分步的老流程。原先收在「高级模式」下拉里，Windows 用户反馈点菜单项进不去：
 * 标题栏整条都是拖拽区（startDragging 会吃掉这次 mousedown 之后的 click），
 * 下拉触发与弹层都依赖 antd 给节点挂上 `ant-dropdown-trigger` 才被排除在拖拽外，
 * 少匹配一处就是「点了没反应」。这两项改用与主流程完全相同的 <Link> 实现，
 * 命中 `a` 选择器，不经过任何弹层与拖拽判定。
 */
const ADVANCED_NAV = [
  { key: '/uvr', navKey: 'nav.uvr', icon: <ScissorOutlined /> },
  { key: '/infer', navKey: 'nav.infer', icon: <SoundOutlined /> },
] as const

const navItemStyle = (isActive: boolean, muted = false): React.CSSProperties => ({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '5px 10px',
  borderRadius: 'var(--radius-md)',
  fontSize: 12.5,
  fontWeight: isActive ? 600 : 400,
  color: isActive
    ? 'var(--color-primary-hover)'
    : muted
      ? 'var(--color-text-tertiary)'
      : 'var(--color-text-secondary)',
  background: isActive ? 'var(--color-primary-subtle)' : 'transparent',
  textDecoration: 'none',
  transition: 'var(--transition-fast)',
  border: isActive ? '1px solid var(--color-primary-border)' : '1px solid transparent',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
})

const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0

/** 落在这些元素上不发起窗口拖动 */
const NON_DRAG_SELECTOR = 'a,button,input,select,textarea,[role="button"],[role="combobox"],[data-no-drag],.ant-btn,.ant-dropdown-trigger,.ant-popover,.ant-dropdown'

/** 两次按下间隔小于这个值且位置几乎不变，视为双击标题栏 */
const DOUBLE_CLICK_MS = 400

export default function TitleBar() {
  const location = useLocation()
  const { t } = useI18n()
  const active = location.pathname
  /** 首页与 `/cover` 是同一个页面，高亮一并处理。 */
  const coverActive = active === '/' || active === '/cover'
  const [maximized, setMaximized] = useState(false)
  const lastPressRef = useRef({ x: 0, y: 0, at: 0 })

  useEffect(() => {
    const win = getCurrentWindow()
    win
      .isMaximized()
      .then(setMaximized)
      .catch(() => {})
    const unsub = win.onResized(() => {
      win
        .isMaximized()
        .then(setMaximized)
        .catch(() => {})
    })
    return () => {
      unsub.then((fn) => fn()).catch(() => {})
    }
  }, [])

  // 权限缺失或系统拒绝时静默失败即可，不能留 unhandled rejection
  const handleMinimize = () => {
    getCurrentWindow()
      .minimize()
      .catch(() => {})
  }
  const handleMaximize = () => {
    getCurrentWindow()
      .toggleMaximize()
      .catch(() => {})
  }
  const handleClose = () => {
    getCurrentWindow()
      .close()
      .catch(() => {})
  }

  /**
   * 无边框窗口拖动。`data-tauri-drag-region` 与 Windows 上的系统文件拖放互斥
   * （开启拖放后拖不动窗口），所以统一走 startDragging，双击最大化在 JS 侧判定。
   */
  const handleWindowDrag = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest(NON_DRAG_SELECTOR)) return

    const previous = lastPressRef.current
    const now = Date.now()
    const doubleClick =
      now - previous.at < DOUBLE_CLICK_MS &&
      Math.abs(event.clientX - previous.x) < 6 &&
      Math.abs(event.clientY - previous.y) < 6
    lastPressRef.current = { x: event.clientX, y: event.clientY, at: now }

    if (doubleClick) {
      lastPressRef.current.at = 0
      handleMaximize()
      return
    }
    getCurrentWindow()
      .startDragging()
      .catch(() => {})
  }

  return (
    <div
      onMouseDown={handleWindowDrag}
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        height: 48,
        padding: isMac ? '0 12px 0 0' : '0 12px',
        background: 'rgba(13,17,23,0.92)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        borderBottom: '1px solid var(--color-border-subtle)',
        userSelect: 'none',
      }}
    >
      {/* macOS traffic lights */}
      {isMac && (
        <div
          style={{
            display: 'flex',
            gap: 8,
            paddingLeft: 14,
            paddingRight: 16,
            flexShrink: 0,
            alignItems: 'center',
          }}
        >
          <WindowButton color="#ff5f57" onClick={handleClose} label={t('common.close')} icon="✕" />
          <WindowButton color="#febc2e" onClick={handleMinimize} label={t('shell.win_minimize')} icon="─" />
          <WindowButton color="#28c840" onClick={handleMaximize} label={maximized ? t('shell.win_restore') : t('shell.win_maximize')} icon="▢" />
        </div>
      )}

      {/* Logo */}
      <Link
        to="/"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          textDecoration: 'none',
          flexShrink: 0,
          marginRight: 28,
        }}
      >
        <div style={{ filter: 'drop-shadow(0 2px 6px rgba(99,102,241,0.45))' }}>
          <VoxMark size={26} />
        </div>
        <span
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--color-text-primary)',
            letterSpacing: '-0.01em',
          }}
        >
          Voxril
        </span>
      </Link>

      {/* Nav 用 flex:1 撑开，右侧大片空白靠事件冒泡交给外层 handleWindowDrag */}
      <nav
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flex: 1,
          alignSelf: 'stretch',
        }}
      >
        {PRIMARY_NAV.map((item) => {
          const isActive = item.key === '/cover' ? coverActive : active === item.key
          return (
            <Link key={item.key} to={item.key} style={navItemStyle(isActive)}>
              <span style={{ fontSize: 12, opacity: isActive ? 1 : 0.65 }}>{item.icon}</span>
              {t(item.navKey)}
            </Link>
          )
        })}
        <span
          aria-hidden
          style={{
            width: 1,
            alignSelf: 'center',
            height: 18,
            margin: '0 6px',
            background: 'var(--color-border-default)',
            flexShrink: 0,
          }}
        />
        {ADVANCED_NAV.map((item) => (
          <Link
            key={item.key}
            to={item.key}
            // 分组含义保留在这里，不再单独占一个下拉入口
            title={t('nav.advanced')}
            style={navItemStyle(active === item.key, true)}
          >
            <span style={{ fontSize: 12, opacity: active === item.key ? 1 : 0.6 }}>{item.icon}</span>
            {t(item.navKey)}
          </Link>
        ))}
      </nav>

      {/* 更新入口：有新版本时图标高亮并带红点 */}
      <div data-no-drag style={{ flexShrink: 0, marginLeft: 8, marginRight: isMac ? 4 : 0 }}>
        <UpdateButton />
      </div>

      {/* Windows/Linux window controls */}
      {!isMac && (
        <div style={{ display: 'flex', gap: 0, flexShrink: 0, marginLeft: 8 }}>
          <WinButton onClick={handleMinimize}>─</WinButton>
          <WinButton onClick={handleMaximize}>{maximized ? '❐' : '□'}</WinButton>
          <WinButton onClick={handleClose} hoverColor="#e81123">
            ✕
          </WinButton>
        </div>
      )}
    </div>
  )
}

function WindowButton({ color, onClick, label, icon }: { color: string; onClick: () => void; label: string; icon: string }) {
  const [hover, setHover] = useState(false)
  return (
    <div
      role="button"
      aria-label={label}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 12,
        height: 12,
        borderRadius: '50%',
        background: color,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: 8,
        lineHeight: 1,
        color: 'rgba(0,0,0,0.5)',
        fontWeight: 700,
        transition: 'opacity 0.1s',
      }}
    >
      {hover && icon}
    </div>
  )
}

function WinButton({ onClick, children, hoverColor }: { onClick: () => void; children: React.ReactNode; hoverColor?: string }) {
  const [hover, setHover] = useState(false)
  return (
    <div
      role="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: 44,
        height: 48,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        fontSize: 11,
        color: hover ? '#fff' : 'var(--color-text-secondary)',
        background: hover ? hoverColor || 'var(--color-bg-hover)' : 'transparent',
        transition: 'var(--transition-fast)',
      }}
    >
      {children}
    </div>
  )
}
