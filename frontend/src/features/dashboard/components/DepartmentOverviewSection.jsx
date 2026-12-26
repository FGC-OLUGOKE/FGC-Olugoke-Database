import { useNavigate } from "react-router-dom";

import SectionCard from "../../../components/ui/SectionCard";

export default function DepartmentOverviewSection({ departments, members }) {
  const navigate = useNavigate();

  const counts = departments
    .map((dept) => ({
      name: dept.name,
      count: members.filter((member) =>
        member.departments?.includes(dept.name),
      ).length,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const max = Math.max(1, ...counts.map((d) => d.count));

  return (
    <SectionCard
      title="Department Overview"
      actionLabel="View Departments"
      onAction={() => navigate("/departments")}
    >
      {counts.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-gray-200 bg-gray-50 px-4 text-center">
          <p className="text-sm font-medium text-gray-700">
            No departments to display
          </p>
          <p className="mt-1 text-xs text-gray-500">
            Department membership will appear here once available.
          </p>
        </div>
      ) : (
        <div className="max-h-[320px] overflow-y-auto pr-2">
          <ol
            aria-label="Departments ranked by member count"
            className="space-y-4"
          >
            {counts.map((dept, index) => {
              const barWidth =
                dept.count === 0
                  ? 0
                  : Math.max(6, (dept.count / max) * 100);

              return (
                <li key={dept.name}>
                  <div className="mb-2 flex items-center gap-3">
                    <span
                      aria-hidden="true"
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
                        index === 0
                          ? "bg-[#d6b447]/20 text-[#765f12]"
                          : "bg-gray-100 text-gray-500"
                      }`}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800">
                      {dept.name}
                    </span>
                    <span className="min-w-9 rounded-md bg-gray-50 px-2 py-1 text-right text-xs font-semibold tabular-nums text-gray-700">
                      {dept.count}
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`${dept.name} member count`}
                    aria-valuemin={0}
                    aria-valuemax={max}
                    aria-valuenow={dept.count}
                    className="ml-10 h-2 overflow-hidden rounded-full bg-gray-100"
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                        index === 0
                          ? "bg-gradient-to-r from-[#154d78] to-[#3c8db3]"
                          : "bg-[#154d78]/65"
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </SectionCard>
  );
}