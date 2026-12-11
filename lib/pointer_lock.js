'use strict'

// requestPointerLock() rejects with "The document is not focused" when the tab
// or devtools does not have focus, and newer browsers return a promise. Those
// rejections are harmless, but an unhandled rejection used to surface as a
// fatal connection error. Swallow them and skip the request when unfocused.

function isDocumentFocused () {
  return typeof document === 'undefined' ||
    typeof document.hasFocus !== 'function' ||
    document.hasFocus()
}

function requestPointerLock (element) {
  if (!element || typeof element.requestPointerLock !== 'function') return
  if (!isDocumentFocused()) return
  try {
    const result = element.requestPointerLock()
    if (result && typeof result.catch === 'function') result.catch(() => {})
  } catch (e) {}
}

module.exports = { requestPointerLock }
