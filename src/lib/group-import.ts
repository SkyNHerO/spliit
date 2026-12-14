import { SplitMode } from '@/generated/prisma/browser'
import * as z from 'zod'

const exportedDocumentSchema = z.object({
  url: z.string().url(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
})

const exportedParticipantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(50),
})

const exportedExpenseSchema = z.object({
  id: z.string().min(1),
  expenseDate: z.coerce.date(),
  title: z.string(),
  category: z.object({ grouping: z.string(), name: z.string() }).nullish(),
  amount: z.number().int(),
  originalAmount: z.number().int().nullish(),
  originalCurrency: z.string().nullish(),
  conversionRate: z.union([z.string(), z.number()]).nullish(),
  paidById: z.string().min(1),
  paidFor: z
    .array(
      z.object({
        participantId: z.string().min(1),
        shares: z.number().positive(),
      }),
    )
    .min(1),
  isReimbursement: z.boolean(),
  splitMode: z.enum(SplitMode),
  notes: z.string().nullish(),
  documents: z.array(exportedDocumentSchema).optional().default([]),
})

/**
 * The shape of the JSON produced by Spliit's own JSON export. It is validated
 * strictly so an arbitrary file cannot smuggle unexpected fields into the
 * database, and so a malformed backup fails before anything is written.
 */
export const exportedGroupSchema = z.object({
  name: z.string().min(1).max(50),
  information: z.string().nullish(),
  currency: z.string().min(1).max(5),
  currencyCode: z.string().nullish(),
  participants: z.array(exportedParticipantSchema).min(1).max(100),
  expenses: z.array(exportedExpenseSchema).max(5000),
})

export type ExportedGroup = z.infer<typeof exportedGroupSchema>

export type GroupImportPayload = {
  group: {
    id: string
    name: string
    information: string | null
    currency: string
    currencyCode: string | null
    participants: { id: string; name: string }[]
  }
  expenses: {
    id: string
    expenseDate: Date
    title: string
    amount: number
    originalAmount: number | null
    originalCurrency: string | null
    conversionRate: string | null
    paidById: string
    splitMode: SplitMode
    isReimbursement: boolean
    category: { grouping: string; name: string } | null
    notes: string | null
    paidFor: { participantId: string; shares: number }[]
    documents: { id: string; url: string; width: number; height: number }[]
  }[]
}

export function parseExportedGroup(value: unknown): ExportedGroup {
  return exportedGroupSchema.parse(value)
}

/**
 * Turns an exported group into the payloads needed to create an independent
 * copy: every id is regenerated and participant references are remapped, so
 * the import can live next to the original group. Recurring rules are dropped
 * on purpose: importing them would make the app generate new expense frames.
 */
export function prepareGroupImport(
  exported: ExportedGroup,
  newId: () => string,
): GroupImportPayload {
  const participantIds = new Map<string, string>()
  for (const participant of exported.participants) {
    participantIds.set(participant.id, newId())
  }

  const mapParticipant = (oldId: string): string => {
    const mapped = participantIds.get(oldId)
    if (!mapped) throw new Error(`Unknown participant: ${oldId}`)
    return mapped
  }

  return {
    group: {
      id: newId(),
      name: exported.name,
      information: exported.information ?? null,
      currency: exported.currency,
      currencyCode: exported.currencyCode ?? null,
      participants: exported.participants.map((participant) => ({
        id: mapParticipant(participant.id),
        name: participant.name,
      })),
    },
    expenses: exported.expenses.map((expense) => ({
      id: newId(),
      expenseDate: expense.expenseDate,
      title: expense.title,
      amount: expense.amount,
      originalAmount: expense.originalAmount ?? null,
      originalCurrency: expense.originalCurrency ?? null,
      conversionRate:
        expense.conversionRate === null || expense.conversionRate === undefined
          ? null
          : String(expense.conversionRate),
      paidById: mapParticipant(expense.paidById),
      splitMode: expense.splitMode,
      isReimbursement: expense.isReimbursement,
      category: expense.category ?? null,
      notes: expense.notes ?? null,
      paidFor: expense.paidFor.map((paidFor) => ({
        participantId: mapParticipant(paidFor.participantId),
        shares: paidFor.shares,
      })),
      documents: expense.documents.map((document) => ({
        id: newId(),
        url: document.url,
        width: document.width,
        height: document.height,
      })),
    })),
  }
}
