import { describe, expect, it } from 'vitest'
import { api } from '../convex/_generated/api'
import { backend, household, person } from './helpers'

describe('households', () => {
  it('puts the person who creates one in it, with a readable invite code', async () => {
    const { ana, householdId, inviteCode } = await household()
    expect(inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect((await ana.query(api.users.currentUser, {}))?.household?._id).toBe(householdId)
  })

  it('needs a name and an account', async () => {
    const t = backend()
    const ana = await person(t, 'Ana')
    await expect(ana.mutation(api.households.createHousehold, { name: '  ' })).rejects.toThrow('empty')
    await expect(t.mutation(api.households.createHousehold, { name: 'Flat' })).rejects.toThrow('logged in')
  })

  it('lets a roommate join with the code, in any case and with stray spaces', async () => {
    const { t, ana, householdId, inviteCode } = await household()
    const besa = await person(t, 'Besa')
    await besa.mutation(api.households.joinHousehold, { inviteCode: ` ${inviteCode.toLowerCase()} ` })
    const home = await ana.query(api.households.getHouseholdDetails, { householdId })
    expect(home?.members.map((m: { name: string }) => m.name).sort()).toEqual(['Ana', 'Besa'])
    expect(home?.cats.map((c: { name: string }) => c.name)).toEqual(['Miu'])
  })

  it.each([['ABC', '6 characters'], ['000000', 'No household']])('refuses the code %s', async (inviteCode, why) => {
    const { t } = await household()
    const besa = await person(t, 'Besa')
    await expect(besa.mutation(api.households.joinHousehold, { inviteCode })).rejects.toThrow(why)
  })

  it('leaving takes only you out, and the household stays', async () => {
    const { t, ana, householdId, inviteCode } = await household()
    const besa = await person(t, 'Besa')
    await besa.mutation(api.households.joinHousehold, { inviteCode })
    await ana.mutation(api.households.leaveHousehold, {})
    expect((await ana.query(api.users.currentUser, {}))?.household).toBeNull()
    const home = await ana.query(api.households.getHouseholdDetails, { householdId })
    expect(home?.members.map((m: { name: string }) => m.name)).toEqual(['Besa'])
    expect(home?.cats).toHaveLength(1)
  })
})
