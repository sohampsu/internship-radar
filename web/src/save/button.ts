import source from './collect.js?raw'

/** The save button, as the address of a bookmark. It opens the copy of the app that made it. */
export function saveButton(app = location.origin + location.pathname): string {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s*\n\s*/g, '\n')
    .replace('__APP__', app)
    .trim()
  return `javascript:${encodeURIComponent(code).replaceAll("'", '%27')}`
}
