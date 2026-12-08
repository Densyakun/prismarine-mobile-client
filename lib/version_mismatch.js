'use strict'

// Vanilla servers reject clients whose protocol version does not match and
// send a disconnect message such as "Incompatible client! Please use 1.21.8".
// The message can be a plain string, an old-style JSON string, or a modern
// chat component ({ translate, with }). These helpers turn any of those (and
// the errors raised by minecraft-protocol) into a player-readable message that
// tells them which version to pick.

const VERSION_TRANSLATIONS = /^multiplayer\.disconnect\.(?:incompatible|outdated_(?:client|server))$/
const VERSION_PATTERN = '([0-9][0-9A-Za-z._+\\-]*)'

function componentText (value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(componentText).join('')
  if (typeof value !== 'object') return String(value)

  let out = ''
  if (typeof value.text === 'string') out += value.text
  if (typeof value.translate === 'string') out += value.translate
  if (Array.isArray(value.with)) out += ' ' + value.with.map(componentText).join(' ')
  if (Array.isArray(value.extra)) out += value.extra.map(componentText).join('')
  return out
}

function versionFromComponent (value) {
  if (!value || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    for (const part of value) {
      const found = versionFromComponent(part)
      if (found) return found
    }
    return null
  }

  if (typeof value.translate === 'string' && VERSION_TRANSLATIONS.test(value.translate)) {
    const required = componentText(Array.isArray(value.with) ? value.with[0] : value.with).trim()
    if (required) return required
  }

  for (const key of ['extra', 'with']) {
    const found = versionFromComponent(value[key])
    if (found) return found
  }
  return null
}

function versionFromText (text) {
  const patterns = [
    new RegExp(`server is version\\s+${VERSION_PATTERN}`, 'i'),
    new RegExp(`server version[:\\s]+${VERSION_PATTERN}`, 'i'),
    new RegExp(`(?:please use|still on)\\s+${VERSION_PATTERN}`, 'i'),
    new RegExp(`(?:incompatible|outdated).*?version\\s+${VERSION_PATTERN}`, 'i')
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) return match[1]
  }
  return null
}

function looksLikeVersionMismatch (text) {
  return /incompatible client|outdated (?:client|server)|differentVersionError|server is version|please specify the correct version|unsupported protocol version|version .*mismatch/i.test(text)
}

function parseVersionMismatch (input) {
  let text = ''
  let requiredVersion = null

  if (input instanceof Error) {
    text = input.message || String(input)
  } else if (typeof input === 'string') {
    text = input
  } else if (input && typeof input === 'object') {
    requiredVersion = versionFromComponent(input)
    text = componentText(input)
    if (!text.trim()) {
      try {
        text = JSON.stringify(input)
      } catch (e) {
        text = String(input)
      }
    }
  } else if (input !== null && input !== undefined) {
    text = String(input)
  }

  if (!requiredVersion && /^\s*[{[]/.test(text)) {
    try {
      const parsed = JSON.parse(text)
      requiredVersion = versionFromComponent(parsed)
      const parsedText = componentText(parsed)
      if (parsedText.trim()) text = parsedText
    } catch (e) {}
  }

  if (!requiredVersion) requiredVersion = versionFromText(text)
  if (!requiredVersion && !looksLikeVersionMismatch(text)) return null

  return {
    text,
    requiredVersion: requiredVersion || null
  }
}

function formatVersionMismatch (info, selectedVersion) {
  const selected = selectedVersion && selectedVersion !== 'auto'
    ? selectedVersion
    : 'automatic'
  const message = info && info.requiredVersion
    ? `This server needs Minecraft ${info.requiredVersion}, but this client connected as ${selected}.`
    : `This server rejected the connection because the Minecraft version does not match (this client connected as ${selected}).`
  return `${message} Change "Game Version" on the Join a Server screen to the version the server uses, then connect again.`
}

module.exports = {
  componentText,
  parseVersionMismatch,
  formatVersionMismatch
}
