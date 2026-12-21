import test from 'node:test'
import assert from 'node:assert/strict'
import {NetClient} from '../src/net/client.mjs'
import {
  IuiuGuestSocket,
  IuiuHostSocket,
  computePartyScore,
  isIuiuAvailable,
  resetIuiuForTests,
} from '../src/net/iuiu.mjs'

/** Minimal in-memory mock of iuiu's stateful edge room bus for deterministic multi-client testing. */
function makeMockIuiuBus() {
  const rooms = new Map()
  let seq = 0

  function makeRoomHandle(roomRec, playerId, displayName) {
    const eventListeners = new Map()
    const playersListeners = new Set()
    const stateListeners = new Set()
    const hostListeners = new Set()
    const statusListeners = new Set()
    let connected = true

    const handle = {
      roomCode: roomRec.code,
      myPlayerId: playerId,
      get hostPlayerId() { return roomRec.hostPlayerId },
      get state() { return roomRec.state },
      get players() { return [...roomRec.players.values()] },
      get connected() { return connected },
      setRoomState(patch) {
        Object.assign(roomRec.state, patch)
        for (const peer of roomRec.handles.values()) {
          for (const cb of peer._stateListeners) cb(roomRec.state, patch)
        }
      },
      emit(event, payload, targetPlayerId) {
        for (const [pid, peer] of roomRec.handles.entries()) {
          if (pid === playerId) continue
          if (targetPlayerId && pid !== targetPlayerId) continue
          queueMicrotask(() => {
            for (const cb of peer._eventListeners.get(event) ?? []) cb(payload, playerId)
          })
        }
      },
      on(event, cb) {
        if (!eventListeners.has(event)) eventListeners.set(event, new Set())
        eventListeners.get(event).add(cb)
        return () => eventListeners.get(event)?.delete(cb)
      },
      onPlayersChange(cb) {
        playersListeners.add(cb); cb(handle.players)
        return () => playersListeners.delete(cb)
      },
      onStateChange(cb) {
        stateListeners.add(cb); cb(roomRec.state, roomRec.state)
        return () => stateListeners.delete(cb)
      },
      onHostChange(cb) {
        hostListeners.add(cb); cb(roomRec.hostPlayerId, roomRec.hostPlayerId === playerId)
        return () => hostListeners.delete(cb)
      },
      onStatusChange(cb) {
        statusListeners.add(cb)
        return () => statusListeners.delete(cb)
      },
      leave() {
        if (!connected) return
        connected = false
        roomRec.handles.delete(playerId)
        roomRec.players.delete(playerId)
        if (roomRec.hostPlayerId === playerId) {
          roomRec.hostPlayerId = roomRec.players.keys().next().value ?? null
        }
        const list = [...roomRec.players.values()]
        for (const peer of roomRec.handles.values()) {
          for (const cb of peer._playersListeners) cb(list)
          for (const cb of peer._hostListeners) cb(roomRec.hostPlayerId, roomRec.hostPlayerId === peer.myPlayerId)
        }
      },
      _eventListeners: eventListeners,
      _playersListeners: playersListeners,
      _stateListeners: stateListeners,
      _hostListeners: hostListeners,
    }

    roomRec.players.set(playerId, {playerId, displayName, connected: true})
    roomRec.handles.set(playerId, handle)
    if (!roomRec.hostPlayerId) roomRec.hostPlayerId = playerId
    const list = [...roomRec.players.values()]
    for (const peer of roomRec.handles.values()) {
      for (const cb of peer._playersListeners) cb(list)
    }
    return handle
  }

  function makeClient(displayName = 'Player') {
    const playerId = `ply_${++seq}`
    return {
      auth: {
        ensureSession: async () => ({token: `tok_${playerId}`, player: {id: playerId, displayName}}),
        getCachedPlayer: () => ({id: playerId, displayName}),
        updateProfile: async () => ({id: playerId, displayName}),
      },
      analytics: {startSession() {}, track() {}},
      rooms: {
        create: async ({roomCode} = {}) => {
          const code = String(roomCode || `R${1000 + seq}`).toUpperCase()
          const rec = {code, hostPlayerId: null, state: {}, players: new Map(), handles: new Map()}
          rooms.set(code, rec)
          return makeRoomHandle(rec, playerId, displayName)
        },
        join: async code => {
          const upper = String(code).toUpperCase()
          let rec = rooms.get(upper)
          if (!rec) {
            rec = {code: upper, hostPlayerId: null, state: {}, players: new Map(), handles: new Map()}
            rooms.set(upper, rec)
          }
          return makeRoomHandle(rec, playerId, displayName)
        },
      },
    }
  }

  return {makeClient}
}

test('isIuiuAvailable is false by default in local / Node runtime', () => {
  resetIuiuForTests()
  assert.equal(isIuiuAvailable(), false)
})

test('IuiuHostSocket and IuiuGuestSocket sync lobby, ready, rules, and disconnect', async () => {
  const bus = makeMockIuiuBus()
  const hostClient = bus.makeClient('HostOne')
  const guestClient = bus.makeClient('GuestTwo')

  const host = new NetClient(null, {socketFactory: () => new IuiuHostSocket({client: hostClient, nickname: 'HostOne', code: 'PARTY'})})
  const created = await host.createRoom('HostOne')
  assert.equal(created.code, 'PARTY')
  assert.equal(host.seat, 0)

  const guest = new NetClient(null, {socketFactory: () => new IuiuGuestSocket('PARTY', {client: guestClient, nickname: 'GuestTwo', hostWaitMs: 300})})
  const joined = await guest.joinRoom('PARTY', 'GuestTwo')
  assert.equal(joined.code, 'PARTY')
  assert.equal(guest.seat, 1)
  assert.equal(joined.seats[0].nickname, 'HostOne')
  assert.equal(joined.seats[1].nickname, 'GuestTwo')

  // Guest toggles ready and host sees the update.
  const hostSawReady = new Promise(resolve => {
    const off = host.on('room_state', ({room}) => {
      if (room.seats[1]?.ready) { off(); resolve(room) }
    })
  })
  guest.toggleReady()
  const updated = await hostSawReady
  assert.equal(updated.seats[1].ready, true)

  // Guest disconnects -> host RoomManager frees seat cleanly.
  const hostSawLeave = new Promise(resolve => {
    const off = host.on('room_state', ({room}) => {
      if (!room.seats[1]?.connected) { off(); resolve(room) }
    })
  })
  guest.close()
  const afterLeave = await hostSawLeave
  assert.equal(afterLeave.seats[1].connected, false)
  host.close()
})

test('IuiuGuestSocket reports ROOM_NOT_FOUND when joining an unhosted room code', async () => {
  const bus = makeMockIuiuBus()
  const guestClient = bus.makeClient('LostGuest')
  const guest = new NetClient(null, {socketFactory: () => new IuiuGuestSocket('NOPE1', {client: guestClient, nickname: 'LostGuest', hostWaitMs: 80})})
  await assert.rejects(() => guest.joinRoom('NOPE1', 'LostGuest'), err => err.code === 'ROOM_NOT_FOUND')
})

test('computePartyScore awards higher scores for stars, coins, minigames, and rank', () => {
  const champ = computePartyScore({stars: 3, coins: 42, rank: 1, minigamesWon: 4})
  const runner = computePartyScore({stars: 2, coins: 30, rank: 2, minigamesWon: 2})
  assert.ok(champ > runner)
  assert.equal(champ, 3 * 1000 + 42 * 10 + 4 * 150 + 500)
})
