import type { z } from 'zod'
import type { Me } from '@/lib/permissions'
import { runCommand, type Command, type Handler } from '../engine'
import { libraryCommands } from './library'
import { moneyCommands } from './money'
import { removeCommands } from './remove'
import { salesCommands } from './sales'
import { serviceCommands } from './services'
import { stockCommands } from './stock'

const commands = { ...salesCommands, ...stockCommands, ...libraryCommands, ...serviceCommands, ...moneyCommands, ...removeCommands }
/** What each command accepts. The screens are type-checked against this. */
export type Commands = { [K in keyof typeof commands]: z.input<(typeof commands)[K]['schema']> }
export const registry: Record<string, Handler> = commands
export const execute = (me: Me, cmd: Command) => runCommand(registry, me, cmd)
