import assert from 'node:assert/strict'
import test from 'node:test'
import { nextHalfHour, validateSettings, validateWorkspace } from '../src/core/domain.ts'
import { DEFAULT_SPACE_NAME, normalizeSpaceName, SPACE_NAME_LIMIT } from '../src/core/spaceName.ts'
import { prepareWorkspaceChange } from '../src/core/workspaceChange.ts'
import { deploymentScope } from '../src/platform/deployment.ts'

const pages = 'https://example.github.io'
const original = '/NaKontroli-Beta-rel/'
const oldScope = { database: 'na-kontroli-beta', channel: 'na-kontroli-beta-sync' }

test('the beta Pages deployment and a local preview at root retain the original database and channel', () => {
  assert.deepEqual(deploymentScope(pages + original), oldScope)
  assert.deepEqual(deploymentScope(pages + original + 'index.html?refresh#new'), oldScope)
  assert.deepEqual(deploymentScope('http://127.0.0.1:4173/'), oldScope)
})

test('new deployments do not adopt old storage, even at the Pages root', () => {
  const paths = [original, '/', '/test/', '/test/nested/', '/other/']
  const scopes = paths.map(path => deploymentScope(pages + path))
  for (const key of ['database', 'channel']) {
    assert.equal(new Set(scopes.map(scope => scope[key])).size, paths.length)
  }
  assert.deepEqual(deploymentScope(pages + '/test'), deploymentScope(pages + '/test/'))
  assert.deepEqual(deploymentScope(pages + '/test/?x=1'), deploymentScope(pages + '/test/index.html'))
  assert.notDeepEqual(deploymentScope('http://localhost:4173/test/'), oldScope)
})

test('an optional title is normalized, bounded, and defaults to the personal space label', () => {
  for (const raw of [null, {}, '', '   ', '\u200b\u202e']) assert.equal(normalizeSpaceName(raw), DEFAULT_SPACE_NAME)
  assert.equal(normalizeSpaceName('   Shuvi\t   Tests  '), 'Shuvi Tests')
  assert.equal(normalizeSpaceName('x'.repeat(SPACE_NAME_LIMIT + 1)), 'x'.repeat(SPACE_NAME_LIMIT))
  assert.equal(normalizeSpaceName('x'.repeat(SPACE_NAME_LIMIT - 1) + '🚀'), 'x'.repeat(SPACE_NAME_LIMIT - 1))
  assert.equal(validateSettings({ spaceName: '  Сховище  ' }).spaceName, 'Сховище')
})

test('renaming a legacy workspace retains preferences and refuses to overwrite a concurrent rename', () => {
  const old = { revision: 3, workspace: validateWorkspace({ settings: { alertsEnabled: false, hideOnReturn: true } }) }
  const rename = prepareWorkspaceChange(old, { settings: { ...old.workspace.settings, spaceName: 'Перша' } })
  const saved = rename(old)
  assert.deepEqual(saved.settings, { spaceName: 'Перша', alertsEnabled: false, hideOnReturn: true })
  const latest = { revision: 4, workspace: saved }
  assert.throws(() => rename(latest), { code: 'CONFLICT' })
  const toggle = prepareWorkspaceChange(latest, { settings: { ...saved.settings, hideOnReturn: false } })
  assert.equal(toggle(latest).settings.spaceName, 'Перша')
})

test('the time shortcut advances to the next :00 or :30, including at midnight', () => {
  const day = '2026-12-31'
  assert.deepEqual(nextHalfHour(day, '12:27'), { date: day, time: '12:30' })
  assert.deepEqual(nextHalfHour(day, '12:30'), { date: day, time: '13:00' })
  assert.deepEqual(nextHalfHour(day, '13:00'), { date: day, time: '13:30' })
  assert.deepEqual(nextHalfHour(day, '23:57'), { date: '2027-01-01', time: '00:00' })
})
