import { useState } from "react";
import { ChevronDown, FileDown } from "lucide-react";

export default function AttendanceExportMenu({
  onExcel,
  onCsv,
  onPdf,
  disabled = false,
}) {
  const [isOpen, setIsOpen] = useState(false);

  const options = [
    { label: "Export Excel", onClick: onExcel },
    { label: "Export CSV", onClick: onCsv },
    { label: "Print / save PDF", onClick: onPdf },
  ];

  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#154d78] px-3 text-sm font-semibold text-white hover:bg-[#103d60] disabled:opacity-50 cursor-pointer"
      >
        <FileDown className="h-4 w-4" />
        Export
        <ChevronDown className="h-4 w-4" />
      </button>
      {isOpen && (
        <div className="absolute right-0 z-30 mt-2 min-w-48 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {options.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => {
                setIsOpen(false);
                option.onClick();
              }}
              className="block w-full px-4 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
