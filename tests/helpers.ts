/// <reference types="vite/client" />
import { convexTest } from 'convex-test'
import { api } from '../convex/_generated/api'
import schema from '../convex/schema'

const modules = import.meta.glob('../convex/**/*.*s')

/** An empty in-memory backend. Nothing here touches the real database. */
export const backend = () => convexTest(schema, modules)
export type Backend = ReturnType<typeof backend>

/** A signed-in person whose user record already exists. */
export async function person(t: Backend, name: string) {
  const as = t.withIdentity({ subject: `clerk_${name}`, name })
  await as.mutation(api.users.syncUser, {})
  return as
}

/** Ana's household, with one cat to look after. */
export async function household() {
  const t = backend()
  const ana = await person(t, 'Ana')
  const home = await ana.mutation(api.households.createHousehold, { name: 'Flat 3' })
  const catId = await ana.mutation(api.cats.createCat, { householdId: home.householdId, name: 'Miu' })
  return { t, ana, catId, ...home }
}
