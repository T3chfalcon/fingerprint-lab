import { useCallback, useState } from 'react'
import { browserStorage, loadRuns, mergeRuns, LIMITS, storeRuns } from './runs'

/**
 * Saved runs, kept in localStorage when the browser allows it and in memory
 * otherwise. Every write failure is reported to the user, never swallowed.
 */
export function useSavedRuns(storage = browserStorage()) {
  const [state, setState] = useState(() => loadRuns(storage))

  const commit = useCallback(
    (runs, message = null) => {
      let error = null
      let persisted = state.available
      if (state.available) {
        try {
          storeRuns(storage, runs)
        } catch (e) {
          persisted = false
          error = `Could not save to browser storage (${e.message}). The runs are kept only until this tab is closed; export them to keep them.`
        }
      }
      setState({ runs, available: persisted, error: error || (persisted ? null : state.error), message })
    },
    [storage, state.available, state.error],
  )

  const add = useCallback(
    (run) => {
      if (state.runs.length >= LIMITS.maxRuns) throw new Error(`At most ${LIMITS.maxRuns} runs can be kept. Delete some runs first.`)
      commit([...state.runs, run], `Saved “${run.name}”.`)
    },
    [state.runs, commit],
  )
  const remove = useCallback((id) => commit(state.runs.filter((r) => r.id !== id), 'Run deleted.'), [state.runs, commit])
  const clear = useCallback(() => commit([], 'All saved runs deleted from this browser.'), [commit])
  const importRuns = useCallback(
    (incoming) => {
      const { runs, added, duplicates } = mergeRuns(state.runs, incoming)
      commit(runs, `Imported ${added} run(s)${duplicates ? `; ${duplicates} already present and left unchanged` : ''}.`)
    },
    [state.runs, commit],
  )

  return { ...state, add, remove, clear, importRuns }
}
