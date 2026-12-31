import { describe, expect, it } from 'vitest'
import { api } from '../convex/_generated/api'
import { backend, household, person } from './helpers'

const day = '2026-03-05'

async function withTask(frequency = 1) {
  const home = await household()
  const taskId = await home.ana.mutation(api.tasks.createTask, {
    catId: home.catId, title: ' Breakfast ', type: frequency > 1 ? 'counter' : 'checkbox', frequency,
  })
  const log = (as = home.ana, extra = {}) =>
    as.mutation(api.tasks.logTask, { taskId, catId: home.catId, dateString: day, ...extra })
  const dashboard = async (dateString = day) =>
    (await home.ana.query(api.tasks.getDashboardData, { householdId: home.householdId, dateString }))!
  return { ...home, taskId, log, dashboard }
}

describe('setting up tasks', () => {
  it('trims the title and never asks for less than once a day', async () => {
    const { ana, catId } = await withTask()
    await ana.mutation(api.tasks.createTask, { catId, title: 'Water', type: '', frequency: 0 })
    const tasks = await ana.query(api.tasks.getByCat, { catId })
    expect(tasks.map(({ title, type, frequency }) => ({ title, type, frequency }))).toEqual([
      { title: 'Breakfast', type: 'checkbox', frequency: 1 },
      { title: 'Water', type: 'checkbox', frequency: 1 },
    ])
  })

  it('refuses an empty title, for new and existing tasks', async () => {
    const { ana, catId, taskId } = await withTask()
    await expect(ana.mutation(api.tasks.createTask, { catId, title: ' ', type: '', frequency: 1 })).rejects.toThrow('required')
    await expect(ana.mutation(api.tasks.updateTask, { taskId, title: ' ' })).rejects.toThrow('empty')
  })

  it('goes back to once a day when a counter becomes a checkbox', async () => {
    const { ana, catId, taskId } = await withTask(3)
    await ana.mutation(api.tasks.updateTask, { taskId, type: 'checkbox', frequency: 3 })
    expect((await ana.query(api.tasks.getByCat, { catId }))[0]).toMatchObject({ type: 'checkbox', frequency: 1 })
  })

  it('changes only what was sent, and can clear the extra settings', async () => {
    const { ana, catId, taskId } = await withTask(2)
    await ana.mutation(api.tasks.updateTask, { taskId, config: { unit: 'g' } })
    expect((await ana.query(api.tasks.getByCat, { catId }))[0]).toMatchObject({ title: 'Breakfast', frequency: 2, config: { unit: 'g' } })
    await ana.mutation(api.tasks.updateTask, { taskId, clearConfig: true })
    expect((await ana.query(api.tasks.getByCat, { catId }))[0].config).toBeUndefined()
  })
})

describe('logging a task', () => {
  it('needs an account that has signed in', async () => {
    const { t, taskId, catId } = await withTask()
    const args = { taskId, catId, dateString: day }
    await expect(t.mutation(api.tasks.logTask, args)).rejects.toThrow('logged in')
    await expect(t.withIdentity({ subject: 'new' }).mutation(api.tasks.logTask, args)).rejects.toThrow('Sync user')
  })

  it('remembers who did it under the name they used then', async () => {
    const { ana, catId, log } = await withTask()
    await log(ana, { notes: '  half a tin ' })
    await ana.mutation(api.users.addSavedName, { name: 'Nana' })
    const logs = await ana.query(api.tasks.getDailyLogs, { catId, dateString: day })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ userName: 'Ana', taskTitle: 'Breakfast', notes: 'half a tin' })
  })

  it('can be undone', async () => {
    const { ana, log, dashboard } = await withTask()
    const logId = await log()
    expect((await dashboard()).cats[0].completionPercentage).toBe(100)
    await ana.mutation(api.tasks.unlogTask, { logId })
    expect((await dashboard()).cats[0].completionPercentage).toBe(0)
  })
})

describe('the dashboard', () => {
  it('counts a task as done only once it is done often enough', async () => {
    const { t, inviteCode, log, dashboard } = await withTask(2)
    const besa = await person(t, 'Besa')
    await besa.mutation(api.households.joinHousehold, { inviteCode })
    await log()
    let cat = (await dashboard()).cats[0]
    expect(cat.tasks[0]).toMatchObject({ completedCount: 1, isDone: false, lastLoggedBy: 'Ana' })
    expect(cat.completionPercentage).toBe(50)
    await log(besa)
    cat = (await dashboard()).cats[0]
    expect(cat.tasks[0]).toMatchObject({ completedCount: 2, isDone: true, lastLoggedBy: 'Besa' })
    expect(cat.completionPercentage).toBe(100)
  })

  it('starts every day empty', async () => {
    const { log, dashboard } = await withTask()
    await log()
    expect((await dashboard('2026-03-06')).cats[0]).toMatchObject({ completedCount: 0, completionPercentage: 0 })
  })

  it('shows 0% for a cat with no tasks, and nothing without a household', async () => {
    const { ana, householdId } = await household()
    const data = await ana.query(api.tasks.getDashboardData, { householdId, dateString: day })
    expect(data?.cats[0].completionPercentage).toBe(0)
    expect(await ana.query(api.tasks.getDashboardData, { dateString: day })).toBeNull()
  })

  // Known bug: two roommates ticking the same task at once count as two tasks done.
  // `fails` means this passes while the bug is there. Remove it with the fix.
  it.fails('does not reach 100% while a task is still open', async () => {
    const { ana, catId, log, dashboard } = await withTask()
    await ana.mutation(api.tasks.createTask, { catId, title: 'Litter', type: 'checkbox', frequency: 1 })
    await log()
    await log()
    expect((await dashboard()).cats[0].completionPercentage).toBe(50)
  })
})

describe('recent activity', () => {
  it('lists the household\'s latest 25, newest first, and nobody else\'s', async () => {
    const { t, ana, householdId, catId, taskId } = await withTask()
    const second = await ana.mutation(api.cats.createCat, { householdId, name: 'Pip' })
    const other = await ana.mutation(api.households.createHousehold, { name: 'Flat 9' })
    const otherCat = await ana.mutation(api.cats.createCat, { householdId: other.householdId, name: 'Zed' })
    await t.run(async (ctx) => {
      const user = (await ctx.db.query('users').first())!
      const base = { taskId, userId: user._id, userNameSnapshot: 'Ana' }
      for (let i = 0; i < 30; i++) {
        await ctx.db.insert('taskLogs', { ...base, catId: i % 2 ? catId : second, completedAt: i, dateString: day })
      }
      await ctx.db.insert('taskLogs', { ...base, catId: otherCat, completedAt: 99, dateString: day })
    })
    const recent = await ana.query(api.tasks.getRecentHouseholdActivity, { householdId })
    expect(recent.map((r) => r.completedAt)).toEqual(Array.from({ length: 25 }, (_, i) => 29 - i))
    expect(recent[0]).toMatchObject({ catName: 'Miu', taskTitle: 'Breakfast', userName: 'Ana' })
  })
})

describe('deleting', () => {
  it('a task takes its history with it, and leaves other tasks alone', async () => {
    const { t, ana, catId, taskId, log } = await withTask()
    const keep = await ana.mutation(api.tasks.createTask, { catId, title: 'Water', type: 'checkbox', frequency: 1 })
    await log()
    await ana.mutation(api.tasks.logTask, { taskId: keep, catId, dateString: day })
    await ana.mutation(api.tasks.deleteTask, { taskId })
    const left = await t.run((ctx) => ctx.db.query('taskLogs').collect())
    expect(left.map((l) => l.taskId)).toEqual([keep])
  })

  it('a cat takes its tasks and history with it, and leaves other cats alone', async () => {
    const { t, ana, catId, householdId, log } = await withTask()
    await log()
    const other = await ana.mutation(api.cats.createCat, { householdId, name: 'Zed' })
    await ana.mutation(api.tasks.createTask, { catId: other, title: 'Water', type: 'checkbox', frequency: 1 })
    await ana.mutation(api.cats.deleteCat, { catId })
    const left = await t.run(async (ctx) => ({
      cats: (await ctx.db.query('cats').collect()).map((c) => c.name),
      tasks: (await ctx.db.query('tasks').collect()).map((x) => x.title),
      logs: await ctx.db.query('taskLogs').collect(),
    }))
    expect(left).toEqual({ cats: ['Zed'], tasks: ['Water'], logs: [] })
  })
})

describe('cats', () => {
  it('start grumpy, and can be renamed without losing their photo', async () => {
    const { t, ana, householdId } = await household()
    const catId = await ana.mutation(api.cats.createCat, { householdId, name: ' Zed ', photoUrl: 'zed.jpg' })
    await ana.mutation(api.cats.updateCat, { catId, name: 'Zeddy' })
    const get = () => t.run((ctx) => ctx.db.get(catId))
    expect(await get()).toMatchObject({ name: 'Zeddy', photoUrl: 'zed.jpg', personality: 'grumpy' })
    await ana.mutation(api.cats.updateCat, { catId, clearPhoto: true })
    expect((await get())?.photoUrl).toBeUndefined()
    await expect(ana.mutation(api.cats.updateCat, { catId, name: ' ' })).rejects.toThrow('empty')
  })

  it('first-time setup saves every cat with its own tasks', async () => {
    const ana = await person(backend(), 'Ana')
    const { householdId } = await ana.mutation(api.households.createHousehold, { name: 'Flat' })
    await ana.mutation(api.cats.saveHouseholdSetup, {
      householdId,
      cats: [
        { name: ' Miu ', tasks: [{ title: ' Food ', type: 'counter', frequency: 2 }] },
        { name: 'Zed', personality: 'sleepy', tasks: [{ title: 'Water', type: '', frequency: 0 }] },
      ],
    })
    const data = await ana.query(api.tasks.getDashboardData, { householdId, dateString: day })
    expect(data?.cats.map((c) => [c.name, c.personality, c.tasks.map((x) => [x.title, x.type, x.frequency])])).toEqual([
      ['Miu', 'grumpy', [['Food', 'counter', 2]]],
      ['Zed', 'sleepy', [['Water', 'checkbox', 1]]],
    ])
  })
})
