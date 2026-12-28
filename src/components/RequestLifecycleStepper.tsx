import { Check } from 'lucide-react';

const STEPS = [
  { key: 'REQUESTED', label: 'Requested' },
  { key: 'UNDER_REVIEW', label: 'Under Review' },
  { key: 'QUOTATION_SENT', label: 'Quotation' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'COMPLETED', label: 'Completed' },
];

export function RequestLifecycleStepper({ status }: { status: string }) {
  if (['REJECTED', 'CANCELLED', 'EXPIRED'].includes(status)) {
    return null;
  }

  let activeIndex = 0;
  if (status === 'UNDER_REVIEW' || status === 'ADDITIONAL_INFORMATION_REQUIRED') activeIndex = 1;
  else if (status === 'QUOTATION_SENT' || status === 'QUOTATION_ACCEPTED') activeIndex = 2;
  else if (status === 'CONFIRMED' || status === 'IN_PROGRESS') activeIndex = 3;
  else if (status === 'COMPLETED') activeIndex = 4;

  return (
    <div className="pt-2 pb-1">
      <div className="grid grid-cols-5 gap-2">
        {STEPS.map((step, idx) => {
          const done = idx < activeIndex || status === 'COMPLETED';
          const current = idx === activeIndex && status !== 'COMPLETED';
          return (
            <div key={step.key} className="space-y-1.5">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  done ? 'bg-teal-700' : current ? 'bg-sky-600' : 'bg-slate-200'
                }`}
              />
              <div className="flex items-center gap-1 text-[11px]">
                {done && <Check className="w-3 h-3 text-teal-700 shrink-0" />}
                <span
                  className={`truncate ${
                    done
                      ? 'text-teal-800 font-medium'
                      : current
                        ? 'text-sky-800 font-semibold'
                        : 'text-slate-400'
                  }`}
                >
                  {step.label}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
