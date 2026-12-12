import {
  ChevronDown,
  ChevronsUpDown,
  Eraser,
  Italic,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  Quote,
  Redo2,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { Popover } from '../ui/Popover'

interface RichTextEditorProps {
  onChange: (html: string) => void
  placeholder?: string
  invalid?: boolean
}

// The browser's built-in editing commands (contentEditable). They are marked deprecated
// but every browser supports them, and they keep this editor dependency-free.
const exec = (command: string, value?: string) => document.execCommand(command, false, value)

const SIZES = [
  { label: 'Small', value: '2' },
  { label: 'Normal', value: '3' },
  { label: 'Large', value: '5' },
  { label: 'Huge', value: '6' },
]

const ALIGN: { label: string; command: string; icon: LucideIcon }[] = [
  { label: 'Align left', command: 'justifyLeft', icon: TextAlignStart },
  { label: 'Align centre', command: 'justifyCenter', icon: TextAlignCenter },
  { label: 'Align right', command: 'justifyRight', icon: TextAlignEnd },
  { label: 'Justify', command: 'justifyFull', icon: TextAlignJustify },
]

/** Email body editor with the toolbar from the design (undo/redo, size, B/I/U, align, lists, quote...). */
export function RichTextEditor({ onChange, placeholder = 'Type Your Reply...', invalid = false }: RichTextEditorProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<'size' | 'align' | null>(null)

  const emit = () => {
    const el = ref.current
    if (!el) return
    // After deleting everything browsers leave a stray <br>; clear it so the placeholder shows.
    if (!el.textContent?.trim() && !el.querySelector('li, img')) el.innerHTML = ''
    onChange(el.innerHTML)
  }

  const run = (command: string, value?: string) => {
    ref.current?.focus()
    exec(command, value)
    emit()
  }

  return (
    <div className={`rounded-xl bg-neutral-50 ${invalid ? 'ring-2 ring-red-300' : ''}`}>
      <div className="px-3 pt-3">
        <div
          role="toolbar"
          aria-label="Formatting"
          className="flex flex-wrap items-center gap-0.5 rounded-full bg-white px-2 py-1 shadow-[0_0_0_1px_rgba(0,0,0,0.04)]"
        >
          <Tool label="Undo" onClick={() => run('undo')} icon={Undo2} />
          <Tool label="Redo" onClick={() => run('redo')} icon={Redo2} />
          <Divider />
          <Popover
            open={menu === 'size'}
            onClose={() => setMenu(null)}
            className="w-32 p-1"
            trigger={
              <ToolButton label="Text size" onClick={() => setMenu(menu === 'size' ? null : 'size')}>
                <span className="text-[13px] font-medium">
                  T<span className="text-[10px]">T</span>
                </span>
                <ChevronDown className="size-3" />
              </ToolButton>
            }
          >
            {SIZES.map((s) => (
              <MenuItem
                key={s.value}
                onClick={() => {
                  run('fontSize', s.value)
                  setMenu(null)
                }}
              >
                {s.label}
              </MenuItem>
            ))}
          </Popover>
          <Divider />
          <ToolButton label="Bold" onClick={() => run('bold')}>
            <span className="text-sm font-bold">B</span>
          </ToolButton>
          <Tool label="Italic" onClick={() => run('italic')} icon={Italic} />
          <Tool label="Underline" onClick={() => run('underline')} icon={Underline} />
          <Divider />
          <Popover
            open={menu === 'align'}
            onClose={() => setMenu(null)}
            className="p-1"
            trigger={
              <ToolButton label="Alignment" onClick={() => setMenu(menu === 'align' ? null : 'align')}>
                <TextAlignCenter className="size-4" />
                <ChevronsUpDown className="size-3" />
              </ToolButton>
            }
          >
            <div className="flex gap-0.5">
              {ALIGN.map((a) => (
                <Tool
                  key={a.command}
                  label={a.label}
                  icon={a.icon}
                  onClick={() => {
                    run(a.command)
                    setMenu(null)
                  }}
                />
              ))}
            </div>
          </Popover>
          <Divider />
          <Tool label="Numbered list" onClick={() => run('insertOrderedList')} icon={ListOrdered} />
          <Tool label="Bulleted list" onClick={() => run('insertUnorderedList')} icon={List} />
          <Tool label="Indent" onClick={() => run('indent')} icon={ListIndentIncrease} />
          <Tool label="Outdent" onClick={() => run('outdent')} icon={ListIndentDecrease} />
          <Tool label="Quote" onClick={() => run('formatBlock', '<blockquote>')} icon={Quote} />
          <Tool label="Clear formatting" onClick={() => run('removeFormat')} icon={Eraser} />
          <Divider />
          <Tool label="Strikethrough" onClick={() => run('strikeThrough')} icon={Strikethrough} />
        </div>
      </div>
      <div
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-label="Email body"
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        className="rich-content rich-editor min-h-72 px-4 py-4 outline-none"
      />
    </div>
  )
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // mousedown would move focus out of the editor and lose the selection
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="inline-flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-md px-1 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900"
    >
      {children}
    </button>
  )
}

function Tool({ label, onClick, icon: Icon }: { label: string; onClick: () => void; icon: LucideIcon }) {
  return (
    <ToolButton label={label} onClick={onClick}>
      <Icon className="size-4" />
    </ToolButton>
  )
}

function MenuItem({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="block w-full rounded-lg px-3 py-1.5 text-left text-sm text-neutral-700 hover:bg-neutral-100"
    >
      {children}
    </button>
  )
}

const Divider = () => <span aria-hidden className="mx-1 h-4 w-px bg-neutral-200" />
