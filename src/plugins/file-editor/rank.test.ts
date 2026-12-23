import { expect, it } from 'vitest'
import { rank } from './rank'

const f = (path: string): { name: string; path: string } => ({ name: path.split('\\').pop()!, path })
const all = [f('C:\\a\\OtroPedido.cs'), f('C:\\a\\Pedido.cs'), f('C:\\pedido\\Cliente.cs'), f('C:\\a\\PedidoDetalle.cs'), f('C:\\a\\nada.txt')]
const names = (q: string): string[] => rank(all, q, 10).map((x) => x.name)

it('primero el nombre, después la ruta', () => expect(names('pedido')).toEqual(['Pedido.cs', 'PedidoDetalle.cs', 'OtroPedido.cs', 'Cliente.cs']))
it('letras salteadas y varias palabras', () => { expect(names('pdet')).toEqual(['PedidoDetalle.cs']); expect(names('pedido clien')).toEqual(['Cliente.cs']) })
it('sin texto deja el orden', () => expect(rank(all, ' ', 2)).toEqual(all.slice(0, 2)))
