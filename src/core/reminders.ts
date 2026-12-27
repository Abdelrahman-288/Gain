import type { Checkin, Reminders } from '../shared/progress'
import type { Training } from '../shared/training'
import { weekday } from './dates'
import { checkinWeek, nextScan } from './checkin'
import { blockOn } from './plan'
import { plannedDay } from './views'

export type Reminder = { kind: 'session' | 'checkin' | 'scan'; title: string; body: string }

/** Reminders to show now. `shown` holds the day each kind was last shown, so nothing comes twice a day. */
export function dueReminders(o: { settings: Reminders; training: Pick<Training, 'blocks' | 'sessions'>; checkins: Checkin[]; scans: { date: string }[]; today: string; time: string; shown: Partial<Record<Reminder['kind'], string>> }): Reminder[] {
  const { settings, training, today, time, shown } = o
  const out: Reminder[] = []
  const block = blockOn(training.blocks, today)
  const day = plannedDay(block, today)
  if (settings.session && time >= settings.sessionTime && shown.session !== today && block && day !== null && !training.sessions.some((s) => s.date === today)) {
    out.push({ kind: 'session', title: `Did you train ${block.days[day]!.name}?`, body: 'Log it now and get your next targets. It takes a couple of minutes.' })
  }
  if (settings.checkin && time >= settings.checkinTime && shown.checkin !== today && weekday(today) === 6 && !o.checkins.some((c) => c.week === checkinWeek(today))) {
    out.push({ kind: 'checkin', title: 'Time for your weekly check-in', body: 'Weight, photos, and next week. About 5 minutes.' })
  }
  const due = nextScan(o.scans)
  // Once per scan that is due, not every day after it.
  if (settings.scan && time >= settings.checkinTime && due !== null && today >= due && (shown.scan ?? '') < due) {
    out.push({ kind: 'scan', title: 'Time for your next body scan', body: 'Best tomorrow morning, before eating. Click to see how.' })
  }
  return out
}
