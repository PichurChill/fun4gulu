type Side = 'left' | 'right'

/** An attempted punch spends the previous link. Only a real, undefended contact
 * opens a new link; missing, being interrupted or hitting a shield cannot bank it. */
export class ConfirmedPunchChain {
  private landed = 0
  private lastSide: Side | null = null
  private until = 0

  count(now: number) {
    return now < this.until ? this.landed : 0
  }

  begin(side: Side, now: number) {
    const link = this.lastSide !== side ? this.count(now) + 1 : 1
    this.reset()
    return link
  }

  confirm(link: number, side: Side, now: number, finisher: boolean) {
    if (finisher) return
    this.landed = link
    this.lastSide = side
    this.until = now + 1.85
  }

  reset() {
    this.landed = 0
    this.lastSide = null
    this.until = 0
  }
}
