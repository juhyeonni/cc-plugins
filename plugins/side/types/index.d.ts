export type Exchange = { id: number; question: string; answer?: string }
export type Thread = { id: number; draft: string; exchanges: Exchange[] }
export type Side = { threads: Thread[]; active: number; lastId: number }

declare module 'claude-code' {
  interface PluginState {
    side: { box: Shaped<Side> }
  }
}
