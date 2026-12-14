import { z } from 'zod'

/** Schemas for db tools inputs */
export const GetUserInputSchema = {
    // `Profile.id` is a string (#151): a number never matched a profile.
    id: z.string().optional().describe('User (profile) id'),
    email: z.string().email().optional().describe('User email'),
}

export const ListUsersInputSchema = {}

/** A profile as the user tools return it (#206): dates as ISO strings. */
export const ProfileSchema = z
    .object({
        id: z.string(),
        email: z.string(),
        name: z.string().nullable(),
        isAdmin: z.boolean(),
        issuer: z.string().nullable(),
        externalId: z.string().nullable(),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .loose()

export type Profile = z.infer<typeof ProfileSchema>

/** The row's columns, with its dates as ISO strings. */
export function toProfile(row: {
    id: string
    email: string
    name: string | null
    isAdmin: boolean
    issuer: string | null
    externalId: string | null
    createdAt: Date
    updatedAt: Date
}): Profile {
    return {
        id: row.id,
        email: row.email,
        name: row.name,
        isAdmin: row.isAdmin,
        issuer: row.issuer,
        externalId: row.externalId,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }
}
