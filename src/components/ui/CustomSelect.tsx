import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'

export interface CustomSelectOption<T extends string = string> {
  value: T
  label: string
  sublabel?: string
  dotClass?: string
}

interface CustomSelectProps<T extends string = string> {
  value: T
  options: ReadonlyArray<CustomSelectOption<T>>
  onChange: (value: T) => void
  placeholder?: string
  icon?: ReactNode
  ariaLabel?: string
  id?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  menuMinWidth?: number
}

interface MenuPosition {
  top?: number
  bottom?: number
  left: number
  width: number
  maxHeight: number
}

export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = 'Chọn...',
  icon,
  ariaLabel,
  id,
  disabled = false,
  size = 'md',
  className = '',
  menuMinWidth = 190,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [position, setPosition] = useState<MenuPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const selectedIndex = options.findIndex((item) => item.value === value)
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const viewportHeight = window.innerHeight
    const viewportWidth = window.innerWidth
    const spaceBelow = viewportHeight - rect.bottom - 12
    const spaceAbove = rect.top - 12
    const openUpward = spaceBelow < 210 && spaceAbove > spaceBelow

    const width = Math.max(rect.width, menuMinWidth)
    const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8))

    if (openUpward) {
      setPosition({
        bottom: viewportHeight - rect.top + 6,
        left,
        width,
        maxHeight: Math.min(280, Math.max(120, spaceAbove - 8)),
      })
    } else {
      setPosition({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.min(280, Math.max(120, spaceBelow - 8)),
      })
    }
  }, [menuMinWidth])

  const openMenu = () => {
    if (disabled) return
    updatePosition()
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
    setOpen(true)
  }

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (
        target &&
        (triggerRef.current?.contains(target) || menuRef.current?.contains(target))
      ) {
        return
      }
      setOpen(false)
    }

    const handleScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return
      updatePosition()
    }

    const handleResize = () => updatePosition()

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [open, updatePosition])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const item = menuRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`,
    )
    item?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  const selectAt = (index: number) => {
    const item = options[index]
    if (!item) return
    onChange(item.value)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openMenu()
      }
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      return
    }
    if (event.key === 'Tab') {
      setOpen(false)
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((prev) => (options.length ? (prev + 1) % options.length : -1))
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((prev) =>
        options.length ? (prev - 1 + options.length) % options.length : -1,
      )
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(Math.max(0, options.length - 1))
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (activeIndex >= 0) selectAt(activeIndex)
    }
  }

  const heightClass = size === 'sm' ? 'h-9 text-xs px-2.5' : 'h-10 text-[13px] px-3'

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`inline-flex min-w-0 items-center justify-between gap-2 rounded-xl border bg-white font-semibold text-slate-800 outline-none transition ${heightClass} ${
          open
            ? 'border-teal-600 ring-2 ring-teal-500/15'
            : 'border-slate-300/90 hover:border-teal-600/60 hover:bg-slate-50/50'
        } focus-visible:border-teal-600 focus-visible:ring-2 focus-visible:ring-teal-500/20 disabled:cursor-not-allowed disabled:opacity-55 ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {icon && <span className="shrink-0 text-slate-400">{icon}</span>}
          {selectedOption?.dotClass && (
            <span className={`size-2 shrink-0 rounded-full ${selectedOption.dotClass}`} aria-hidden="true" />
          )}
          <span className={`truncate ${selectedOption ? 'text-slate-800' : 'font-normal text-slate-400'}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`size-4 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-teal-700' : 'text-slate-400'
          }`}
          aria-hidden="true"
        />
      </button>

      {open &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            onMouseDown={(event) => event.stopPropagation()}
            style={{
              position: 'fixed',
              top: position.top,
              bottom: position.bottom,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
              zIndex: 1650,
            }}
            className="overflow-y-auto rounded-xl border border-slate-200/95 bg-white p-1.5 shadow-[0_12px_32px_-4px_rgba(15,23,42,0.16),0_4px_12px_-2px_rgba(15,23,42,0.08)]"
          >
            {options.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-400">Không có lựa chọn</p>
            ) : (
              options.map((option, index) => {
                const isSelected = option.value === value
                const isActive = index === activeIndex
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    data-option-index={index}
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectAt(index)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition ${
                      isSelected
                        ? 'bg-teal-50/85 font-semibold text-teal-900'
                        : isActive
                          ? 'bg-slate-100/90 font-medium text-slate-900'
                          : 'font-medium text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {option.dotClass && (
                        <span
                          className={`size-2 shrink-0 rounded-full ${option.dotClass}`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate">{option.label}</span>
                        {option.sublabel && (
                          <span className="block truncate text-[11px] font-normal text-slate-400">
                            {option.sublabel}
                          </span>
                        )}
                      </span>
                    </span>
                    {isSelected && (
                      <Check className="size-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                    )}
                  </button>
                )
              })
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
