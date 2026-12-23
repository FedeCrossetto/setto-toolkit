import { Component, type ErrorInfo, type ReactNode } from 'react'
import { WarningCircle } from '@phosphor-icons/react'
import { Button, Empty } from '../ui'

/** Si un módulo falla, el resto de la app sigue andando. */
export class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error): { error: Error } { return { error } }
  override componentDidCatch(error: Error, info: ErrorInfo): void {
    try { window.api.send('app:renderer-error', { kind: 'v2-render', message: error.message, stack: `${error.stack ?? ''}\n${info.componentStack ?? ''}` }) } catch { /* sin puente */ }
  }
  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return <Empty icon={WarningCircle} title="Esta pantalla falló" text={this.state.error.message}><Button onClick={() => this.setState({ error: null })}>Volver a intentar</Button></Empty>
  }
}
