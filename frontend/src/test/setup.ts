/**
 * What jsdom lacks and Mantine asks for. Run before every test file.
 */
import { notifications } from '@mantine/notifications'
import { afterEach, vi } from 'vitest'

// Notifications live outside the rendered tree: one test's would still be
// on screen in the next.
afterEach(() => {
  notifications.clean()
})

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
})

class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = ResizeObserver
window.HTMLElement.prototype.scrollIntoView = () => {}
