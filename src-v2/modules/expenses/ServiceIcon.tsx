import {
  Bank, Barbell, BookOpen, Buildings, Car, CreditCard, DeviceMobile, Drop, Flame, ForkKnife, Globe, Lightning, MusicNotes, Radio, Receipt, ShieldCheck, Television, WifiHigh, Wrench, type Icon,
} from '@phosphor-icons/react'
import { cx } from '../../ui'

/** Los nombres son los que ya están guardados en cada servicio. */
export const ICONS: Record<string, Icon> = {
  zap: Lightning, flame: Flame, droplets: Drop, wifi: WifiHigh, smartphone: DeviceMobile, tv: Television, music: MusicNotes, radio: Radio, globe: Globe,
  building2: Buildings, landmark: Bank, receipt: Receipt, card: CreditCard, shield: ShieldCheck, car: Car, dumbbell: Barbell, book: BookOpen, wrench: Wrench, food: ForkKnife,
}

export function ServiceIcon({ name, className }: { name: string; className?: string }): JSX.Element {
  const I = ICONS[name]
  return (
    <span aria-hidden className={cx('grid place-items-center w-7 h-7 rounded-[8px] bg-well text-ink-2 shrink-0 text-[13px]', className)}>
      {I ? <I size={15} /> : name || <Receipt size={15} />}
    </span>
  )
}
