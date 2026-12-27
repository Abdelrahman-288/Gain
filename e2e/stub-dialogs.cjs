// Native windows can't be clicked by the tests, so answers come from GAIN_TEST_DIALOGS.
const { dialog, Notification } = require('electron')
const answers = JSON.parse(process.env.GAIN_TEST_DIALOGS || '{}')
dialog.showOpenDialog = async (options) => {
  const picked = options.properties.includes('openFile') ? answers.file : answers.folder
  return { canceled: !picked, filePaths: picked ? [picked] : [] }
}
dialog.showSaveDialog = async () => ({ canceled: !answers.save, filePath: answers.save ?? '' })
dialog.showMessageBox = async (options) => ({ response: options.buttons.indexOf(answers.button) })
dialog.showErrorBox = (title, content) => console.error(title, content)

// Reminders are recorded instead of shown.
globalThis.shown = []
Notification.prototype.show = function () { globalThis.shown.push(this) }
if (answers.now) {
  const shift = new Date(answers.now).getTime() - Date.now()
  const Real = Date
  globalThis.Date = class extends Real {
    constructor(...args) { args.length ? super(...args) : super(Real.now() + shift) }
    static now() { return Real.now() + shift }
  }
}
