import { defineCommand } from 'citty'

import clear from './clear.ts'
import current from './current.ts'
import list from './list.ts'
import open from './open.ts'
import select from './select.ts'

export default defineCommand({
  meta: { description: 'File target operations' },
  subCommands: {
    current,
    list,
    open,
    select,
    clear
  }
})
