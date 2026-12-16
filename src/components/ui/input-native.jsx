"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .trim()
}

function editDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    let diagonal = previous[0]
    previous[0] = leftIndex

    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const above = previous[rightIndex]
      previous[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + 1,
        diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1)
      )
      diagonal = above
    }
  }

  return previous[right.length]
}

function getDefaultLabel(option) {
  if (typeof option === "string" || typeof option === "number") {
    return String(option)
  }

  return String(option?.label ?? option?.value ?? "")
}

function getSimilarityScore(query, candidate) {
  if (candidate === query) return 1
  if (candidate.startsWith(query)) return 0.9
  if (candidate.includes(query)) return 0.8

  const queryWords = query.split(/\s+/)
  const candidateWords = candidate.split(/\s+/)
  const bestWordDistance = Math.min(
    ...candidateWords.map((word) => editDistance(query, word) / Math.max(query.length, word.length, 1))
  )
  const bestWholeDistance = editDistance(query, candidate) / Math.max(query.length, candidate.length, 1)
  const distance = Math.min(bestWordDistance, bestWholeDistance)

  if (queryWords.some((queryWord) => candidateWords.some((word) => word.startsWith(queryWord)))) {
    return 0.7
  }

  return distance <= 0.45 ? 0.6 - distance : 0
}

const INPUT_CLASS =
  "h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white px-3.5 text-[16px] text-slate-800 outline-none transition-shadow placeholder:text-slate-400 focus:border-violet-300 focus:ring-4 focus:ring-violet-100/70 disabled:cursor-not-allowed disabled:opacity-50 sm:text-[13px]"

const LIST_CLASS =
  "absolute z-30 mt-1 max-h-[184px] w-full overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_28px_rgba(15,23,42,0.14)]"

const OPTION_CLASS =
  "w-full px-3 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"

const InputNative = React.forwardRef(function InputNative(
  {
    options = [],
    value,
    defaultValue = "",
    onChange,
    onSelect,
    getOptionLabel = getDefaultLabel,
    placeholder = "Buscar...",
    noResultsText = "No se encontraron coincidencias.",
    maxResults = 8,
    className,
    wrapperClassName,
    id,
    disabled = false,
    ...inputProps
  },
  ref
) {
  const generatedId = React.useId()
  const inputId = id ?? `input-native-${generatedId}`
  const listId = `${inputId}-listbox`
  const isControlled = value !== undefined
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue)
  const [isOpen, setIsOpen] = React.useState(false)
  const [activeIndex, setActiveIndex] = React.useState(-1)
  const currentValue = isControlled ? value : uncontrolledValue
  const query = String(currentValue ?? "")

  const matches = React.useMemo(() => {
    const normalizedQuery = normalizeText(query)
    if (!Array.isArray(options)) return []

    return options
      .map((option, index) => {
        const label = String(getOptionLabel(option) ?? "")
        const score = normalizedQuery ? getSimilarityScore(normalizedQuery, normalizeText(label)) : 1
        return { option, label, index, score }
      })
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .slice(0, Math.max(0, maxResults))
  }, [getOptionLabel, maxResults, options, query])

  React.useEffect(() => {
    setActiveIndex(-1)
  }, [query])

  function updateValue(nextValue) {
    if (!isControlled) setUncontrolledValue(nextValue)
    onChange?.(nextValue)
    setIsOpen(true)
  }

  function chooseOption(match) {
    if (!match) return
    if (!isControlled) setUncontrolledValue(match.label)
    onChange?.(match.label)
    onSelect?.(match.option)
    setIsOpen(false)
    setActiveIndex(-1)
  }

  function handleKeyDown(event) {
    inputProps.onKeyDown?.(event)
    if (event.defaultPrevented) return

    if (event.key === "ArrowDown" && matches.length > 0) {
      event.preventDefault()
      setIsOpen(true)
      setActiveIndex((index) => (index + 1) % matches.length)
    } else if (event.key === "ArrowUp" && matches.length > 0) {
      event.preventDefault()
      setIsOpen(true)
      setActiveIndex((index) => (index <= 0 ? matches.length - 1 : index - 1))
    } else if (event.key === "Enter" && isOpen && activeIndex >= 0) {
      event.preventDefault()
      chooseOption(matches[activeIndex])
    } else if (event.key === "Escape") {
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div className={cn("relative w-full", wrapperClassName)}>
      <input
        {...inputProps}
        ref={ref}
        id={inputId}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={listId}
        aria-activedescendant={isOpen && activeIndex >= 0 ? `${listId}-option-${matches[activeIndex]?.index}` : undefined}
        autoComplete="off"
        disabled={disabled}
        value={query}
        placeholder={placeholder}
        className={cn(INPUT_CLASS, className)}
        onChange={(event) => {
          inputProps.onChange?.(event)
          updateValue(event.target.value)
        }}
        onFocus={(event) => {
          inputProps.onFocus?.(event)
          setIsOpen(true)
        }}
        onBlur={(event) => {
          inputProps.onBlur?.(event)
          setIsOpen(false)
          setActiveIndex(-1)
        }}
        onKeyDown={handleKeyDown}
      />

      {isOpen && (
        <ul id={listId} role="listbox" className={LIST_CLASS}>
          {matches.length > 0 ? (
            matches.map((match, index) => (
              <li
                key={`${match.label}-${match.index}`}
                role="presentation"
              >
                <div
                  id={`${listId}-option-${match.index}`}
                  role="option"
                  aria-selected={activeIndex === index}
                  tabIndex={-1}
                  className={cn(
                    OPTION_CLASS,
                    activeIndex === index && "bg-violet-50 font-semibold text-violet-700"
                  )}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => chooseOption(match)}
                >
                  {match.label}
                </div>
              </li>
            ))
          ) : (
            <li className="px-3 py-2 text-[12px] text-slate-400">{noResultsText}</li>
          )}
        </ul>
      )}
    </div>
  )
})

InputNative.displayName = "InputNative"

export { InputNative }
export default InputNative