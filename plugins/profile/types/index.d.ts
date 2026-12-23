export type Profile = {
  name: string
  error?: string
  description: string
  plugins?: string[]
  mcp?: string[]
  ownServers: string[]
  tools?: string[]
}
export type ListKey = 'plugins' | 'mcp'
export type Board = {
  current: string
  selected: string
  profiles: Profile[]
  plugins: string[]
  enabled: string[]
  servers: string[]
  notice: string
  touched: string[]
  expanded: ListKey[]
}

declare module 'claude-code' {
  interface PluginState {
    profile: { board: Shaped<Board> }
  }
}
