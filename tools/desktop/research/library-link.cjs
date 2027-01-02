const fs = require('node:fs')
const path = require('node:path')
const { libraryUrl } = require('./library-url.cjs')

function registerLibraryLink({ ipcMain, trusted, state }) {
  const file = path.join(state, 'university-library.txt')
  ipcMain.handle('hypothesis:library-link', (event, action, input) => {
    if (!trusted(event)) throw Error('Unavailable')
    try {
      if (action === 'read') return libraryUrl(fs.readFileSync(file, 'utf8'))
      const page = new URL(event.senderFrame.url)
      if (!/\/settings\/?$/.test(page.pathname) || page.searchParams.get('view') !== 'research') throw Error()
      if (action === 'forget') {
        fs.rmSync(file, { force: true })
        return null
      }
      const url = libraryUrl(input)
      if (action === 'save' && url) {
        fs.writeFileSync(file, url, { mode: 0o600 })
        return url
      }
    } catch (error) {
      if (action === 'read' && error.code === 'ENOENT') return null
    }
    throw Error('Could not access the university library link.')
  })
}

module.exports = { registerLibraryLink }
