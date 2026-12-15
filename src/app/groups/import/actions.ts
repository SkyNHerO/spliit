'use server'

import { RecurrenceRule } from '@/generated/prisma/browser'
import { requireAuthenticated } from '@/lib/auth-server'
import { parseExportedGroup, prepareGroupImport } from '@/lib/group-import'
import { prisma } from '@/lib/prisma'
import { randomId } from '@/lib/random'

const MAX_BACKUP_BYTES = 2_000_000

export type ImportGroupResult =
  | { groupId: string; groupName: string }
  | { error: 'invalid' | 'tooLarge' | 'failed' }

/**
 * Restores an exported Spliit group as a new, independent group. The original
 * group and its link are left untouched.
 */
export async function importGroup(json: string): Promise<ImportGroupResult> {
  await requireAuthenticated()
  if (json.length > MAX_BACKUP_BYTES) return { error: 'tooLarge' }

  let payload: ReturnType<typeof prepareGroupImport>
  try {
    payload = prepareGroupImport(parseExportedGroup(JSON.parse(json)), randomId)
  } catch {
    return { error: 'invalid' }
  }

  try {
    const categories = await prisma.category.findMany({
      select: { id: true, grouping: true, name: true },
    })
    const categoryId = (category: { grouping: string; name: string } | null) =>
      category
        ? (categories.find(
            (candidate) =>
              candidate.grouping === category.grouping &&
              candidate.name === category.name,
          )?.id ?? 0)
        : 0

    await prisma.$transaction([
      prisma.group.create({
        data: {
          id: payload.group.id,
          name: payload.group.name,
          information: payload.group.information,
          currency: payload.group.currency,
          currencyCode: payload.group.currencyCode,
          participants: { createMany: { data: payload.group.participants } },
        },
      }),
      ...payload.expenses.map((expense) =>
        prisma.expense.create({
          data: {
            id: expense.id,
            groupId: payload.group.id,
            expenseDate: expense.expenseDate,
            title: expense.title,
            amount: expense.amount,
            originalAmount: expense.originalAmount,
            originalCurrency: expense.originalCurrency,
            conversionRate: expense.conversionRate,
            paidById: expense.paidById,
            splitMode: expense.splitMode,
            isReimbursement: expense.isReimbursement,
            recurrenceRule: RecurrenceRule.NONE,
            categoryId: categoryId(expense.category),
            notes: expense.notes,
            paidFor: { createMany: { data: expense.paidFor } },
            documents: { createMany: { data: expense.documents } },
          },
        }),
      ),
    ])

    return { groupId: payload.group.id, groupName: payload.group.name }
  } catch {
    return { error: 'failed' }
  }
}
