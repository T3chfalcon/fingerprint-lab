import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Some test files opt into the plain Node environment, which has no window.
if (typeof window !== 'undefined') {
  // jsdom does not implement matchMedia; the theme toggle needs it.
  if (!window.matchMedia) {
    window.matchMedia = (query) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })
  }
  window.scrollTo = () => {}

  afterEach(() => {
    cleanup()
    localStorage.clear()
    window.location.hash = ''
  })
}
