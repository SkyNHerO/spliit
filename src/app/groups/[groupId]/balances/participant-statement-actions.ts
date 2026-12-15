'use server'

import { requireAuthenticated } from '@/lib/auth-server'
import { prisma } from '@/lib/prisma'
import {
  buildParticipantStatement,
  ParticipantStatementResponse,
} from '@/lib/statement'

/**
 * Builds the statement for one participant from the group's own expenses.
 * The amounts are returned in minor units; the caller formats them.
 */
export async function getParticipantStatement(
  groupId: string,
  participantId: string,
): Promise<ParticipantStatementResponse | null> {
  await requireAuthenticated()
  const group = await prisma.group.findUnique({
    where: { id: groupId },
    select: {
      name: true,
      participants: { select: { id: true, name: true } },
      expenses: {
        select: {
          id: true,
          expenseDate: true,
          title: true,
          amount: true,
          paidById: true,
          isReimbursement: true,
          splitMode: true,
          paidFor: { select: { participantId: true, shares: true } },
          documents: { select: { url: true } },
        },
        orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }],
      },
    },
  })

  if (!group) return null
  const participant = group.participants.find(({ id }) => id === participantId)
  if (!participant) return null

  return {
    groupName: group.name,
    participantName: participant.name,
    ...buildParticipantStatement(participantId, group.expenses),
  }
}
