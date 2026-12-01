import { $getNearestNodeFromDOMNode, $getRoot, $isElementNode, $isTextNode } from 'lexical'
import { $isListItemNode, $isListNode } from '@lexical/list'
import type { ElementNode, LexicalEditor, LexicalNode, NodeKey } from 'lexical'

export function $cloneNodeShallow(node: LexicalNode): LexicalNode {
  // Each Lexical node class has a static clone method
  const NodeClass = node.constructor as { clone: (n: LexicalNode) => LexicalNode }
  return NodeClass.clone(node)
}

export function $deepCloneElement(node: ElementNode): ElementNode {
  const clone = $cloneNodeShallow(node) as ElementNode
  node.getChildren().forEach(child => {
    if ($isTextNode(child)) {
      clone.append($cloneNodeShallow(child))
    } else if ($isElementNode(child)) {
      clone.append($deepCloneElement(child))
    } else {
      clone.append($cloneNodeShallow(child))
    }
  })
  return clone
}

// Hover controls, drag, and drop only ever match a direct child of root —
// content inside a column (ColumnsPlugin) has no drag handle. Shared by the
// root pointer listeners and the pointer-driven drag below, which both need
// to resolve "which top-level block is at this point" outside of a hover
// event's own target.
export function resolveBlockElement(root: HTMLElement, target: EventTarget | null): HTMLElement | null {
  let elem = target as HTMLElement | null
  while (elem && elem !== root && elem.parentElement !== root) {
    elem = elem.parentElement
  }
  return elem && elem !== root ? elem : null
}

export interface CtrlPos {
  top: number   // viewport-relative, center of block
  left: number  // viewport-relative, left edge of block
}

export const TEXT_BLOCK = 'p, h1, h2, h3, h4, h5, h6, li, blockquote'

/** Where the controls go for `el`: level with the first line of a text block, near the top of a tall one. */
export function controlTopFor(el: HTMLElement): number {
  const rect = el.getBoundingClientRect()
  if (el.matches(TEXT_BLOCK)) {
    const style = getComputedStyle(el)
    const lh = parseFloat(style.lineHeight)
    const line = Number.isFinite(lh) ? lh : parseFloat(style.fontSize) * 1.5
    return rect.top + (parseFloat(style.paddingTop) || 0) + line / 2
  }
  return rect.top + Math.min(rect.height / 2, 24)
}

/** The controls stay in one column: at the left edge of the top-level block (a list item uses its list's edge). */
export function placeOf(editor: LexicalEditor, el: HTMLElement): CtrlPos {
  const root = editor.getRootElement()
  const edge = (root ? resolveBlockElement(root, el) : null) ?? el
  return { top: controlTopFor(el), left: edge.getBoundingClientRect().left }
}

/** A list item that only holds a nested list: it belongs to the item before it, so it is never a block of its own. */
export function $isNestedWrapper(node: LexicalNode | null): boolean {
  return !!node && $isListItemNode(node) && node.getChildrenSize() === 1 && $isListNode(node.getFirstChild())
}

/** The nodes that move, copy and go together: a list item and the nested list under it. */
export function $unitNodes(node: LexicalNode): LexicalNode[] {
  if (!$isListItemNode(node)) return [node]
  const next = node.getNextSibling()
  return next && $isNestedWrapper(next) ? [node, next] : [node]
}

/** The block under the pointer: one list item inside a list, otherwise the top-level block. */
export function unitAt(editor: LexicalEditor, root: HTMLElement, target: EventTarget | null, y: number): { key: NodeKey; el: HTMLElement } | null {
  const top = resolveBlockElement(root, target)
  if (!top) return null
  if (top.tagName === 'UL' || top.tagName === 'OL') {
    let hit: HTMLElement | null = null
    for (const li of Array.from(top.querySelectorAll<HTMLElement>('li'))) {
      if (li.classList.contains('editor-listitem-nested')) continue
      const r = li.getBoundingClientRect()
      if (y >= r.top && y <= r.bottom) hit = li
    }
    if (!hit) return null
    const el: HTMLElement = hit
    let key: NodeKey | null = null
    editor.read(() => {
      const n = $getNearestNodeFromDOMNode(el)
      if (n && $isListItemNode(n)) key = n.getKey()
    })
    return key ? { key, el } : null
  }
  let key: NodeKey | null = null
  editor.getEditorState().read(() => {
    for (const child of $getRoot().getChildren()) {
      if (editor.getElementByKey(child.getKey()) === top) { key = child.getKey(); break }
    }
  })
  return key ? { key, el: top } : null
}
