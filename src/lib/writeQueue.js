// 写入进行中时只保留最新完整快照，避免持续打字堆积过时的全文任务。
export function createLatestWriteQueue() {
  let running = false
  let pending = null
  async function drain() {
    if (running) return
    running = true
    try {
      while (pending) {
        const current = pending
        pending = null
        let result
        try { result = await current.task() }
        catch (error) { result = { ok: false, reason: 'error', error } }
        for (const resolve of current.waiters) resolve(result)
      }
    } finally { running = false }
  }
  return (task) => new Promise((resolve) => {
    if (pending) { pending.task = task; pending.waiters.push(resolve) }
    else pending = { task, waiters: [resolve] }
    drain()
  })
}
