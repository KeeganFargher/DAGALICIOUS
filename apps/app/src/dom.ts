// createElement-based builders keep concrete element types end to end — no querySelector,
// no casts, which the repo lint rules ban outright.
export type Child = Node | string;

export interface ElProps {
  readonly className?: string;
  readonly text?: string;
  readonly html?: undefined; // never: innerHTML is not used in this app
  readonly attrs?: Readonly<Record<string, string>>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElProps = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className !== undefined) {
    node.className = props.className;
  }
  if (props.text !== undefined) {
    node.textContent = props.text;
  }
  if (props.attrs !== undefined) {
    for (const [name, value] of Object.entries(props.attrs)) {
      node.setAttribute(name, value);
    }
  }
  for (const child of children) {
    node.append(child);
  }
  return node;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild !== null) {
    node.firstChild.remove();
  }
}

export function formatRand(amount: number): string {
  const [rands, cents] = amount.toFixed(2).split('.');
  const grouped = (rands ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `R ${grouped}.${cents ?? '00'}`;
}
