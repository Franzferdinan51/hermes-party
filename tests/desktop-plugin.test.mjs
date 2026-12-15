import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname

test('Hermes Desktop plugin manifest, imports and SDK contract', () => {
  const yaml = readFileSync(new URL('../plugin.yaml', import.meta.url), 'utf8')
  assert.match(yaml, /^name:\s*hermes-party$/m)
  assert.match(yaml, /hermes_party/)
  assert.match(yaml, /\bparty\b/)

  const dashManifest = JSON.parse(readFileSync(new URL('../dashboard/manifest.json', import.meta.url), 'utf8'))
  assert.equal(dashManifest.name, 'hermes-party')
  assert.equal(dashManifest.api, 'plugin_api.py')

  const src = readFileSync(new URL('../desktop/plugin.js', import.meta.url), 'utf8')
  const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1])
  assert.deepEqual(imports.sort(), ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'])
  assert.ok(!/<[A-Za-z]/.test(src), 'plain ESM without JSX syntax')
  assert.ok(src.includes('ROUTES_AREA') && src.includes('SIDEBAR_NAV_AREA') && src.includes('PALETTE_AREA'))
  assert.ok(src.includes('/hermes-party'))
  assert.ok(src.includes("jsx('iframe'"))
  assert.ok(src.includes("tone: 'good'") && src.includes('text: copyPayload.text') && !src.includes("variant: runningUrl ? 'default' : 'secondary'"))
  assert.ok(src.includes('parseJoinTarget') && src.includes('hermes-party:room'))
})

test('Python host manager, FastAPI router, and /party command start and stop a live server', () => {
  const py = `
import json, sys, socket
sys.path.insert(0, ${JSON.stringify(ROOT)})
import party_host
import dashboard.plugin_api as api
import __init__ as plugin_entry

with socket.socket() as s:
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]

st0 = api.api_status(port)
assert st0['running'] is False and st0['nodeFound'] is True and st0['serverPresent'] is True

tools = {}
cmds = {}
class DummyCtx:
    def register_tool(self, name, toolset, schema, handler): tools[name] = handler
    def register_command(self, name, handler, description): cmds[name] = handler
plugin_entry.register(DummyCtx())
assert 'hermes_party' in tools and 'party' in cmds

try:
    st1 = api.api_start({'port': port})
    assert st1['ok'] is True and st1['running'] is True and st1['managed'] is True
    assert st1['port'] == port and st1['localUrl'] == f'http://127.0.0.1:{port}'
    out = cmds['party'](f'status {port}')
    assert f'http://127.0.0.1:{port}' in out
    tool_res = json.loads(tools['hermes_party']({'action': 'status', 'port': port}))
    assert tool_res['running'] is True and tool_res['port'] == port
finally:
    st2 = api.api_stop()

assert st2['running'] is False
print('OK', port)
`
  const out = execFileSync('python3', ['-c', py], {encoding: 'utf8', timeout: 20000})
  assert.match(out, /^OK \d+/m)
})
