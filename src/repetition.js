const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const reviewDays = [1, 3, 7, 14, 30, 60, 120, 240, 365]
export const freshProgress = () => ({ seen: {}, cards: {}, session: null })

function scheduled(phase, step, interval, now) {
  return { phase, step, interval, due: now + interval }
}

export const newCard = now => scheduled('learning', 0, MINUTE, now)

function reviewStep(interval) {
  return Math.max(0, reviewDays.findLastIndex(days => days * DAY <= interval))
}

export function migrateCards(state) {
  if (state.scheduleVersion === 2) return
  for (const [id, old] of Object.entries(state.cards)) {
    state.seen[id] = true
    if (old.phase) continue
    const phase = old.streak ? 'review' : 'relearning'
    state.cards[id] = { phase, step: phase === 'review' ? reviewStep(old.interval) : 0,
      interval: old.interval, due: old.due }
  }
  for (const id of Object.keys(state.seen)) {
    state.cards[id] ??= { ...newCard(0), due: 0 }
  }
  state.scheduleVersion = 2
}

export function recordReview(card, rating, now) {
  if (!['again', 'hard', 'good', 'easy'].includes(rating)) throw new Error('Unknown rating')
  const { phase, step } = card ?? newCard(now)
  if (phase === 'learning') {
    if (rating === 'again') return newCard(now)
    if (rating === 'hard') return scheduled(phase, step, (step === 0 ? 6 : 10) * MINUTE, now)
    if (rating === 'easy') return scheduled('review', 1, 4 * DAY, now)
    if (step === 0) return scheduled(phase, 1, 10 * MINUTE, now)
    return scheduled('review', 0, DAY, now)
  }
  if (phase === 'relearning') {
    if (rating === 'again' || rating === 'hard') {
      return scheduled(phase, 0, (rating === 'again' ? 10 : 15) * MINUTE, now)
    }
    return scheduled('review', 0, (rating === 'easy' ? 2 : 1) * DAY, now)
  }
  if (rating === 'again') return scheduled('relearning', 0, 10 * MINUTE, now)
  if (rating === 'hard') {
    const interval = Math.round(card.interval * 1.2)
    return scheduled(phase, reviewStep(interval), interval, now)
  }
  const next = Math.min(reviewDays.length - 1, step + (rating === 'easy' ? 2 : 1))
  return scheduled(phase, next, reviewDays[next] * DAY, now)
}

export function examPool(days, progress, now) {
  const eligible = days.flatMap(day => day.lines).filter(line => progress.seen[line.id])
  const due = eligible.filter(line => progress.cards[line.id].due <= now)
  const nextDue = eligible.reduce((min, line) => Math.min(min, progress.cards[line.id].due), Infinity)
  return { due, nextDue }
}

export function makeExam(pool, random = Math.random) {
  if (!pool.due.length) return null
  const lines = [...pool.due]
  for (let i = lines.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[lines[i], lines[j]] = [lines[j], lines[i]]
  }
  return { token: crypto.randomUUID(), index: 0, finished: false, answers: [], ratings: [], answeredAt: [],
    questions: lines.map(({id}) => ({id}))
  }
}
