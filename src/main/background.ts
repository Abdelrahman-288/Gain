import { app, Menu, nativeImage, Notification, Tray } from 'electron'
import type { Reminder } from '../core/reminders'
import type { Reminders } from '../shared/progress'
import icon from '../../build/icon.png?asset'

let tray: Tray | null = null
// Kept, or Windows forgets the click once the object is cleaned up.
const showing = new Set<Notification>()

export const wantsBackground = (r: Reminders) => r.session || r.checkin || r.scan

/** With reminders on, Gain stays in the tray after its window is closed. */
export function updateTray(r: Reminders, open: () => void): void {
  if (!wantsBackground(r)) {
    tray?.destroy()
    tray = null
  } else if (!tray) {
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }))
    tray.setToolTip('Gain')
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Gain', click: open }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]))
    tray.on('click', open)
  }
}

/** Only for the installed app: a test or sample run must not add itself to Windows' start-up list. */
export function updateLogin(r: Reminders): void {
  if (!app.isPackaged || app.commandLine.hasSwitch('user-data-dir') || app.commandLine.hasSwitch('sample')) return
  // The uninstaller (build/installer.nsh) removes the entry by this name.
  app.setLoginItemSettings({ name: 'Gain', openAtLogin: r.startWithWindows && wantsBackground(r), args: ['--hidden'] })
}

export function notify({ title, body }: Pick<Reminder, 'title' | 'body'>, onClick: () => void): void {
  const n = new Notification({ title, body, icon: nativeImage.createFromPath(icon) })
  showing.add(n)
  n.on('click', onClick)
  n.on('close', () => showing.delete(n))
  n.show()
}
