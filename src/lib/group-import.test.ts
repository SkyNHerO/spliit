import { parseExportedGroup, prepareGroupImport } from './group-import'

const exportedGroup = {
  id: 'old-group',
  name: 'Cris Sanchez - Gastos',
  information: 'Almuerzos',
  currency: 'PEN',
  currencyCode: 'PEN',
  participants: [
    { id: 'p-chris', name: 'Cris Sanchez' },
    { id: 'p-giovanni', name: 'Giovanni Mendoza' },
  ],
  expenses: [
    {
      id: 'e-menu',
      expenseDate: '2026-12-13T00:00:00.000Z',
      title: 'Menú',
      category: { grouping: 'food', name: 'Comida y bebida' },
      amount: 1000,
      originalAmount: null,
      originalCurrency: null,
      conversionRate: null,
      paidById: 'p-chris',
      paidFor: [
        { participantId: 'p-chris', shares: 1 },
        { participantId: 'p-giovanni', shares: 1 },
      ],
      isReimbursement: false,
      splitMode: 'EVENLY',
      notes: null,
      documents: [
        {
          url: 'https://pub-test.r2.dev/menu.png',
          width: 300,
          height: 400,
        },
      ],
    },
  ],
}

function idGenerator() {
  const ids = [
    'new-chris',
    'new-giovanni',
    'new-group',
    'new-menu',
    'new-document',
  ]
  return () => {
    const id = ids.shift()
    if (!id) throw new Error('The test ran out of ids')
    return id
  }
}

describe('parseExportedGroup', () => {
  it('accepts a Spliit export', () => {
    expect(parseExportedGroup(exportedGroup)).toMatchObject({
      name: 'Cris Sanchez - Gastos',
      participants: expect.any(Array),
      expenses: expect.any(Array),
    })
  })

  it('rejects an object without participants', () => {
    expect(() =>
      parseExportedGroup({ ...exportedGroup, participants: [] }),
    ).toThrow()
  })

  it('rejects an unknown split mode', () => {
    expect(() =>
      parseExportedGroup({
        ...exportedGroup,
        expenses: [
          { ...exportedGroup.expenses[0], splitMode: 'SOMETHING_ELSE' },
        ],
      }),
    ).toThrow()
  })
})

describe('prepareGroupImport', () => {
  it('creates a new group with remapped participants and expenses', () => {
    const payload = prepareGroupImport(
      parseExportedGroup(exportedGroup),
      idGenerator(),
    )

    expect(payload.group.id).toBe('new-group')
    expect(payload.group.name).toBe('Cris Sanchez - Gastos')
    expect(payload.group.participants).toEqual([
      { id: 'new-chris', name: 'Cris Sanchez' },
      { id: 'new-giovanni', name: 'Giovanni Mendoza' },
    ])

    const [expense] = payload.expenses
    expect(expense.id).toBe('new-menu')
    expect(expense.paidById).toBe('new-chris')
    expect(expense.paidFor).toEqual([
      { participantId: 'new-chris', shares: 1 },
      { participantId: 'new-giovanni', shares: 1 },
    ])
    expect(expense.category).toEqual({
      grouping: 'food',
      name: 'Comida y bebida',
    })
    expect(expense.expenseDate.toISOString()).toBe('2026-12-13T00:00:00.000Z')
  })

  it('keeps the document URLs and assigns new document ids', () => {
    const payload = prepareGroupImport(
      parseExportedGroup(exportedGroup),
      idGenerator(),
    )

    expect(payload.expenses[0].documents).toEqual([
      {
        id: 'new-document',
        url: 'https://pub-test.r2.dev/menu.png',
        width: 300,
        height: 400,
      },
    ])
  })

  it('normalizes a numeric conversion rate to the Prisma string form', () => {
    const exported = parseExportedGroup({
      ...exportedGroup,
      expenses: [{ ...exportedGroup.expenses[0], conversionRate: 97.2641 }],
    })

    const payload = prepareGroupImport(exported, idGenerator())

    expect(payload.expenses[0].conversionRate).toBe('97.2641')
  })

  it('rejects an expense paid by a participant outside the group', () => {
    const exported = parseExportedGroup({
      ...exportedGroup,
      expenses: [{ ...exportedGroup.expenses[0], paidById: 'p-unknown' }],
    })

    expect(() => prepareGroupImport(exported, idGenerator())).toThrow(
      'Unknown participant',
    )
  })

  it('rejects a paidFor participant outside the group', () => {
    const exported = parseExportedGroup({
      ...exportedGroup,
      expenses: [
        {
          ...exportedGroup.expenses[0],
          paidFor: [{ participantId: 'p-unknown', shares: 1 }],
        },
      ],
    })

    expect(() => prepareGroupImport(exported, idGenerator())).toThrow(
      'Unknown participant',
    )
  })

  it('preserves reimbursements', () => {
    const exported = parseExportedGroup({
      ...exportedGroup,
      expenses: [
        {
          ...exportedGroup.expenses[0],
          id: 'e-reimbursement',
          isReimbursement: true,
        },
      ],
    })

    const payload = prepareGroupImport(exported, idGenerator())

    expect(payload.expenses[0].isReimbursement).toBe(true)
  })
})
