/**
 * One rule for "overdue" everywhere (server counts, filters, board badges, reminders):
 * task due dates are calendar days, so a task is overdue once its due DAY has passed —
 * not from 00:01 on the day it is due. "Due today" is the current local day.
 * (The client badge in components/tasks/task-chrome.tsx applies the same rule.)
 */
export function dayBounds(now: Date = new Date()) {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfTomorrow = new Date(startOfToday.getTime() + 86_400_000)
  return { startOfToday, startOfTomorrow }
}
