import { z } from 'zod'
import { coerceSt } from './stFields'
import { FORMAT_ID, FORMAT_VERSION, type Entry, type Lorebook, type Template } from './types'

export const templateSchema: z.ZodType<Template, unknown> = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string().default(''),
  content: z.string().default(''),
  keys: z.array(z.string()).default([]),
  st: z.record(z.string(), z.unknown()).default({}),
}) as unknown as z.ZodType<Template, unknown>

const looseRecord = z.record(z.string(), z.unknown())

export const entrySchema: z.ZodType<Entry, unknown> = z
  .object({
    id: z.string().min(1),
    uid: z.number().int().nonnegative(),
    parentId: z.string().nullable().default(null),
    sortIndex: z.number().default(0),
    title: z.string().default(''),
    content: z.string().default(''),
    summary: z.string().default(''),
    summarySourceHash: z.string().nullable().default(null),
    keys: z.array(z.string()).default([]),
    secondaryKeys: z.array(z.string()).default([]),
    enabled: z.boolean().default(true),
    constant: z.boolean().default(false),
    tags: z.array(z.string()).default([]),
    links: z.array(z.string()).default([]),
    templateId: z.string().nullable().default(null),
    st: looseRecord.default({}),
    extra: looseRecord.default({}),
    stAbsent: z.array(z.string()).default([]),
  })
  .transform((entry) => ({ ...entry, st: coerceSt(entry.st) }))

const scanSettingsSchema = z.object({
  scanDepth: z.number().optional(),
  tokenBudget: z.number().optional(),
  recursive: z.boolean().optional(),
})

export const lorebookSchema: z.ZodType<Lorebook, unknown> = z
  .object({
    format: z.literal(FORMAT_ID),
    version: z.number().int().min(1),
    id: z.string().min(1),
    name: z.string(),
    description: z.string().default(''),
    createdAt: z.string(),
    updatedAt: z.string(),
    scanSettings: scanSettingsSchema.default({}),
    entries: z.record(z.string(), entrySchema),
    nextUid: z.number().int().nonnegative(),
    templates: z.array(templateSchema).default([]),
    stFile: z.object({ topLevel: looseRecord.default({}) }).default({ topLevel: {} }),
  })
  .transform((book) => ({ ...book, version: FORMAT_VERSION }))

export { FORMAT_VERSION }
