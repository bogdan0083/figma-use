import { defineCommand } from 'citty'

import { clearFigmaFileSelection } from '../../cdp.ts'

export default defineCommand({
  meta: { description: 'Clear selected Figma file preference' },
  async run() {
    clearFigmaFileSelection()
    console.log('Cleared file selection')
  }
})
