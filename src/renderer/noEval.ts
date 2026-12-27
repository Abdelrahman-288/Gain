import { z } from 'zod'

// zod would otherwise try generating code at run time, which the app's security policy blocks. Read when a schema is made, so main.tsx imports this first.
z.config({ jitless: true })
