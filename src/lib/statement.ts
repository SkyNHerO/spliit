import { SplitMode } from '@/generated/prisma/browser'
import { getExpenseShares } from '@/lib/shares'
import { dateOnlyToLocalDate } from '@/lib/utils'

/**
 * The minimal shape of an expense needed to build a participant statement.
 * `amount`, `share` and `net` are always expressed in minor units (cents).
 */
export type StatementExpense = {
  id: string
  expenseDate: Date
  title: string
  amount: number
  paidById: string
  isReimbursement: boolean
  splitMode: SplitMode
  paidFor: { participantId: string; shares: number }[]
  documents: { url: string }[]
}

export type StatementLine = {
  id: string
  /** Calendar day of the expense as `YYYY-MM-DD`. */
  date: string
  title: string
  /** Full expense amount, in minor units. */
  amount: number
  /** What this participant owes for the expense, in minor units. */
  share: number
  /** Public URLs of the attached receipts. */
  documents: string[]
}

export type ParticipantStatement = {
  /**
   * Positive when the participant owes money, negative when money is owed to
   * them, zero when they are settled. Computed exactly like the balances tab:
   * shares minus what they paid, including reimbursements.
   */
  net: number
  /** Non-reimbursement expenses the participant took part in, oldest first. */
  lines: StatementLine[]
}

/** What the server action returns to the statement dialog. */
export type ParticipantStatementResponse = ParticipantStatement & {
  groupName: string
  participantName: string
}

function toDateKey(date: Date): string {
  const local = dateOnlyToLocalDate(date)
  const year = local.getFullYear()
  const month = String(local.getMonth() + 1).padStart(2, '0')
  const day = String(local.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Builds the human-facing statement for one participant: their net balance and
 * the expenses that make it up, with the receipt photos attached to each one.
 */
export function buildParticipantStatement(
  participantId: string,
  expenses: StatementExpense[],
): ParticipantStatement {
  let net = 0
  let payments = 0
  const charges: { expense: StatementExpense; share: number }[] = []

  for (const expense of expenses) {
    const share = getExpenseShares(expense).get(participantId) ?? 0
    const paid = expense.paidById === participantId ? expense.amount : 0
    net += share - paid
    payments += paid

    if (!expense.isReimbursement && share > 0) {
      charges.push({ expense, share })
    }
  }

  // Payments settle the oldest charges first, the way a running account would.
  charges.sort(
    (a, b) =>
      a.expense.expenseDate.getTime() - b.expense.expenseDate.getTime() ||
      a.expense.id.localeCompare(b.expense.id),
  )

  const lines: StatementLine[] = []
  let credit = payments
  for (const { expense, share } of charges) {
    const applied = Math.min(Math.max(credit, 0), share)
    credit -= applied
    const remaining = share - applied
    if (remaining <= 0) continue

    lines.push({
      id: expense.id,
      date: toDateKey(expense.expenseDate),
      title: expense.title,
      amount: expense.amount,
      share: remaining,
      documents: expense.documents.map((document) => document.url),
    })
  }

  return { net, lines }
}
