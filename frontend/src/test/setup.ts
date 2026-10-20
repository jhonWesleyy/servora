import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// O jsdom não implementa rolagem; as telas chamam scrollIntoView (ex.: fim da conversa).
Element.prototype.scrollIntoView = () => {}
