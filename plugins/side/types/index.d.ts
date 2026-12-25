export type Exchange = { id: number; question: string; answer?: string; isFailed?: boolean }
export type Sent = { exchangeId: number; error?: string }
export type Thread = { id: number; draft: string; exchanges: Exchange[]; sent?: Sent }
export type Side = { threads: Thread[]; active: number; lastId: number }

declare module 'claude-code' {
  interface PluginState {
    side: { box: Shaped<Side> }
  }
}
