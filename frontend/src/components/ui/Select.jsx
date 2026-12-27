import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

const MAX_MENU_HEIGHT = 288;
const VIEWPORT_MARGIN = 8;

export default function Select({
  label,
  options = [],
  placeholder,
  required,
  error,
  className = "",
  value,
  onChange,
  disabled = false,
  name,
  id,
  ...props
}) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const labelId = `${controlId}-label`;
  const listboxId = `${controlId}-listbox`;
  const errorId = `${controlId}-error`;
  const normalizedOptions = useMemo(
    () =>
      options.map((option) =>
        typeof option === "string"
          ? { value: option, label: option, disabled: false }
          : {
              value: String(option.value ?? ""),
              label: option.label,
              disabled: Boolean(option.disabled),
            },
      ),
    [options],
  );
  const selectedValue = String(value ?? "");
  const selectedOption = normalizedOptions.find(
    (option) => option.value === selectedValue,
  );
  const selectedIndex = normalizedOptions.findIndex(
    (option) => option.value === selectedValue && !option.disabled,
  );

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const optionRefs = useRef([]);
  const typeaheadRef = useRef("");
  const typeaheadTimerRef = useRef(null);

  const findEnabledIndex = useCallback(
    (startIndex, direction) => {
      if (!normalizedOptions.length) return -1;

      for (let offset = 0; offset < normalizedOptions.length; offset += 1) {
        const index =
          (startIndex + direction * offset + normalizedOptions.length) %
          normalizedOptions.length;
        if (!normalizedOptions[index].disabled) return index;
      }

      return -1;
    },
    [normalizedOptions],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const spaceAbove = Math.max(0, rect.top - VIEWPORT_MARGIN);
    const spaceBelow = Math.max(
      0,
      window.innerHeight - rect.bottom - VIEWPORT_MARGIN,
    );
    const estimatedHeight = Math.min(
      MAX_MENU_HEIGHT,
      Math.max(48, normalizedOptions.length * 40 + 12),
    );
    const shouldOpenAbove =
      spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const availableSpace = shouldOpenAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(
      80,
      Math.min(MAX_MENU_HEIGHT, availableSpace),
    );
    const menuHeight = Math.min(
      menuRef.current?.offsetHeight || estimatedHeight,
      maxHeight,
    );
    const width = Math.min(rect.width, window.innerWidth - VIEWPORT_MARGIN * 2);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, window.innerWidth - width - VIEWPORT_MARGIN),
    );

    setPosition({
      top: shouldOpenAbove
        ? Math.max(VIEWPORT_MARGIN, rect.top - menuHeight - 6)
        : rect.bottom + 6,
      left,
      width,
      maxHeight,
    });
  }, [normalizedOptions.length]);

  useLayoutEffect(() => {
    if (!isOpen) return;

    updatePosition();
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return undefined;

    function closeOnOutsidePointer(event) {
      if (
        triggerRef.current?.contains(event.target) ||
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setIsOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    window.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      window.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [isOpen, updatePosition]);

  useEffect(
    () => () => {
      window.clearTimeout(typeaheadTimerRef.current);
    },
    [],
  );

  function openMenu(preferredIndex = selectedIndex) {
    const nextIndex =
      preferredIndex >= 0 && !normalizedOptions[preferredIndex]?.disabled
        ? preferredIndex
        : findEnabledIndex(0, 1);
    setActiveIndex(nextIndex);
    updatePosition();
    setIsOpen(true);
  }

  function closeMenu() {
    setIsOpen(false);
  }

  function selectOption(option) {
    if (disabled || option.disabled) return;

    closeMenu();
    if (option.value !== selectedValue) {
      onChange?.({
        target: { name, value: option.value },
        currentTarget: { name, value: option.value },
      });
    }
  }

  function handleKeyDown(event) {
    if (disabled) return;

    if (!isOpen) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const startIndex =
          selectedIndex >= 0
            ? selectedIndex + (event.key === "ArrowDown" ? 1 : -1)
            : event.key === "ArrowDown"
              ? 0
              : normalizedOptions.length - 1;
        openMenu(
          findEnabledIndex(
            startIndex,
            event.key === "ArrowDown" ? 1 : -1,
          ),
        );
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key === "Tab") {
      closeMenu();
      return;
    }

    const moveActive = (startIndex, direction) => {
      event.preventDefault();
      setActiveIndex(findEnabledIndex(startIndex, direction));
    };

    if (event.key === "ArrowDown") {
      moveActive(activeIndex + 1, 1);
    } else if (event.key === "ArrowUp") {
      moveActive(activeIndex - 1, -1);
    } else if (event.key === "Home") {
      moveActive(0, 1);
    } else if (event.key === "End") {
      moveActive(normalizedOptions.length - 1, -1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = normalizedOptions[activeIndex];
      if (option) selectOption(option);
    } else if (
      event.key.length === 1 &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      event.preventDefault();
      typeaheadRef.current += event.key.toLocaleLowerCase();
      window.clearTimeout(typeaheadTimerRef.current);
      typeaheadTimerRef.current = window.setTimeout(() => {
        typeaheadRef.current = "";
      }, 500);

      const searchStart = activeIndex + 1;
      const orderedOptions = [
        ...normalizedOptions.slice(searchStart),
        ...normalizedOptions.slice(0, searchStart),
      ];
      const match = orderedOptions.find(
        (option) =>
          !option.disabled &&
          String(option.label)
            .toLocaleLowerCase()
            .startsWith(typeaheadRef.current),
      );
      if (match) {
        setActiveIndex(normalizedOptions.indexOf(match));
      }
    }
  }

  const selectedLabel = selectedOption?.label ?? placeholder ?? "";
  const describedBy = [
    props["aria-describedby"],
    error ? errorId : null,
  ]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <label className="block min-w-0">
      {label && (
        <span
          id={labelId}
          className="mb-1.5 flex items-center gap-1 text-sm font-medium text-gray-700"
        >
          {label}
          {required && (
            <span className="text-[#9e263b]" aria-hidden="true">
              *
            </span>
          )}
        </span>
      )}
      <button
        {...props}
        ref={triggerRef}
        id={controlId}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={
          isOpen && activeIndex >= 0
            ? `${listboxId}-option-${activeIndex}`
            : undefined
        }
        aria-labelledby={props["aria-labelledby"] || (label ? labelId : undefined)}
        aria-required={required || undefined}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        className={`flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border bg-white px-3.5 text-left text-sm font-medium shadow-sm transition duration-150 hover:border-gray-300 focus:border-[#154d78] focus:outline-none focus:ring-4 focus:ring-[#154d78]/10 disabled:cursor-not-allowed disabled:border-gray-200 disabled:bg-gray-100 disabled:text-gray-400 ${
          error ? "border-[#9e263b] focus:border-[#9e263b] focus:ring-[#9e263b]/10" : "border-gray-200"
        } ${selectedOption ? "text-gray-800" : "text-gray-500"} ${className}`}
      >
        <span className="truncate">{selectedLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gray-500 transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
          strokeWidth={2.25}
          aria-hidden="true"
        />
      </button>
      {name && (
        <input
          type="hidden"
          name={name}
          value={selectedValue}
          disabled={disabled}
        />
      )}
      {isOpen &&
        position &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={label || props["aria-label"] || "Options"}
            style={{
              position: "fixed",
              top: position.top,
              left: position.left,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className="z-[100] overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-xl shadow-gray-900/10 ring-1 ring-black/5"
          >
            {normalizedOptions.length ? (
              normalizedOptions.map((option, index) => {
                const isSelected = option.value === selectedValue;
                const isActive = index === activeIndex;

                return (
                  <div
                    key={`${option.value}-${index}`}
                    ref={(element) => {
                      optionRefs.current[index] = element;
                    }}
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onMouseMove={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onClick={() => selectOption(option)}
                    className={`flex min-h-10 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                      option.disabled
                        ? "cursor-not-allowed text-gray-400"
                        : isSelected
                          ? "cursor-pointer bg-[#154d78]/10 font-semibold text-[#154d78]"
                          : isActive
                            ? "cursor-pointer bg-gray-100 text-gray-900"
                            : "cursor-pointer text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    {isSelected && (
                      <Check
                        className="h-4 w-4 shrink-0 text-[#154d78]"
                        strokeWidth={2.5}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })
            ) : (
              <p className="px-3 py-2.5 text-sm text-gray-500">
                No options available
              </p>
            )}
          </div>,
          document.body,
        )}
      {error && (
        <p id={errorId} className="mt-1 text-xs text-[#9e263b]">
          {error}
        </p>
      )}
    </label>
  );
}
