/* eslint-env mocha */

const assert = require('assert')
const { parseVersionMismatch, formatVersionMismatch } = require('../lib/version_mismatch')

describe('version mismatch', () => {
  it('reads the required version from a chat component', () => {
    const result = parseVersionMismatch({
      translate: 'multiplayer.disconnect.incompatible',
      with: [{ text: '1.21.8' }]
    })
    assert.strictEqual(result.requiredVersion, '1.21.8')
  })

  it('reads the required version from a JSON string', () => {
    const result = parseVersionMismatch(JSON.stringify({
      translate: 'multiplayer.disconnect.outdated_client',
      with: ['1.20.6']
    }))
    assert.strictEqual(result.requiredVersion, '1.20.6')
  })

  it('reads the required version from plain kick text', () => {
    assert.strictEqual(parseVersionMismatch('Outdated client! Please use 1.20.4').requiredVersion, '1.20.4')
    assert.strictEqual(parseVersionMismatch('Outdated server! I\'m still on 1.19.4').requiredVersion, '1.19.4')
  })

  it('reads the version from minecraft-protocol errors', () => {
    const error = new Error('This server is version 1.21.4, you are using version 1.20.1, please specify the correct version in the options.')
    assert.strictEqual(parseVersionMismatch(error).requiredVersion, '1.21.4')
  })

  it('still recognizes a mismatch without a parsed version', () => {
    const result = parseVersionMismatch('This server is version [object Object], you are using version 1.20.1')
    assert.ok(result)
    assert.strictEqual(result.requiredVersion, null)
  })

  it('ignores unrelated disconnect reasons', () => {
    assert.strictEqual(parseVersionMismatch('socketClosed'), null)
    assert.strictEqual(parseVersionMismatch('disconnect.quitting'), null)
  })

  it('formats a player-readable message', () => {
    const message = formatVersionMismatch({ requiredVersion: '1.21.8' }, '1.20.1')
    assert.ok(message.includes('1.21.8'))
    assert.ok(message.includes('1.20.1'))
    assert.ok(message.includes('Game Version'))
  })
})
