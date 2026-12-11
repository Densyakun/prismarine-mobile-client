'use strict'

// Diagnostic logging for blocks the bundled prismarine-viewer cannot render.
//
// The viewer picks its block state/model data from the version selected on the
// Join a Server screen. If a server sends a block that the selected version's
// data does not contain (for example a newer block), the viewer silently falls
// back to the missing-texture model or draws nothing. This module inspects
// loaded chunks and block updates on the main thread and reports the block names
// once, so the cause is visible in the browser console.
//
// Open DevTools and check `window.__blockRenderIssues` for the collected list.

const { getVersion } = require('prismarine-viewer/viewer/lib/version')

const BLOCK_STATE_FALLBACK = 'missing_texture'

function stateIdsFromSection (section) {
  if (!section) return []
  const data = section.data
  if (!data) return []
  if (Array.isArray(section.palette)) return section.palette
  if (Array.isArray(data.palette)) return data.palette
  if (typeof data.value === 'number') return [data.value]
  if (typeof data.get !== 'function') return []

  const ids = new Set()
  for (let i = 0; i < 4096; i++) ids.add(data.get(i))
  return [...ids]
}

function parseProperties (properties) {
  if (typeof properties === 'object') return properties
  const json = {}
  for (const prop of properties.split(',')) {
    const [key, value] = prop.split('=')
    json[key] = value
  }
  return json
}

// Mirrors prismarine-viewer's models.js matchProperties.
function matchProperties (blockProps, properties) {
  if (!properties) return true
  properties = parseProperties(properties)
  if (properties.OR) return properties.OR.some((or) => matchProperties(blockProps, or))
  for (const prop in blockProps) {
    if (typeof properties[prop] === 'string' &&
      !properties[prop].split('|').some((value) => value === blockProps[prop] + '')) {
      return false
    }
  }
  return true
}

// Mirrors prismarine-viewer's getModelVariants variant selection.
function selectVariants (state, blockProps) {
  if (state.variants) {
    for (const [properties, variant] of Object.entries(state.variants)) {
      if (!matchProperties(blockProps, properties)) continue
      return Array.isArray(variant) ? [variant[0]] : [variant]
    }
  }
  if (state.multipart) {
    const variants = []
    for (const part of state.multipart) {
      if (!matchProperties(blockProps, part.when)) continue
      if (Array.isArray(part.apply)) variants.push(...part.apply)
      else variants.push(part.apply)
    }
    return variants
  }
  return []
}

function attachBlockRenderLog ({ bot, registry, version }) {
  const statesVersion = getVersion(version) || version
  const issues = []
  const reported = new Set()
  const pendingColumns = []
  const blockCache = new Map()
  const Block = registry ? require('prismarine-block')(registry) : null
  let states = null
  window.__blockRenderIssues = issues

  const blockFromStateId = (stateId) => {
    if (!Block) return null
    if (!blockCache.has(stateId)) blockCache.set(stateId, Block.fromStateId(stateId, 0))
    return blockCache.get(stateId)
  }

  const report = (reason, name, stateId, position) => {
    const key = `${reason}:${name}:${stateId ?? ''}`
    if (reported.has(key)) return
    reported.add(key)
    const issue = {
      reason,
      block: name,
      stateId,
      position: position ? { x: position.x, y: position.y, z: position.z } : null,
      version: statesVersion
    }
    issues.push(issue)
    console.warn(
      `[block-render] ${reason}: ${name ?? '(unknown)'}` +
      `${stateId !== undefined && stateId !== null ? ` (state ${stateId})` : ''}` +
      `${issue.position ? ` at ${issue.position.x}, ${issue.position.y}, ${issue.position.z}` : ''}. ` +
      'Open window.__blockRenderIssues for the collected list.'
    )
  }

  const checkBlock = (block, position) => {
    if (!states || !block) return
    const name = block.name
    if (!name || name.includes('air')) return
    const state = states[name]
    if (!state) {
      report('unsupported block state', name, block.stateId, position)
      return
    }
    if (name === BLOCK_STATE_FALLBACK) return
    const blockProps = typeof block.getProperties === 'function' ? block.getProperties() : {}
    const variants = selectVariants(state, blockProps)
    if (!variants.length) {
      report('no matching block state variant', name, block.stateId, position)
    } else if (!variants.some((variant) => variant && variant.model)) {
      report('block has no renderable model', name, block.stateId, position)
    }
  }

  const inspectColumn = (column, chunkX, chunkZ) => {
    if (!column || !Array.isArray(column.sections)) return
    const minY = typeof column.minY === 'number' ? column.minY : 0
    for (let i = 0; i < column.sections.length; i++) {
      const section = column.sections[i]
      if (!section) continue
      const stateIds = stateIdsFromSection(section)
      if (!stateIds.length) continue
      const y = minY + i * 16
      for (const stateId of stateIds) {
        const known = registry && registry.blocksByStateId
          ? registry.blocksByStateId[stateId]
          : null
        const block = known ? blockFromStateId(stateId) : null
        if (!block) {
          report('unknown block state id', null, stateId, { x: chunkX, y, z: chunkZ })
          continue
        }
        checkBlock(block, { x: chunkX, y, z: chunkZ })
      }
    }
  }

  const inspectAllLoadedColumns = () => {
    if (!bot.world || typeof bot.world.getColumns !== 'function') return
    for (const { chunkX, chunkZ, column } of bot.world.getColumns()) {
      inspectColumn(column, Number(chunkX) * 16, Number(chunkZ) * 16)
    }
  }

  const flushPendingColumns = () => {
    while (pendingColumns.length) {
      const { chunkX, chunkZ, column } = pendingColumns.shift()
      inspectColumn(column, chunkX, chunkZ)
    }
  }

  fetch(`blocksStates/${statesVersion}.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    })
    .then((json) => {
      states = json
      flushPendingColumns()
      inspectAllLoadedColumns()
      console.log(`[block-render] inspecting blocks with ${statesVersion} data (${Object.keys(states).length} block states)`)
    })
    .catch((err) => {
      console.warn(`[block-render] could not load blocksStates/${statesVersion}.json:`, err)
    })

  if (bot.world && typeof bot.world.on === 'function') {
    bot.world.on('chunkColumnLoad', (pos) => {
      const chunkX = Math.floor(pos.x / 16) * 16
      const chunkZ = Math.floor(pos.z / 16) * 16
      const column = bot.world.getColumn(pos.x >> 4, pos.z >> 4)
      if (!column) return
      if (!states) pendingColumns.push({ chunkX, chunkZ, column })
      else inspectColumn(column, chunkX, chunkZ)
    })
  }

  bot.on('blockUpdate', (oldBlock, newBlock) => {
    if (newBlock) checkBlock(newBlock, newBlock.position)
  })
}

module.exports = { attachBlockRenderLog }
