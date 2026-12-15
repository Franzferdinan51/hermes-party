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
const UPDATE_KEY = ['plugin', ID, 'update']

const LOCALES = {
  en: {
    title: 'Hermes Party',
    openCmd: 'Hermes Party: Open & Host',
    hosting: port => `Hosting :${port}`,
    joinedBadge: hostLabel => `Joined ${hostLabel}`,
    stopped: 'Not connected',
    startBtn: 'Start Hosting',
    startHeroBtn: 'Start Hosting & Create Room',
    stopBtn: 'Stop Host',
    leaveBtn: 'Leave',
    reloadBtn: 'Reload',
    browserBtn: 'Browser',
    copyLan: 'Copy LAN URL',
    copyInvite: code => `Copy Invite (${code})`,
    copyCode: code => `Copy Code (${code})`,
    joinPlaceholder: 'Invite URL (http://...) or 5-letter code',
    joinBtn: 'Join Room',
    joinSectionTitle: 'Or join a friend’s room',
    joinSectionHint: 'Paste the host’s invite URL (e.g. http://192.168.x.x:8765/?join=ABCDE) or enter a 5-letter code.',
    invalidTarget: 'Enter a valid http(s):// invite URL or 5-letter room code.',
    roomsMeta: (rooms, peers) => `${rooms} rooms · ${peers} online`,
    emptyTitle: 'Host or Join Hermes Party in Hermes Desktop',
    emptyDesc:
      'Host a local server on your computer to create a room, or paste a friend’s invite URL below to join straight into their lobby.',
    backendHint:
      'Enable the Hermes Party plugin in Capabilities → Plugins for 1-click hosting. You can still join a friend’s invite URL directly below.',
    updateBtn: n => `Update (${n} new)`,
    updatingBtn: 'Updating…',
    updatedToast: 'Hermes Party updated. Reloading the game…',
    upToDateToast: 'Hermes Party is up to date.',
    startedToast: url => `Hermes Party hosting started at ${url}`,
    stoppedToast: 'Hermes Party hosting stopped.',
    statusTip: (port, peers) => `Hermes Party hosting on :${port} (${peers} online)`
  }
}

let apiRest = null
let apiOs = null
let apiStorage = null

/**
 * Parse a user-entered invite target into either:
 *  - { kind: 'url', url: 'http://host:port/?join=CODE' }
 *  - { kind: 'code', code: 'ABCDE' }
 *  - null if invalid.
 */
function parseJoinTarget(raw) {
  const s = String(raw || '').trim()
  if (!s) return null
  if (/^[a-z0-9]{5}$/i.test(s)) {
    return { kind: 'code', code: s.toUpperCase() }
  }
  const candidate = /^https?:\/\//i.test(s)
    ? s
    : /^[a-z0-9.-]+(:\d+)?(\/.*|\?.*)?$/i.test(s) && (s.includes('.') || s.includes(':') || s.startsWith('localhost'))
      ? `http://${s}`
      : ''
  if (!candidate) return null
  try {
    const u = new URL(candidate)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return { kind: 'url', url: u.toString() }
  } catch {
    return null
  }
}

function buildGameUrl(baseUrl, joinCode, nonce) {
  try {
    const u = new URL(baseUrl)
    if (joinCode && /^[A-Z0-9]{5}$/.test(joinCode)) u.searchParams.set('join', joinCode)
    if (nonce) u.searchParams.set('_r', String(nonce))
    return u.toString()
  } catch {
    return baseUrl
  }
}

function hostLabelOf(url) {
  try {
    const u = new URL(url)
    return u.host
  } catch {
    return url.replace(/^https?:\/\//, '')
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
  const [joinInput, setJoinInput] = useState(() => apiStorage?.get('lastInvite') || '')
  const [remoteUrl, setRemoteUrl] = useState('')
  const [activeJoin, setActiveJoin] = useState('')
  const [reloadNonce, setReloadNonce] = useState(0)
  const [roomInfo, setRoomInfo] = useState({ code: '', inviteUrl: '', isP2P: false })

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
        setRemoteUrl('')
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
      setRoomInfo({ code: '', inviteUrl: '', isP2P: false })
      host.notify({ kind: 'info', message: t('stoppedToast') })
    },
    onError: err => {
      host.notify({ kind: 'error', message: String(err?.message || err || 'Failed to stop host') })
    }
  })

  // In-app update: check upstream every 10 minutes, one click pulls, refreshes this half and restarts the host.
  const updateQuery = useQuery({
    queryKey: UPDATE_KEY,
    queryFn: () => apiRest('/update'),
    enabled: Boolean(apiRest),
    refetchInterval: 600_000,
    retry: false
  })
  const updateMut = useMutation({
    mutationFn: () => apiRest('/update', { method: 'POST', body: {} }),
    onSuccess: data => {
      qc.setQueryData(UPDATE_KEY, { ...data, updateAvailable: false, behind: 0 })
      void qc.invalidateQueries({ queryKey: STATUS_KEY })
      host.notify({ kind: 'info', message: data?.updated ? t('updatedToast') : t('upToDateToast') })
      if (data?.updated) setReloadNonce(n => n + 1)
    },
    onError: err => {
      host.notify({ kind: 'error', message: String(err?.message || err || 'Update failed') })
    }
  })
  const update = updateQuery.data

  const st = statusQuery.data
  const backendError = statusQuery.isError
  const isRemote = Boolean(remoteUrl)
  const activeUrl = isRemote ? remoteUrl : st?.running && st?.localUrl ? st.localUrl : ''
  const lanUrl = !isRemote ? st?.lanUrls?.[0] || '' : ''
  const iframeSrc = activeUrl ? buildGameUrl(activeUrl, isRemote ? '' : activeJoin, reloadNonce) : ''

  useEffect(() => {
    const onMessage = ev => {
      const msg = ev?.data
      if (!msg || typeof msg !== 'object' || msg.type !== 'hermes-party:room') return
      setRoomInfo({
        code: typeof msg.code === 'string' ? msg.code : '',
        inviteUrl: typeof msg.inviteUrl === 'string' ? msg.inviteUrl : '',
        isP2P: Boolean(msg.isP2P)
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (activeUrl && frameRef.current) {
      frameRef.current.focus?.()
    }
  }, [activeUrl, reloadNonce])

  const submitJoin = e => {
    e.preventDefault()
    const parsed = parseJoinTarget(joinInput)
    if (!parsed) {
      host.notify({ kind: 'error', message: t('invalidTarget') })
      return
    }
    haptic('tap')
    apiStorage?.set('lastInvite', String(joinInput).trim())
    setRoomInfo({ code: '', inviteUrl: '', isP2P: false })
    if (parsed.kind === 'url') {
      setActiveJoin('')
      setRemoteUrl(parsed.url)
      setReloadNonce(n => n + 1)
      return
    }
    setRemoteUrl('')
    setActiveJoin(parsed.code)
    setReloadNonce(n => n + 1)
    if (!st?.running && !backendError && !startMut.isPending) {
      startMut.mutate()
    }
  }

  const copyPayload = roomInfo.inviteUrl
    ? { text: roomInfo.inviteUrl, label: t('copyInvite', roomInfo.code || 'ROOM') }
    : roomInfo.isP2P && roomInfo.code
      ? { text: roomInfo.code, label: t('copyCode', roomInfo.code) }
      : lanUrl
        ? { text: lanUrl, label: t('copyLan') }
        : null

  const headerBar = jsxs('div', {
    className:
      'flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-(--ui-stroke-secondary) px-3 py-2 text-xs',
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx(StatusDot, { tone: activeUrl ? 'good' : 'muted' }),
          jsx('span', { className: 'font-medium text-foreground', children: t('title') }),
          jsx(Badge, {
            variant: activeUrl ? 'default' : 'muted',
            children: isRemote
              ? t('joinedBadge', hostLabelOf(remoteUrl))
              : st?.running
                ? t('hosting', st.port)
                : t('stopped')
          }),
          !isRemote && st?.running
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
          update?.updateAvailable
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                disabled: updateMut.isPending,
                onClick: () => {
                  haptic('tap')
                  updateMut.mutate()
                },
                children: updateMut.isPending ? t('updatingBtn') : t('updateBtn', update.behind || 1)
              })
            : null,
          activeUrl
            ? jsxs('form', {
                onSubmit: submitJoin,
                className: 'flex items-center gap-1',
                children: [
                  jsx(Input, {
                    value: joinInput,
                    onChange: e => setJoinInput(e.target.value),
                    placeholder: t('joinPlaceholder'),
                    className: 'h-7 w-56 font-mono text-xs'
                  }),
                  jsx(Button, {
                    type: 'submit',
                    size: 'sm',
                    variant: 'secondary',
                    disabled: !parseJoinTarget(joinInput),
                    children: t('joinBtn')
                  })
                ]
              })
            : null,
          copyPayload
            ? jsx(CopyButton, {
                text: copyPayload.text,
                label: copyPayload.label,
                showLabel: true,
                buttonSize: 'sm',
                buttonVariant: 'ghost'
              })
            : null,
          activeUrl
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
          activeUrl && apiOs
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                variant: 'ghost',
                onClick: () => {
                  haptic('tap')
                  void apiOs.openExternal(activeUrl)
                },
                children: t('browserBtn')
              })
            : null,
          isRemote
            ? jsx(Button, {
                type: 'button',
                size: 'sm',
                variant: 'outline',
                onClick: () => {
                  haptic('tap')
                  setRemoteUrl('')
                  setRoomInfo({ code: '', inviteUrl: '', isP2P: false })
                },
                children: t('leaveBtn')
              })
            : !backendError && st?.running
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

  const body = activeUrl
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
        className: 'flex min-h-0 flex-1 flex-col items-center justify-center gap-6 p-6',
        children: [
          jsx(EmptyState, {
            title: t('emptyTitle'),
            description: backendError ? t('backendHint') : t('emptyDesc'),
            className: 'min-h-0 max-w-lg'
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
          jsxs('div', {
            className: 'flex w-full max-w-md flex-col gap-2 border-t border-(--ui-stroke-secondary) pt-5',
            children: [
              jsx('div', { className: 'text-center text-xs font-medium text-foreground', children: t('joinSectionTitle') }),
              jsx('div', { className: 'text-center text-xs text-(--ui-text-tertiary)', children: t('joinSectionHint') }),
              jsxs('form', {
                onSubmit: submitJoin,
                className: 'mt-1 flex w-full items-center gap-2',
                children: [
                  jsx(Input, {
                    value: joinInput,
                    onChange: e => setJoinInput(e.target.value),
                    placeholder: t('joinPlaceholder'),
                    className: 'h-8 flex-1 font-mono text-xs'
                  }),
                  jsx(Button, {
                    type: 'submit',
                    size: 'sm',
                    variant: 'secondary',
                    disabled: !parseJoinTarget(joinInput),
                    children: t('joinBtn')
                  })
                ]
              })
            ]
          })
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
