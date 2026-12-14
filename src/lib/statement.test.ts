import { buildParticipantStatement, StatementExpense } from './statement'

const baseExpense = (
  overrides: Partial<StatementExpense> = {},
): StatementExpense => ({
  id: 'expense-1',
  expenseDate: new Date('2026-12-13T00:00:00.000Z'),
  title: 'Menú',
  amount: 4400,
  paidById: 'chris',
  isReimbursement: false,
  splitMode: 'BY_AMOUNT',
  paidFor: [
    { participantId: 'chris', shares: 1300 },
    { participantId: 'braulio', shares: 1300 },
    { participantId: 'giovanni', shares: 500 },
    { participantId: 'guido', shares: 1300 },
  ],
  documents: [],
  ...overrides,
})

const menuForEveryone = () =>
  baseExpense({
    id: 'expense-2',
    amount: 6500,
    splitMode: 'EVENLY',
    paidFor: [
      { participantId: 'chris', shares: 1 },
      { participantId: 'brigitte', shares: 1 },
      { participantId: 'braulio', shares: 1 },
      { participantId: 'giovanni', shares: 1 },
      { participantId: 'guido', shares: 1 },
    ],
  })

describe('buildParticipantStatement', () => {
  it('sums the participant shares across expenses', () => {
    const statement = buildParticipantStatement('giovanni', [
      baseExpense(),
      menuForEveryone(),
    ])

    expect(statement.net).toBe(500 + 1300)
    expect(statement.lines).toHaveLength(2)
  })

  it('returns a negative net for the participant who paid', () => {
    const statement = buildParticipantStatement('chris', [
      baseExpense(),
      menuForEveryone(),
    ])

    expect(statement.net).toBe(2600 - 4400 - 6500)
  })

  it('lists only the pending part after a partial reimbursement', () => {
    const reimbursement = baseExpense({
      id: 'reimbursement',
      amount: 300,
      isReimbursement: true,
      splitMode: 'EVENLY',
      paidById: 'giovanni',
      paidFor: [{ participantId: 'chris', shares: 1 }],
    })

    const statement = buildParticipantStatement('giovanni', [
      baseExpense(),
      reimbursement,
    ])

    expect(statement.lines.map((line) => line.id)).toEqual(['expense-1'])
    expect(statement.lines[0].share).toBe(500 - 300)
    // The reimbursement still counts towards the net balance.
    expect(statement.net).toBe(500 - 300)
  })

  it('hides the charges a reimbursement fully covers', () => {
    const reimbursement = baseExpense({
      id: 'reimbursement',
      amount: 500,
      isReimbursement: true,
      splitMode: 'EVENLY',
      paidById: 'giovanni',
      paidFor: [{ participantId: 'chris', shares: 1 }],
    })

    const statement = buildParticipantStatement('giovanni', [
      baseExpense(),
      reimbursement,
    ])

    expect(statement.net).toBe(0)
    expect(statement.lines).toEqual([])
  })

  it('applies payments to the oldest charges first', () => {
    const charged = (id: string, date: string) =>
      baseExpense({
        id,
        expenseDate: new Date(date),
        amount: 1300,
        splitMode: 'EVENLY',
        paidFor: [{ participantId: 'giovanni', shares: 1 }],
      })
    const payment = baseExpense({
      id: 'payment',
      amount: 2000,
      isReimbursement: true,
      splitMode: 'EVENLY',
      paidById: 'giovanni',
      paidFor: [{ participantId: 'chris', shares: 1 }],
    })

    const statement = buildParticipantStatement('giovanni', [
      charged('second', '2026-12-14T00:00:00.000Z'),
      charged('first', '2026-12-12T00:00:00.000Z'),
      payment,
    ])

    expect(statement.net).toBe(2600 - 2000)
    expect(statement.lines).toHaveLength(1)
    expect(statement.lines[0].id).toBe('second')
    expect(statement.lines[0].share).toBe(600)
  })

  it('includes the receipt URLs of each expense', () => {
    const statement = buildParticipantStatement('giovanni', [
      baseExpense({
        documents: [
          { url: 'https://pub-test.r2.dev/first.png' },
          { url: 'https://pub-test.r2.dev/second.png' },
        ],
      }),
    ])

    expect(statement.lines[0].documents).toEqual([
      'https://pub-test.r2.dev/first.png',
      'https://pub-test.r2.dev/second.png',
    ])
  })

  it('keeps the minor-unit apportionment when an even split does not divide', () => {
    const uneven = baseExpense({
      id: 'three-way',
      amount: 100,
      paidById: 'payer',
      splitMode: 'EVENLY',
      paidFor: [
        { participantId: 'chris', shares: 1 },
        { participantId: 'braulio', shares: 1 },
        { participantId: 'giovanni', shares: 1 },
      ],
    })

    const total = ['chris', 'braulio', 'giovanni']
      .map(
        (id) => buildParticipantStatement(id, [uneven]).lines[0].share,
      )
      .reduce((sum, amount) => sum + amount, 0)

    expect(total).toBe(100)
  })

  it('sorts the lines by date', () => {
    const later = baseExpense({
      id: 'later',
      expenseDate: new Date('2026-12-15T00:00:00.000Z'),
    })
    const earlier = baseExpense({
      id: 'earlier',
      expenseDate: new Date('2026-12-13T00:00:00.000Z'),
    })

    const statement = buildParticipantStatement('giovanni', [later, earlier])

    expect(statement.lines.map((line) => line.id)).toEqual([
      'earlier',
      'later',
    ])
  })

  it('returns an empty statement for a participant without expenses', () => {
    const statement = buildParticipantStatement('unknown', [baseExpense()])

    expect(statement).toEqual({ net: 0, lines: [] })
  })
})
