import { describe, expect, it } from 'vitest'
import { api } from '../convex/_generated/api'
import { backend, person } from './helpers'

const me = (as: Awaited<ReturnType<typeof person>>) => as.query(api.users.currentUser, {})

describe('signing in', () => {
  it('creates one user record, however often it runs', async () => {
    const t = backend()
    const ana = await person(t, 'Ana')
    await ana.mutation(api.users.syncUser, {})
    const all = await t.run((ctx) => ctx.db.query('users').collect())
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ name: 'Ana', savedNames: ['Ana'] })
  })

  it('needs an account', async () => {
    await expect(backend().mutation(api.users.syncUser, {})).rejects.toThrow('No Clerk ID')
  })

  it('calls someone without a name "Roommate" until a name arrives', async () => {
    const t = backend()
    await t.withIdentity({ subject: 'x' }).mutation(api.users.syncUser, { name: '  ' })
    const later = t.withIdentity({ subject: 'x', name: 'Besa' })
    await later.mutation(api.users.syncUser, {})
    expect(await later.query(api.users.currentUser, {})).toMatchObject({ name: 'Besa', savedNames: ['Besa'] })
  })

  it('never replaces a name the person chose', async () => {
    const ana = await person(backend(), 'Ana')
    await ana.mutation(api.users.addSavedName, { name: 'Cat Queen' })
    await ana.mutation(api.users.syncUser, { name: 'Ana' })
    expect((await me(ana))?.name).toBe('Cat Queen')
  })

  it('uses the signed-in account even when another ID is sent along', async () => {
    const t = backend()
    const ana = await person(t, 'Ana')
    await person(t, 'Besa')
    const found = await ana.query(api.users.currentUser, { clerkId: 'clerk_Besa' })
    expect(found?.name).toBe('Ana')
  })
})

describe('display names', () => {
  it('adds a trimmed name and switches to it', async () => {
    const ana = await person(backend(), 'Ana')
    await ana.mutation(api.users.addSavedName, { name: '  Nana ' })
    expect(await me(ana)).toMatchObject({ name: 'Nana', savedNames: ['Ana', 'Nana'] })
  })

  it('does not save the same name twice', async () => {
    const ana = await person(backend(), 'Ana')
    await ana.mutation(api.users.addSavedName, { name: 'Ana' })
    expect((await me(ana))?.savedNames).toEqual(['Ana'])
  })

  it.each(['', '   ', 'Roommate', 'x'.repeat(41)])('refuses %j', async (name) => {
    const ana = await person(backend(), 'Ana')
    await expect(ana.mutation(api.users.addSavedName, { name })).rejects.toThrow()
    expect((await me(ana))?.savedNames).toEqual(['Ana'])
  })

  it('only switches to a saved name', async () => {
    const ana = await person(backend(), 'Ana')
    await ana.mutation(api.users.addSavedName, { name: 'Nana' })
    await ana.mutation(api.users.setActiveName, { name: 'Ana' })
    expect((await me(ana))?.name).toBe('Ana')
    await expect(ana.mutation(api.users.setActiveName, { name: 'Besa' })).rejects.toThrow('saved list')
  })

  it('removes a spare name but not the one in use', async () => {
    const ana = await person(backend(), 'Ana')
    await ana.mutation(api.users.addSavedName, { name: 'Nana' })
    await expect(ana.mutation(api.users.removeSavedName, { name: 'Nana' })).rejects.toThrow('Switch')
    await ana.mutation(api.users.removeSavedName, { name: 'Ana' })
    expect((await me(ana))?.savedNames).toEqual(['Nana'])
  })
})
