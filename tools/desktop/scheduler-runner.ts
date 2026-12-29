import { runScheduled, schedulerEnvironment } from '../../src/core/scheduler'
const root = process.env.HYPOTHESIS_ROOT
if (!root) throw new Error('HYPOTHESIS_ROOT is required.')
runScheduled(schedulerEnvironment(root)).catch((error) => { console.error(error); process.exitCode = 1 })
