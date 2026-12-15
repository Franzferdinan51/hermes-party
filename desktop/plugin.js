/**
 * Hermes Party — Hermes Agent Desktop plugin.
 *
 * Installed as a unified package under `$HERMES_HOME/plugins/hermes-party/`
 * (or standalone under `$HERMES_HOME/desktop-plugins/hermes-party/plugin.js`).
 *
 * Plain ESM, loaded uncompiled by Hermes Desktop.
 * Imports are strictly limited to `@hermes/plugin-sdk`, `react`, `react/jsx-runtime`.
 */

import {
  Badge,
  Button,
  cn,
  CopyButton,
  EmptyState,
  haptic,
  host,
  Input,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  STATUSBAR_AREAS,
  StatusDot,
  Tip,
  useMutation,
  usePluginI18n,
  useQuery,
  useQueryClient
} from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-party'
const ROUTE = '/hermes-party'
const STATUS_KEY = ['plugin', ID, 'status']

const LOCALES = {
  en: {
    title: 'Hermes Party',
    openCmd: 'Hermes Party: Open & Host',
    hosting: port => `Hosting :${port}`,
    stopped: 'Stopped',
    startBtn: 'Start Hosting',
    startHeroBtn: 'Start Hosting & Play',
    stopBtn: 'Stop',
    reloadBtn: 'Reload',
    browserBtn: 'Browser',
    copyLan: 'Copy LAN URL',
    joinPlaceholder: 'Room code (e.g. W97ZN)',
    joinBtn: 'Join',
    roomsMeta: (rooms, peers) => `${rooms} rooms · ${peers} online`,
    emptyTitle: 'Host & Play Hermes Party on This Computer',
    emptyDesc:
      'Start the local server in one click, then create a room (Online 5-letter code or Same Wi-Fi LAN) or join a friend right inside Hermes Desktop.',
    backendHint:
      'Enable the Hermes Party plugin backend in Capabilities → Plugins for one-click hosting, or connect to an already-running local URL below.',
    manualPlaceholder: 'http://127.0.0.1:8765',
    connectBtn: 'Open URL',
    startedToast: url => `Hermes Party hosting started at ${url}`,
    stoppedToast: 'Hermes Party hosting stopped.',
    statusTip: (port, peers) => `Hermes Party hosting on :${port} (${peers} online)`
  },
  ko: {
    title: 'Hermes Party',
    openCmd: 'Hermes Party: 열기 및 호스팅',
    hosting: port => `호스팅 중 :${port}`,
    stopped: '중지됨',
    startBtn: '호스팅 열기',
    startHeroBtn: '내 컴퓨터에 호스팅 열고 플레이',
    stopBtn: '중지',
    reloadBtn: '새로고침',
    browserBtn: '브라우저',
    copyLan: 'LAN 주소 복사',
    joinPlaceholder: '방 코드 5자리',
    joinBtn: '입장',
    roomsMeta: (rooms, peers) => `방 ${rooms}개 · 접속 ${peers}명`,
    emptyTitle: '내 컴퓨터에서 바로 호스팅하고 방 파기·입장',
    emptyDesc:
      '버튼 한 번으로 로컬 호스팅을 연 뒤, Hermes Desktop 창 안에서 바로 방을 파거나(온라인 5자리 코드 / 같은 Wi-Fi LAN) 친구 코드로 입장할 수 있습니다.',
    backendHint:
      '원클릭 호스팅을 쓰려면 Capabilities → Plugins에서 Hermes Party를 켜 주세요. 이미 실행 중인 로컬 서버가 있다면 아래 주소로 바로 열 수 있습니다.',
    manualPlaceholder: 'http://127.0.0.1:8765',
    connectBtn: '주소 열기',
    startedToast: url => `Hermes Party 호스팅 시작: ${url}`,
    stoppedToast: 'Hermes Party 호스팅을 중지했습니다.',
    statusTip: (port, peers) => `Hermes Party 호스팅 중 :${port} (접속 ${peers}명)`
  }
}

let apiRest = null
let apiOs = null
let apiStorage = null

function cleanCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5)
}

function buildGameUrl(baseUrl, joinCode, nonce) {
  try {
    const u = new URL(baseUrl)
    if (joinCode && joinCode.length === 5) u.searchParams.set('join', joinCode)
    if (nonce) u.searchParams.set('_r', String(nonce))
    return u.toString()
  } catch {
    return baseUrl
  }
}

function PartyStatusChip() {
  const t = usePluginI18n(ID)
  const { data } = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => apiRest('/status'),
    enabled: Boolean(apiRest),
    refetchInterval: 15_000,
    retry: false
  })

  if (!data?.running) return null

  return jsx(Tip, {
    label: t('statusTip', data.port, data.peers || 0),
    children: jsxs('button', {
      type: 'button',
      className: cn(
        'inline-flex h-full items-center gap-1 rounded-none px-1.5 text-[0.6875rem] tabular-nums transition-colors',
        'text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground'
      ),
      onClick: () => {
        haptic('tap')
        host.navigate(ROUTE)
      },
      children: [
        jsx(StatusDot, { tone: 'good' }),
        jsx('span', { children: `Party :${data.port}` })
      ]
    })
  })
}

function HermesPartyPage() {
  const t = usePluginI18n(ID)
  const qc = useQueryClient()
  const frameRef = useRef(null)
  const [joinCode, setJoinCode] = useState('')
  const [activeJoin, setActiveJoin] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [manualUrl, setManualUrl] = useState(() => apiStorage?.get('manualUrl') || 'http://127.0.0.1:8765')
  const [connectedManual, setConnectedManual] = useState('')

  const statusQuery = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => apiRest('/status'),
    enabled: Boolean(apiRest),
    refetchInterval: 8_000,
    retry: false
  })

  const startMut = useMutation({
    mutationFn: () => apiRest('/start', { method: 'POST', body: {} }),
    onSuccess: data => {
      qc.setQueryData(STATUS_KEY, data)
      if (data?.localUrl) {
        setConnectedManual('')
        host.notify({ kind: 'success', message: t('startedToast', data.localUrl) })
      }
    },
    onError: err => {
      host.notify({ kind: 'error', message: String(err?.message || err || 'Failed to start host') })
    }
  })

  const stopMut = useMutation({
    mutationFn: () => apiRest('/stop', { method: 'POST', body: {} }),
    onSuccess: data => {
      qc.setQueryData(STATUS_KEY, data)
      setActiveJoin('')
      host.notify({ kind: 'info', message: t('stoppedToast') })
    },
    onError: err => {
      host.notify({ kind: 'error', message: String(err?.message || err || 'Failed to stop host') })
    }
  })

  const st = statusQuery.data
  const backendError = statusQuery.isError
  const runningUrl = st?.running && st?.localUrl ? st.localUrl : connectedManual
  const lanUrl = st?.lanUrls?.[0] || ''
  const iframeSrc = runningUrl ? buildGameUrl(runningUrl, activeJoin, reloadNonce) : ''

  useEffect(() => {
    if (runningUrl && frameRef.current) {
      frameRef.current.focus?.()
    }
  }, [runningUrl, reloadNonce])

  const submitJoin = e => {
    e.preventDefault()
    const code = cleanCode(joinCode)
    if (code.length !== 5) return
    haptic('tap')
    setActiveJoin(code)
    setReloadNonce(n => n + 1)
    if (!runningUrl && !backendError && !startMut.isPending) {
      startMut.mutate()
    }
  }

  const openManual = e => {
    e.preventDefault()
    const trimmed = String(manualUrl || '').trim()
    if (!/^https?:\/\//i.test(trimmed)) return
    apiStorage?.set('manualUrl', trimmed)
    setConnectedManual(trimmed)
    setReloadNonce(n => n + 1)
  }

  const headerBar = jsxs('div', {
    className:
      'flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-(--ui-stroke-secondary) px-3 py-2 text-xs',
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(StatusDot, { tone: runningUrl ? 'good' : 'muted' }),
          jsx('span', { className: 'font-medium text-foreground', children: t('title') }),
          jsx(Badge, {
            variant: runningUrl ? 'default' : 'muted',
            children: st?.running
              ? t('hosting', st.port)
              : connectedManual
                ? connectedManual.replace(/^https?:\/\//, '')
                : t('stopped')
          }),
          st?.running
            ? jsx('span', {
                className: 'text-(--ui-text-tertiary) tabular-nums',
                children: t('roomsMeta', st.rooms || 0, st.peers || 0)
              })
            : null
        ]
      }),
      jsxs('div', {
        className: 'flex flex-wrap items-center gap-1.5',
        children: [
          runningUrl
            ? jsxs('form', {
                onSubmit: submitJoin,
                className: 'flex items-center gap-1',
                children: [
                  jsx(Input, {
                    value: joinCode,
                    onChange: e => setJoinCode(cleanCode(e.target.value)),
                    placeholder: t('joinPlaceholder'),
                    className: 'h-7 w-28 font-mono text-xs uppercase',
                    maxLength: 5
                  }),
                  jsx(Button, {
                    type: 'submit',
                    size: 'sm',
                    variant: 'secondary',
                    disabled: cleanCode(joinCode).length !== 5,
                    children: t('joinBtn')
                  })
                ]
              })
            : null,
          lanUrl
            ? jsx(CopyButton, {
                text: lanUrl,
                label: t('copyLan'),
                showLabel: true,
                buttonSize: 'sm',
                buttonVariant: 'ghost'
              })
            : null,
          runningUrl
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                variant: 'ghost',
                onClick: () => {
                  haptic('tap')
                  setReloadNonce(n => n + 1)
                },
                children: t('reloadBtn')
              })
            : null,
          runningUrl && apiOs
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                variant: 'ghost',
                onClick: () => {
                  haptic('tap')
                  void apiOs.openExternal(runningUrl)
                },
                children: t('browserBtn')
              })
            : null,
          !backendError && st?.running
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                variant: 'outline',
                disabled: stopMut.isPending,
                onClick: () => {
                  haptic('tap')
                  stopMut.mutate()
                },
                children: t('stopBtn')
              })
            : !backendError
              ? jsx(Button, {
                  type: 'button',
                  size: 'sm',
                  disabled: startMut.isPending,
                  onClick: () => {
                    haptic('tap')
                    startMut.mutate()
                  },
                  children: t('startBtn')
                })
              : null
        ]
      })
    ]
  })

  const body = runningUrl
    ? jsx('div', {
        className: 'relative min-h-0 flex-1 overflow-hidden',
        children: jsx('iframe', {
          ref: frameRef,
          src: iframeSrc,
          title: 'Hermes Party',
          className: 'h-full w-full border-0',
          allow: 'autoplay; clipboard-write; clipboard-read',
          sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups'
        })
      })
    : jsxs('div', {
        className: 'flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6',
        children: [
          jsx(EmptyState, {
            title: t('emptyTitle'),
            description: backendError ? t('backendHint') : t('emptyDesc'),
            className: 'min-h-0'
          }),
          !backendError
            ? jsx(Button, {
                type: 'button',
                size: 'lg',
                disabled: startMut.isPending,
                onClick: () => {
                  haptic('tap')
                  startMut.mutate()
                },
                children: t('startHeroBtn')
              })
            : null,
          st?.error
            ? jsx('div', {
                className: 'max-w-md text-center text-xs text-(--ui-text-tertiary)',
                children: st.error
              })
            : null,
          backendError
            ? jsxs('form', {
                onSubmit: openManual,
                className: 'flex w-full max-w-sm items-center gap-2',
                children: [
                  jsx(Input, {
                    value: manualUrl,
                    onChange: e => setManualUrl(e.target.value),
                    placeholder: t('manualPlaceholder'),
                    className: 'h-8 flex-1 font-mono text-xs'
                  }),
                  jsx(Button, {
                    type: 'submit',
                    size: 'sm',
                    children: t('connectBtn')
                  })
                ]
              })
            : null
        ]
      })

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col',
    children: [headerBar, body]
  })
}

export default {
  id: ID,
  name: 'Hermes Party',
  description: 'Host and play Hermes Party (Mario Party DS-style board game) right inside Hermes Desktop.',
  register(ctx) {
    apiRest = ctx.rest
    apiOs = ctx.os
    apiStorage = ctx.storage
    ctx.i18n.register(LOCALES)
    ctx.onDispose(() => {
      apiRest = null
      apiOs = null
      apiStorage = null
    })

    ctx.registerMany([
      {
        id: 'page',
        area: ROUTES_AREA,
        data: { path: ROUTE },
        render: () => jsx(HermesPartyPage, {})
      },
      {
        id: 'nav',
        area: SIDEBAR_NAV_AREA,
        order: 60,
        data: { path: ROUTE, label: 'Hermes Party', codicon: 'game' }
      },
      {
        id: 'open',
        area: PALETTE_AREA,
        data: {
          id: `${ID}.open`,
          label: ctx.i18n.t('openCmd'),
          keywords: ['hermes', 'party', 'game', 'board', 'host', 'room', 'multiplayer'],
          run: () => host.navigate(ROUTE)
        }
      },
      {
        id: 'status-chip',
        area: STATUSBAR_AREAS.right,
        order: 125,
        render: () => jsx(PartyStatusChip, {})
      }
    ])
  }
}
